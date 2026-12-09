import {
  getMissingDocs,
  isValidDocSelection,
  normalizeRole,
  requiredDocsForRole,
} from "./index.ts";
import { assertEquals } from "jsr:@std/assert@1.0.7";

Deno.test("client receives only base documents", () => {
  assertEquals(requiredDocsForRole("client"), ["terms", "privacy", "returns", "aup", "complaints"]);
});

Deno.test("merchant and provider receive their own agreement", () => {
  assertEquals(requiredDocsForRole("merchant").at(-1), "merchant");
  assertEquals(requiredDocsForRole("provider").at(-1), "provider");
});

Deno.test("unknown and user-supplied roles are rejected", () => {
  assertEquals(normalizeRole("owner"), null);
  assertEquals(normalizeRole("admin"), "admin");
});

Deno.test("stale versions do not satisfy current consent", () => {
  const missing = getMissingDocs("client", [
    { doc_type: "terms", version: "old-version" },
    { doc_type: "privacy", version: "2026-12-09-privacy-v1" },
  ]);
  assertEquals(missing, ["terms", "returns", "aup", "complaints"]);
});

Deno.test("selection rejects impersonated, unknown, duplicate and empty documents", () => {
  assertEquals(isValidDocSelection("client", ["terms"]), true);
  assertEquals(isValidDocSelection("client", ["merchant"]), false);
  assertEquals(isValidDocSelection("client", ["terms", "terms"]), false);
  assertEquals(isValidDocSelection("client", []), false);
  assertEquals(isValidDocSelection("client", ["terms", "unknown"]), false);
});
