import { DOCUMENT_KEYS, DOCUMENT_VERSIONS, DOCUMENT_TITLES, canonicalDocumentContent } from "../../assets/js/legal-documents.js";

const quote = (value: string) => "'" + value.replaceAll("'", "''") + "'";
const rows: string[] = [];
for (const key of DOCUMENT_KEYS) {
  const content = canonicalDocumentContent(key);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
  const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  rows.push("(" + [quote(key), quote(DOCUMENT_VERSIONS[key]), quote(DOCUMENT_TITLES[key]), quote(content), quote(hash)].join(",") + ")");
}
await Deno.writeTextFile("/tmp/legal-documents-seed.sql",
  "insert into public.legal_document_catalog(document_type,document_version,document_title,canonical_content,content_hash) values\n" + rows.join(",\n") + ";\n");
console.log("Seeded seven source-exact documents as draft; UTF-8 SHA-256 generated from JS canonical content.");
