import { createClient } from "npm:@supabase/supabase-js@2.49.1";

const DOC_CATALOG = {
  terms: { version: "2026-12-09-terms-v1", title: "شروط الاستخدام العامة" },
  privacy: { version: "2026-12-09-privacy-v1", title: "سياسة الخصوصية وحماية البيانات" },
  returns: { version: "2026-12-09-returns-v1", title: "سياسة الاسترجاع والاسترداد والإلغاء" },
  aup: { version: "2026-12-09-aup-v1", title: "سياسة الاستخدام المقبول والمحتوى" },
  complaints: { version: "2026-12-09-complaints-v1", title: "سياسة الشكاوى والنزاعات" },
  merchant: { version: "2026-12-09-merchant-v1", title: "اتفاقية التجار والتاجرات" },
  provider: { version: "2026-12-09-provider-v1", title: "اتفاقية مقدمي ومقدمات الخدمات" },
} as const;

type DocKey = keyof typeof DOC_CATALOG;
type Role = "client" | "provider" | "merchant" | "moderator" | "admin";

const BASE_DOCS: DocKey[] = ["terms", "privacy", "returns", "aup", "complaints"];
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
  if (role === "merchant") return [...BASE_DOCS, "merchant"];
  if (role === "provider") return [...BASE_DOCS, "provider"];
  return [...BASE_DOCS];
}

export function getMissingDocs(role: Role, acceptedRows: Array<{ doc_type: string; version: string }>): DocKey[] {
  const accepted = new Set(
    acceptedRows
      .filter((row) => row.version === DOC_CATALOG[row.doc_type as DocKey]?.version)
      .map((row) => row.doc_type),
  );
  return requiredDocsForRole(role).filter((key) => !accepted.has(key));
}

export function isValidDocSelection(role: Role, selected: unknown): selected is DocKey[] {
  if (!Array.isArray(selected) || selected.length === 0) return false;
  const required = new Set(requiredDocsForRole(role));
  return selected.every((key) => typeof key === "string" && required.has(key as DocKey)) &&
    new Set(selected).size === selected.length;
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
  if (body.action === "status") {
    const { data: rows, error } = await admin
      .from("terms_acceptances")
      .select("doc_type,version,document_title,accepted_at")
      .eq("user_id", authData.user.id)
      .in("doc_type", required);
    if (error) {
      console.error("legal-consent: acceptance lookup failed", error.message);
      return json({ error: "Unable to verify legal acceptances" }, 503);
    }
    const missing = getMissingDocs(role, rows ?? []);
    return json({
      role,
      required: required.map((key) => ({ key, ...DOC_CATALOG[key] })),
      accepted: required.filter((key) => !missing.includes(key)),
      missing: missing.map((key) => ({ key, ...DOC_CATALOG[key] })),
    });
  }

  if (body.action === "accept") {
    if (!isValidDocSelection(role, body.doc_types)) {
      return json({ error: "Invalid document selection" }, 400);
    }
    const selected = body.doc_types.filter((key) => required.includes(key));
    const { data: currentRows, error: currentError } = await admin
      .from("terms_acceptances")
      .select("doc_type,version")
      .eq("user_id", authData.user.id)
      .in("doc_type", selected);
    if (currentError) {
      console.error("legal-consent: pre-insert lookup failed", currentError.message);
      return json({ error: "Unable to verify existing acceptances" }, 503);
    }
    const missing = getMissingDocs(role, currentRows ?? []);
    const toInsert = selected.filter((key) => missing.includes(key));
    if (toInsert.length) {
      const records = toInsert.map((key) => ({
        user_id: authData.user.id,
        doc_type: key,
        version: DOC_CATALOG[key].version,
        source: "login_gate",
        document_title: DOC_CATALOG[key].title,
        // Deliberately null: this deployment does not yet have a server-owned byte-exact
        // legal-document catalog, so it must not claim a content fingerprint it cannot prove.
        document_hash: null,
      }));
      const { error } = await admin
        .from("terms_acceptances")
        .upsert(records, {
          onConflict: "user_id,doc_type,version",
          ignoreDuplicates: true,
        });
      if (error) {
        console.error("legal-consent: acceptance write failed", error.message);
        return json({ error: "Unable to save legal acceptances" }, 503);
      }
    }

    const { data: rows, error } = await admin
      .from("terms_acceptances")
      .select("doc_type,version")
      .eq("user_id", authData.user.id)
      .in("doc_type", required);
    if (error) {
      console.error("legal-consent: post-write verification failed", error.message);
      return json({ error: "Unable to verify saved acceptances" }, 503);
    }
    const stillMissing = getMissingDocs(role, rows ?? []);
    return json({
      role,
      accepted: required.filter((key) => !stillMissing.includes(key)),
      missing: stillMissing.map((key) => ({ key, ...DOC_CATALOG[key] })),
    });
  }

  return json({ error: "Unsupported action" }, 400);
}

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: corsHeaders });
}

if (import.meta.main) {
  Deno.serve(handleRequest);
}
