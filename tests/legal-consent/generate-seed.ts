import { DOCUMENT_KEYS, DOCUMENT_VERSIONS, DOCUMENT_TITLES, canonicalDocumentContent } from "../../assets/js/legal-documents.js";

const quote = (value: string) => "'" + value.replaceAll("'", "''") + "'";
const rows: string[] = [];
const approvals: string[] = ["\\set ON_ERROR_STOP on"];
for (const key of DOCUMENT_KEYS) {
  const version = DOCUMENT_VERSIONS[key];
  const content = canonicalDocumentContent(key);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
  const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  rows.push("(" + [quote(key), quote(version), quote(DOCUMENT_TITLES[key]), quote(content), quote(hash)].join(",") + ")");
  approvals.push("select legal_document_approver.approve_legal_document(" + quote(key) + "," + quote(version) + ");");
}

await Deno.writeTextFile("/tmp/legal-documents-seed.sql",
  "insert into public.legal_document_catalog(document_type,document_version,document_title,canonical_content,content_hash) values\n" + rows.join(",\n") + "\non conflict (document_type,document_version) do nothing;\n");
await Deno.writeTextFile("/tmp/legal-documents-approve.sql", approvals.join("\n") + "\n");
const termsVersion = DOCUMENT_VERSIONS.terms;
const nextTermsVersion = termsVersion + "-test2";
const termsObject = JSON.parse(canonicalDocumentContent("terms"));
termsObject.document_version = nextTermsVersion;
const nextContent = JSON.stringify(termsObject);
const nextDigest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(nextContent));
const nextHash = Array.from(new Uint8Array(nextDigest), (b) => b.toString(16).padStart(2, "0")).join("");
const nextVersionSql = [
  "insert into public.legal_document_catalog(document_type,document_version,document_title,canonical_content,content_hash) values('terms'," + quote(nextTermsVersion) + "," + quote(DOCUMENT_TITLES.terms) + "," + quote(nextContent) + "," + quote(nextHash) + ");",
  "select legal_document_approver.approve_legal_document('terms'," + quote(nextTermsVersion) + ");",
];
const immutable = [
  "\\set ON_ERROR_STOP on",
  ...nextVersionSql,
  "do $$ declare old_content text; old_hash text; begin",
  " if (select count(*) from public.legal_document_current) <> 7 then raise exception 'current pointers missing'; end if;",
  " select canonical_content,content_hash into old_content,old_hash from public.legal_document_catalog where document_type='terms' and document_version=" + quote(termsVersion) + ";",
  " if not exists(select 1 from public.legal_document_current where document_type='terms' and document_version=" + quote(nextTermsVersion) + ") then raise exception 'current pointer did not advance to new version'; end if;",
  " begin update public.legal_document_catalog set canonical_content='tampered' where document_type='terms' and document_version=" + quote(termsVersion) + "; raise exception 'approved UPDATE succeeded'; exception when SQLSTATE '55000' then null; end;",
  " begin delete from public.legal_document_catalog where document_type='terms' and document_version=" + quote(termsVersion) + "; raise exception 'approved DELETE succeeded'; exception when SQLSTATE '55000' then null; end;",
  " begin perform legal_document_approver.approve_legal_document('terms'," + quote(termsVersion) + "); raise exception 'repeat approval succeeded'; exception when SQLSTATE 'P0002' then null; end;",
  " if (select canonical_content from public.legal_document_catalog where document_type='terms' and document_version=" + quote(termsVersion) + ") <> old_content or (select content_hash from public.legal_document_catalog where document_type='terms' and document_version=" + quote(termsVersion) + ") <> old_hash then raise exception 'approved previous version content/hash changed'; end if;",
  "end $$;"
];
await Deno.writeTextFile("/tmp/legal-documents-post-approval.sql", immutable.join("\n") + "\n");
console.log("Generated seven exact canonical JavaScript documents, UTF-8 SHA-256 values, and isolated approval/immutability SQL.");
