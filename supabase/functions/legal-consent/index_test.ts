import { assertEquals, assertNotEquals, assert } from "jsr:@std/assert@1.0.7";
import {
  DOCUMENT_KEYS,
  DOCUMENT_VERSIONS,
  DOCUMENT_TITLES,
  DOCUMENT_STATUSES,
  canonicalDocumentContent,
  requiredDocumentTypesForRole,
  canAcceptLegalDocuments,
} from "../../../assets/js/legal-documents.js";
import {
  getMissingDocs,
  isValidDocSelection,
  normalizeRole,
  requiredDocsForRole,
  sha256Hex,
  verifyDocumentFingerprint,
  verifyApprovedCatalogDocuments,
} from "./index.ts";

Deno.test("shared source contains exactly seven legal documents", () => {
  assertEquals(DOCUMENT_KEYS, ["terms", "privacy", "returns", "aup", "complaints", "merchant", "provider"]);
  assertEquals(new Set(DOCUMENT_KEYS).size, 7);
});

Deno.test("each legal document has its own version", () => {
  const versions = DOCUMENT_KEYS.map((key) => DOCUMENT_VERSIONS[key as keyof typeof DOCUMENT_VERSIONS]);
  assertEquals(new Set(versions).size, 7);
  assert(versions.every((version) => typeof version === "string" && version.length > 0));
});

Deno.test("canonical content is stable and binds document identity", () => {
  for (const key of DOCUMENT_KEYS) {
    assertEquals(canonicalDocumentContent(key), canonicalDocumentContent(key));
    const canonical = canonicalDocumentContent(key);
    assert(!canonical.includes("<article"));
    assert(canonical.includes(JSON.stringify(key)));
    assert(canonical.includes(JSON.stringify(DOCUMENT_VERSIONS[key as keyof typeof DOCUMENT_VERSIONS])));
  }
});

Deno.test("document identity and content changes produce different SHA-256 fingerprints", async () => {
  const hash = async (value: string) => {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  };
  const content = canonicalDocumentContent("terms");
  assertNotEquals(await hash(content), await hash(content + " "));
  assertNotEquals(await hash(content), await hash(canonicalDocumentContent("privacy")));
});

Deno.test("SHA-256 binds type, title, version and legal content independently of approval status", async () => {
  const hash = async (value: string) => {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  };
  const original = JSON.parse(canonicalDocumentContent("terms"));
  assertEquals(original.document_type, "terms");
  assertEquals(original.document_title, DOCUMENT_TITLES.terms);
  assertEquals(original.document_version, DOCUMENT_VERSIONS.terms);
  assertEquals("document_status" in original, false);
  assertEquals(Object.values(DOCUMENT_STATUSES), ["draft", "draft", "draft", "draft", "draft", "draft", "draft"]);
  assert(typeof original.introduction === "string");
  const baseline = await hash(JSON.stringify(original));
  for (const [field, replacement] of [
    ["document_type", "privacy"],
    ["document_title", original.document_title + " "],
    ["document_version", original.document_version + "-changed"],
    ["introduction", original.introduction + " "],
  ] as const) {
    const changed = { ...original, [field]: replacement };
    assertNotEquals(baseline, await hash(JSON.stringify(changed)), field);
  }
});

Deno.test("edge function and browser import the same role policy", () => {
  for (const role of ["client", "merchant", "provider", "admin", "moderator"] as const) {
    assertEquals(requiredDocsForRole(role), requiredDocumentTypesForRole(role));
  }
});

Deno.test("client receives base documents only", () => {
  assertEquals(requiredDocsForRole("client"), ["terms", "privacy", "returns", "aup", "complaints"]);
});

Deno.test("merchant and provider receive their own agreement", () => {
  assertEquals(requiredDocsForRole("merchant").at(-1), "merchant");
  assertEquals(requiredDocsForRole("provider").at(-1), "provider");
});

