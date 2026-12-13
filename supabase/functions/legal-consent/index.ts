import { DOCUMENT_KEYS, DOCUMENT_VERSIONS, DOCUMENT_TITLES, canonicalDocumentContent, getLegalDocument, requiredDocumentTypesForRole, canAcceptLegalDocuments } from "../../../assets/js/legal-documents.js";
import { createClient } from "npm:@supabase/supabase-js@2.49.1";

type DocKey = keyof typeof DOCUMENT_VERSIONS;
const DOC_CATALOG = Object.fromEntries(DOCUMENT_KEYS.map((key) => [key, { version: DOCUMENT_VERSIONS[key as DocKey], title: DOCUMENT_TITLES[key as DocKey], content: canonicalDocumentContent(key) }])) as Record<DocKey, { version: string; title: string; content: string }>;

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

type CatalogDocument = {
  key?: string;
  version?: string;
  title?: string;
  status?: string;
  document_hash?: string;
  content?: string;
};

// Verify every database-approved document against the exact shared source.
// The source status is independently checked so a database flag alone cannot
// turn a local draft into an acceptable legal document.
export async function verifyDocumentFingerprint(
  key: string,
  content: string,
  suppliedHash: string,
): Promise<boolean> {
  if (!DOCUMENT_KEYS.includes(key as DocKey)) return false;
  const canonical = canonicalDocumentContent(key as DocKey);
  return content === canonical && suppliedHash === await sha256Hex(canonical);
}

