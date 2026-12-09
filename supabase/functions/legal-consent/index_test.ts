import { assertEquals, assertNotEquals, assert } from "jsr:@std/assert@1.0.7";
import {
  DOCUMENT_KEYS,
  DOCUMENT_VERSIONS,
  canonicalDocumentContent,
  requiredDocumentTypesForRole,
  canAcceptLegalDocuments,
} from "../../../assets/js/legal-documents.js";
import {
  getMissingDocs,
  isValidDocSelection,
  normalizeRole,
  requiredDocsForRole,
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

Deno.test("stale versions do not satisfy current consent", () => {
  const missing = getMissingDocs("client", [
    { doc_type: "terms", version: "old-version" },
    { doc_type: "privacy", version: DOCUMENT_VERSIONS.privacy },
  ]);
  assertEquals(missing, ["terms", "returns", "aup", "complaints"]);
});

Deno.test("invalid, duplicate, empty and cross-role selections are rejected", () => {
  assertEquals(isValidDocSelection("client", requiredDocsForRole("client")), true);
  assertEquals(isValidDocSelection("client", ["terms"]), false);
  assertEquals(isValidDocSelection("client", ["merchant"]), false);
  assertEquals(isValidDocSelection("client", ["terms", "terms"]), false);
  assertEquals(isValidDocSelection("client", []), false);
  assertEquals(isValidDocSelection("client", ["terms", "not-a-doc"]), false);
});

Deno.test("draft documents cannot be accepted as final legal consent", () => {
  assertEquals(canAcceptLegalDocuments(DOCUMENT_KEYS), false);
  assertEquals(DOCUMENT_KEYS.every(key => canAcceptLegalDocuments([key])), false);
});
