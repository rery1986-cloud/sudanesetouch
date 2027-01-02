"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const ID = "123e4567-e89b-42d3-a456-426614174000";
function fakeRes() {
  return { statusCode: 0, headers: {}, body: "",
    setHeader(k, v) { this.headers[k] = v; },
    end(b) { this.body = b || ""; } };
}
async function run(handlerPath, host, row) {
  delete require.cache[require.resolve(handlerPath)];
  const handler = require(handlerPath);
  const oldEnv = { ...process.env }; const oldFetch = global.fetch;
  process.env.VERCEL_ENV = "production"; delete process.env.VERCEL_URL;
  delete process.env.ST_SUPABASE_ENV; delete process.env.ST_SUPABASE_URL; delete process.env.ST_SUPABASE_PUBLISHABLE_KEY;
  global.fetch = async () => ({ ok: true, json: async () => [row] });
  try {
    const res = fakeRes();
    await handler({ method: "GET", headers: { host }, query: { id: ID } }, res);
    return res;
  } finally { process.env = oldEnv; global.fetch = oldFetch; }
}

test("provider share link works on official Vercel alias host", async () => {
  const res = await run("../api/provider-og.js", "sudanesetouch.vercel.app",
    { id: ID, display_name: "مقدمة", service_categories: [], city: "", avatar_url: "", verification_status: "approved", subscription_paused: false });
  assert.equal(res.statusCode, 200);
  assert.match(res.body, /__PROVIDER_PUBLIC_ID/);
});
test("store share link works on official Vercel alias host", async () => {
  const res = await run("../api/store-og.js", "sudanesetouch.vercel.app",
    { id: ID, business_name: "متجر", display_name: "", avatar_url: "" });
  assert.equal(res.statusCode, 200);
  assert.match(res.body, /#store=/);
});
test("share links stay blocked on preview hosts", async () => {
  const p = await run("../api/provider-og.js", "sudanesetouch-abc123-rery1986-2759.vercel.app",
    { id: ID, display_name: "مقدمة", verification_status: "approved", subscription_paused: false });
  assert.notEqual(p.statusCode, 200);
  const s = await run("../api/store-og.js", "sudanesetouch-abc123-rery1986-2759.vercel.app",
    { id: ID, business_name: "متجر" });
  assert.notEqual(s.statusCode, 200);
});
test("store share link is generated on the canonical site URL", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  assert.match(html, /STORE_RICH_CARDS_ENABLED === true\) return SITE_URL \+ "s\/"/);
});
test("provider dashboard share button is gated on approval", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "assets/js/dashboard.js"), "utf8"); // phase 9
  assert.match(html, /p\.approval_status === "approved" && p\.subscription_paused !== true \? '<button type="button" data-copy-provider-link=/);
});