export async function verifyApprovedCatalogDocuments(
  documents: CatalogDocument[],
): Promise<boolean> {
  for (const document of documents) {
    const key = document.key as DocKey;
    if (!DOCUMENT_KEYS.includes(key)) return false;
    const source = getLegalDocument(key);
    if (!source || source.document_status !== "approved") return false;
    if (
      document.version !== source.document_version ||
      document.title !== source.document_title ||
      document.status !== "approved" ||
      !(await verifyDocumentFingerprint(key, document.content ?? "", document.document_hash ?? ""))
    ) return false;
  }
  return true;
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

export async function getMissingDocs(
  role: Role,
  acceptedRows: Array<{ doc_type: string; version: string; document_hash?: string | null }>,
  approvedTypes: DocKey[] = requiredDocsForRole(role).filter(
    (key) => getLegalDocument(key)?.document_status === "approved",
  ),
): Promise<DocKey[]> {
  const accepted = new Set<DocKey>();
  for (const row of acceptedRows) {
    const key = row.doc_type as DocKey;
    if (!DOCUMENT_KEYS.includes(key) || !requiredDocsForRole(role).includes(key)) continue;
    const expected = DOC_CATALOG[key];
    const expectedHash = await sha256Hex(expected.content);
    if (row.version === expected.version && row.document_hash === expectedHash) accepted.add(key);
  }
  return approvedTypes.filter((key) => requiredDocsForRole(role).includes(key) && !accepted.has(key));
}

export function isValidDocSelection(
  role: Role,
  selected: unknown,
  outstandingTypes: DocKey[] = requiredDocsForRole(role),
): selected is DocKey[] {
  if (!Array.isArray(selected) || selected.length === 0) return false;
  const allowed = requiredDocsForRole(role);
  return selected.every((key) => allowed.includes(key as DocKey)) &&
    selected.length === outstandingTypes.length &&
    new Set(selected).size === selected.length &&
    outstandingTypes.every((key) => selected.includes(key));
}

async function handleRequest(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authorization = req.headers.get("Authorization") ?? "";
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
  if (!tokenMatch) return json({ error: "Authentication required" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !anonKey) {
    console.error("legal-consent: required Supabase environment is missing");
    return json({ error: "Consent service is not configured" }, 503);
  }

  // Verify the bearer token, then keep the same user's JWT on every database call.
  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${tokenMatch[1]}` } },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData.user) return json({ error: "Invalid or expired session" }, 401);

  const { data: statusData, error: statusError } = await userClient.rpc("get_legal_consent_status");
  if (statusError) {
    console.error("legal-consent: status RPC failed", statusError.message);
    return json({ error: "Unable to read consent status" }, 503);
  }
  const role = normalizeRole(statusData?.role);
  if (!role) return json({ error: "A valid account profile is required" }, 403);

  let body: { action?: unknown; doc_types?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  if (body.action === "status") {
    const required = Array.isArray(statusData.required) ? statusData.required : [];
    const missing = Array.isArray(statusData.missing) ? statusData.missing : [];
    const integrityDocuments = [...required, ...missing] as CatalogDocument[];
    if (!(await verifyApprovedCatalogDocuments(integrityDocuments))) {
      console.error("legal-consent: approved catalogue does not match the shared legal source");
      return json({
        error: "The approved legal catalogue does not match the current shared document source",
        code: "LEGAL_CATALOG_INTEGRITY_MISMATCH",
      }, 503);
    }
    return json({
      ...statusData,
      required,
      accepted: Array.isArray(statusData.accepted) ? statusData.accepted : [],
      missing,
      persistence_ready: true,
      source_integrity_verified: true,
    });
  }

  if (body.action === "accept") {
    const roleRequired = requiredDocsForRole(role);
    const requested = body.doc_types;
    if (!Array.isArray(requested) || requested.length === 0 ||
        new Set(requested).size !== requested.length ||
        requested.some((key) => !roleRequired.includes(key as DocKey))) {
      return json({ error: "Invalid document selection" }, 400);
    }

    // The status RPC exposes only approved versions in required and only
    // unaccepted approved versions in missing. Draft/missing rows are not consent requirements.
    const approvedCatalog = (Array.isArray(statusData.required) ? statusData.required : []) as CatalogDocument[];
    if (!(await verifyApprovedCatalogDocuments(approvedCatalog))) {
      return json({
        error: "The approved legal catalogue does not match the current shared document source",
        code: "LEGAL_CATALOG_INTEGRITY_MISMATCH",
      }, 503);
    }
    const approvedRequired = approvedCatalog
      .filter((doc) => doc.status === "approved")
      .map((doc) => doc.key as DocKey);
    const outstanding = Array.isArray(statusData.missing) ? statusData.missing : [];
    const outstandingApproved = outstanding
      .filter((doc: { key?: string; status?: string }) => doc.status === "approved")
      .map((doc: { key: DocKey }) => doc.key);
    const selected = requested as DocKey[];
    const unapproved = selected.filter((key) =>
      !approvedRequired.includes(key) || getLegalDocument(key)?.document_status !== "approved"
    );
    if (unapproved.length) {
      return json({
        error: "Draft or unapproved legal documents cannot be accepted",
        code: "LEGAL_DOCUMENTS_NOT_APPROVED",
        blocked: unapproved,
      }, 409);
    }
    if (outstandingApproved.length === 0) {
      if (isValidDocSelection(role, selected, approvedRequired)) {
        return json({
          error: "Consent for the selected approved document version has already been recorded",
          code: "CONSENT_ALREADY_RECORDED",
        }, 409);
      }
      return json({ error: "Selection must include exactly the outstanding approved documents" }, 400);
    }
    if (!isValidDocSelection(role, selected, outstandingApproved)) {
      return json({ error: "Selection must include exactly the outstanding approved documents" }, 400);
    }

    const { data: savedCount, error: saveError } = await userClient.rpc("record_legal_acceptances", {
      p_document_types: selected,
      p_source: "login_gate",
    });
    if (saveError) {
      const duplicate = saveError.code === "23505";
      if (duplicate) {
        // A retry after a lost response is successful only when the database
        // confirms every currently approved requirement is already recorded.
        const { data: duplicateStatus, error: duplicateStatusError } =
          await userClient.rpc("get_legal_consent_status");
        if (!duplicateStatusError && Array.isArray(duplicateStatus?.missing) &&
            duplicateStatus.missing.length === 0) {
          return json({
            ...duplicateStatus,
            saved_count: 0,
            duplicate_confirmed: true,
            persistence_ready: true,
          });
        }
      }
      return json({
        error: duplicate ? "Consent already recorded but could not be fully verified" : "Unable to save legal consent",
        code: duplicate ? "CONSENT_ALREADY_RECORDED_UNVERIFIED" : "CONSENT_SAVE_FAILED",
      }, duplicate ? 409 : 503);
    }

    const { data: refreshed, error: refreshError } = await userClient.rpc("get_legal_consent_status");
    if (refreshError) return json({ error: "Consent saved but status verification failed" }, 503);
    const missing = Array.isArray(refreshed?.missing) ? refreshed.missing : [];
    return json({ ...refreshed, saved_count: savedCount, missing, persistence_ready: true });
  }


  return json({ error: "Unsupported action" }, 400);
}

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: corsHeaders });
}

if (import.meta.main) {
  Deno.serve(handleRequest);
}
