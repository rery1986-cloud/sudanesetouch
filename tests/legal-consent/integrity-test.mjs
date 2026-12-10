import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const api = process.env.API_URL;
const anon = process.env.ANON_KEY;
const userId = process.env.TEST_USER_D_ID;
const token = process.env.TEST_USER_D_TOKEN;
assert.ok(api && anon && userId && token, "local Supabase test environment is incomplete");

const headers = {
  apikey: anon,
  Authorization: "Bearer " + token,
  "Content-Type": "application/json",
  Prefer: "return=representation"
};
const digest = value => createHash("sha256").update(value, "utf8").digest("hex");
async function edge(body) {
  const response = await fetch(api + "/functions/v1/legal-consent", {
    method: "POST", headers, body: JSON.stringify(body)
  });
  const raw = await response.text();
  let data;
  try { data = JSON.parse(raw); } catch { data = raw; }
  return { status: response.status, data };
}
async function rest(path, method = "GET", body) {
  const response = await fetch(api + "/rest/v1/" + path, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body)
  });
  const raw = await response.text();
  let data;
  try { data = JSON.parse(raw); } catch { data = raw; }
  return { status: response.status, data };
}
let passed = 0;
const check = async (name, fn) => { await fn(); console.log("PASS " + (++passed) + " — " + name); };

const docs = ["terms", "privacy", "returns", "aup", "complaints", "provider"];
await check("C accepts only the current approved required document set", async () => {
  const result = await edge({
    action: "accept",
    doc_types: docs,
    // These untrusted fields must never be used as the accepted document identity.
    document_type: "forged-type",
    document_title: "Forged title",
    document_version: "forged-version",
    document_hash: "0".repeat(64)
  });
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.equal(result.data.saved_count, docs.length);
  assert.equal(result.data.missing.length, 0);
});

await check("Edge rejects a document selection that does not match the caller role without partial writes", async () => {
  const before = await rest("terms_acceptances?select=id&user_id=eq." + userId);
  assert.equal(before.status, 200, JSON.stringify(before.data));
  const rejected = await edge({ action: "accept", doc_types: docs.slice(1) });
  assert.equal(rejected.status, 400, JSON.stringify(rejected.data));
  const after = await rest("terms_acceptances?select=id&user_id=eq." + userId);
  assert.equal(after.status, 200, JSON.stringify(after.data));
  assert.deepEqual(after.data, before.data);
});

let status;
await check("stored acceptance metadata exactly matches the approved server catalogue", async () => {
  const result = await edge({ action: "status" });
  assert.equal(result.status, 200, JSON.stringify(result.data));
  status = result.data;
  assert.equal(status.required.length, docs.length);
  assert.ok(status.required.every(doc => doc.status === "approved"));
  const rows = await rest("terms_acceptances?select=user_id,doc_type,version,document_title,document_hash&user_id=eq." + userId);
  assert.equal(rows.status, 200, JSON.stringify(rows.data));
  assert.equal(rows.data.length, docs.length);
  for (const key of docs) {
    const canonical = status.required.find(doc => doc.key === key);
    const saved = rows.data.find(row => row.doc_type === key);
    assert.ok(canonical && saved, "missing document " + key);
    assert.equal(saved.user_id, userId);
    assert.equal(saved.version, canonical.version);
    assert.equal(saved.document_title, canonical.title);
    assert.equal(saved.document_hash, canonical.document_hash);
    assert.equal(saved.document_hash, digest(canonical.content));
  }
});

await check("a content change produces a different SHA-256 fingerprint", async () => {
  const original = status.required.find(doc => doc.key === "terms");
  assert.notEqual(digest(original.content), digest(original.content + " "));
});
await check("a version change produces a different SHA-256 fingerprint", async () => {
  const original = status.required.find(doc => doc.key === "terms");
  const changed = JSON.parse(original.content);
  changed.document_version += "-tampered";
  assert.notEqual(digest(original.content), digest(JSON.stringify(changed)));
});

await check("client cannot alter a saved acceptance to impersonate another version", async () => {
  const result = await rest(
    "terms_acceptances?user_id=eq." + userId + "&doc_type=eq.terms",
    "PATCH",
    { version: "forged-version", document_title: "Forged title", document_hash: "0".repeat(64) }
  );
  assert.ok(result.status >= 400, "unexpected successful mutation: " + JSON.stringify(result));
  const reread = await rest("terms_acceptances?select=version,document_title,document_hash&user_id=eq." + userId + "&doc_type=eq.terms");
  assert.equal(reread.status, 200);
  const canonical = status.required.find(doc => doc.key === "terms");
  assert.deepEqual(reread.data[0], {
    version: canonical.version,
    document_title: canonical.title,
    document_hash: canonical.document_hash
  });
});

await check("client cannot insert a forged acceptance with mismatched identity or hash", async () => {
  const result = await rest("terms_acceptances", "POST", {
    user_id: userId, doc_type: "terms", version: "forged-version",
    source: "login_gate", document_title: "Forged title", document_hash: "0".repeat(64)
  });
  assert.ok(result.status >= 400, "unexpected successful forged insert: " + JSON.stringify(result));
});

console.log("CONSENT_INTEGRITY_TESTS_TOTAL=" + passed);
console.log("CONSENT_INTEGRITY_TESTS_FAILED=0");
