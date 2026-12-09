import { DOCUMENT_KEYS, DOCUMENT_VERSIONS, DOCUMENT_TITLES, DOCUMENT_STATUS, canonicalDocumentContent, getLegalDocument, requiredDocumentTypesForRole, canAcceptLegalDocuments } from "../../../assets/js/legal-documents.js";
import { createClient } from "npm:@supabase/supabase-js@2.49.1";

type DocKey = keyof typeof DOCUMENT_VERSIONS;
const DOC_CATALOG = Object.fromEntries(DOCUMENT_KEYS.map((key) => [key, { version: DOCUMENT_VERSIONS[key as DocKey], title: DOCUMENT_TITLES[key as DocKey], status: DOCUMENT_STATUS, content: canonicalDocumentContent(key) }])) as Record<DocKey, { version: string; title: string; status: string; content: string }>;

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

type Role = "client" | "provider" | "merchant" | "moderator" | "admin";


const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

export function normalizeRole(value: unknown): Role | null {
  return ["client", "provider", "merchant", "moderator", "admin"].includes(String(value))
    ? value as Role
    : null;
}

export function requiredDocsForRole(role: Role): DocKey[] {
  return requiredDocumentTypesForRole(role) as DocKey[];
}

export function getMissingDocs(role: Role, acceptedRows: Array<{ doc_type: string; version: string }>): DocKey[] {
  const accepted = new Set(
    acceptedRows
      .filter((row) => row.version === DOC_CATALOG[row.doc_type as DocKey]?.version)
      .map((row) => row.doc_type as DocKey),
  );
  return requiredDocsForRole(role).filter((key) => !accepted.has(key));
}

export function isValidDocSelection(role: Role, selected: unknown): selected is DocKey[] {
  if (!Array.isArray(selected) || selected.length === 0) return false;
  const required = requiredDocsForRole(role);
  return selected.length === required.length &&
    new Set(selected).size === selected.length &&
    required.every((key) => selected.includes(key));
}

async function handleRequest(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authorization = req.headers.get("Authorization") ?? "";
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
  if (!tokenMatch) return json({ error: "Authentication required" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    console.error("legal-consent: required Supabase environment is missing");
    return json({ error: "Consent service is not configured" }, 503);
  }

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: authData, error: authError } = await authClient.auth.getUser(tokenMatch[1]);
  if (authError || !authData.user) return json({ error: "Invalid or expired session" }, 401);

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Role is read from the protected profile row, never from request JSON or user_metadata.
  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("role")
    .eq("id", authData.user.id)
    .maybeSingle();
  if (profileError) {
    console.error("legal-consent: profile lookup failed", profileError.message);
    return json({ error: "Unable to verify account permissions" }, 503);
  }
  const role = normalizeRole(profile?.role);
  if (!role) return json({ error: "A valid account profile is required" }, 403);

  let body: { action?: unknown; doc_types?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  const required = requiredDocsForRole(role);
  if (required.length === 0) return json({ role, required: [], accepted: [], missing: [], consent_gate_exempt: true });
  if (body.action === "status") {
    // The current table schema has no server-persisted document_hash column.
    // Therefore no historical row can be proven to match the exact canonical content.
    const missing = await Promise.all(required.map(async (key) => ({
      key,
      ...getLegalDocument(key),
      document_hash: await sha256Hex(canonicalDocumentContent(key)),
    })));
    return json({
      role,
      required: missing,
      accepted: [],
      missing,
      persistence_ready: false,
      consent_gate_exempt: false,
    });
  }

  if (body.action === "accept") {
    if (!isValidDocSelection(role, body.doc_types)) {
      return json({ error: "Invalid document selection" }, 400);
    }
    const selected = body.doc_types.filter((key) => required.includes(key));
    if (!canAcceptLegalDocuments(selected)) {
      return json({
        error: "Draft legal documents cannot be accepted as final consent",
        code: "LEGAL_DOCUMENTS_NOT_APPROVED",
        document_status: DOCUMENT_STATUS,
      }, 409);
    }
    const fingerprints = await Promise.all(selected.map(async (key) => ({
      key,
      version: DOCUMENT_VERSIONS[key],
      document_hash: await sha256Hex(canonicalDocumentContent(key)),
    })));

    // Phase 1 deliberately does not write: the current production schema lacks
    // document_hash and document_title, and schema changes are out of scope.
    return json({
      error: "Consent persistence requires the separately reviewed schema phase",
      code: "CONSENT_SCHEMA_NOT_READY",
      role,
      fingerprints,
    }, 409);
  }

  return json({ error: "Unsupported action" }, 400);
}

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: corsHeaders });
}

if (import.meta.main) {
  Deno.serve(handleRequest);
}