Deno.test("admin and moderator are exempt from the ordinary consent gate", () => {
  assertEquals(requiredDocsForRole("admin"), []);
  assertEquals(requiredDocsForRole("moderator"), []);
});

Deno.test("unknown roles are rejected", () => {
  assertEquals(normalizeRole("owner"), null);
});

Deno.test("stale versions and legacy rows without hashes do not satisfy current consent", async () => {
  const missing = await getMissingDocs("client", [
    { doc_type: "terms", version: "old-version", document_hash: null },
    { doc_type: "privacy", version: DOCUMENT_VERSIONS.privacy, document_hash: null },
  ], ["terms", "privacy"]);
  assertEquals(missing, ["terms", "privacy"]);
});

Deno.test("server fingerprint verifier accepts only exact shared UTF-8 content and SHA-256", async () => {
  const content = canonicalDocumentContent("terms");
  const hash = await sha256Hex(content);
  assertEquals(await verifyDocumentFingerprint("terms", content, hash), true);
  assertEquals(await verifyDocumentFingerprint("terms", content + " ", hash), false);
  assertEquals(await verifyDocumentFingerprint("terms", content, await sha256Hex(content + " ")), false);
  assertEquals(await verifyDocumentFingerprint("privacy", content, hash), false);
});

Deno.test("matching version and exact server hash satisfy a prior acceptance", async () => {
  const content = canonicalDocumentContent("privacy");
  const hash = await sha256Hex(content);
  assertEquals(await getMissingDocs("client", [
    { doc_type: "privacy", version: DOCUMENT_VERSIONS.privacy, document_hash: hash },
  ], ["privacy"]), []);
});

Deno.test("database cannot elevate a draft document to approved", async () => {
  const content = canonicalDocumentContent("terms");
  const hash = await sha256Hex(content);
  assertEquals(await verifyApprovedCatalogDocuments([{
    key: "terms",
    version: DOCUMENT_VERSIONS.terms,
    title: DOCUMENT_TITLES.terms,
    status: "approved",
    content,
    document_hash: hash,
  }]), false);
  assertEquals(await verifyApprovedCatalogDocuments([]), true);
});

Deno.test("selection is limited to the exact outstanding approved set", () => {
  assertEquals(isValidDocSelection("client", requiredDocsForRole("client")), true);
  assertEquals(isValidDocSelection("client", ["terms"], ["terms"]), true);
  assertEquals(isValidDocSelection("client", ["terms", "privacy"], ["terms"]), false);
  assertEquals(isValidDocSelection("client", ["merchant"], ["terms"]), false);
  assertEquals(isValidDocSelection("client", ["terms", "terms"], ["terms"]), false);
  assertEquals(isValidDocSelection("client", [], ["terms"]), false);
  assertEquals(isValidDocSelection("client", ["terms"], []), false);
  assertEquals(isValidDocSelection("client", ["terms", "not-a-doc"], ["terms"]), false);
});

Deno.test("draft-only catalogues create no consent requirement for ordinary roles", async () => {
  for (const role of ["client", "merchant", "provider"] as const) {
    assertEquals(await getMissingDocs(role, [], []), []);
    assertEquals(isValidDocSelection(role, [], []), false);
  }
});

Deno.test("a newly approved version is required even when historical rows exist", async () => {
  assertEquals(await getMissingDocs("client", [
    { doc_type: "terms", version: "old-version", document_hash: null },
    { doc_type: "privacy", version: DOCUMENT_VERSIONS.privacy, document_hash: await sha256Hex(canonicalDocumentContent("privacy")) },
  ], ["terms", "privacy"]), ["terms"]);
});

Deno.test("draft documents cannot be accepted as final legal consent", () => {
  assertEquals(canAcceptLegalDocuments(DOCUMENT_KEYS), false);
  assertEquals(DOCUMENT_KEYS.every(key => canAcceptLegalDocuments([key])), false);
});
