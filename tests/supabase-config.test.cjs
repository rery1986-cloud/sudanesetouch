"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { resolveSupabaseConfig, resolveServerConfig } = require("../assets/js/supabase-config.js");

const PROD = { url: "https://gjoybqpjmiobsoskzlgf.supabase.co", key: "sb_publishable_PRODTESTKEY" };
const TESTCFG = { env: "preview", url: "https://exampletest.supabase.co", key: "sb_publishable_TESTKEY" };
const LOCAL = { env: "local", url: "http://127.0.0.1:54321", key: "sb_publishable_LOCALKEY" };

test("production host uses explicit production config", () => {
  for (const h of ["sudanesetouch.com", "www.sudanesetouch.com", "sudanesetouch.vercel.app", "sudanesetouch-rery1986-2759.vercel.app", "sudanesetouch-git-main-rery1986-2759.vercel.app"]) {
    const r = resolveSupabaseConfig({ hostname: h, injected: null, production: PROD });
    assert.equal(r.ok, true); assert.equal(r.env, "production"); assert.equal(r.url, PROD.url);
  }
});
test("preview host without config is blocked, never falls back to prod", () => {
  const r = resolveSupabaseConfig({ hostname: "sudanesetouch-git-x.vercel.app", injected: null, production: PROD });
  assert.equal(r.ok, false); assert.equal(r.reason, "non_production_config_missing");
});
test("preview deployment hash host without config is blocked", () => {
  const r = resolveSupabaseConfig({ hostname: "sudanesetouch-abc123-rery1986-2759.vercel.app", injected: null, production: PROD });
  assert.equal(r.ok, false); assert.equal(r.reason, "non_production_config_missing");
});
test("preview host with production URL injected is blocked", () => {
  const r = resolveSupabaseConfig({ hostname: "x.vercel.app", injected: { env: "preview", url: PROD.url, key: PROD.key }, production: PROD });
  assert.equal(r.ok, false); assert.equal(r.reason, "production_url_in_non_production");
});
test("preview host with env=production is blocked", () => {
  const r = resolveSupabaseConfig({ hostname: "x.vercel.app", injected: { env: "production", url: PROD.url, key: PROD.key }, production: PROD });
  assert.equal(r.ok, false);
});
test("preview host with valid test config connects to test only", () => {
  const r = resolveSupabaseConfig({ hostname: "x.vercel.app", injected: TESTCFG, production: PROD });
  assert.equal(r.ok, true); assert.equal(r.url, TESTCFG.url);
});
test("localhost with local config connects locally; without config blocked", () => {
  assert.equal(resolveSupabaseConfig({ hostname: "localhost", injected: LOCAL, production: PROD }).ok, true);
  assert.equal(resolveSupabaseConfig({ hostname: "127.0.0.1", injected: null, production: PROD }).ok, false);
});
test("wrong/malformed config is blocked everywhere non-prod", () => {
  for (const injected of [
    { env: "preview", url: "not-a-url", key: TESTCFG.key },
    { env: "preview", url: TESTCFG.url, key: "not-a-publishable-key" },
    { env: "staging", url: TESTCFG.url, key: TESTCFG.key },
    { env: "", url: TESTCFG.url, key: TESTCFG.key },
  ]) {
    assert.equal(resolveSupabaseConfig({ hostname: "x.vercel.app", injected, production: PROD }).ok, false, JSON.stringify(injected.env));
  }
});
test("non-prod config on production host is blocked (no test data on prod domain)", () => {
  const r = resolveSupabaseConfig({ hostname: "www.sudanesetouch.com", injected: TESTCFG, production: PROD });
  assert.equal(r.ok, false);
});
test("server: preview deployment without ST env is blocked", () => {
  const r = resolveServerConfig({ VERCEL_ENV: "preview" }, "x.vercel.app", PROD);
  assert.equal(r.ok, false);
});
test("server: preview deployment with prod ST url is blocked", () => {
  const r = resolveServerConfig({ VERCEL_ENV: "preview", ST_SUPABASE_ENV: "preview", ST_SUPABASE_URL: PROD.url, ST_SUPABASE_PUBLISHABLE_KEY: PROD.key }, "x.vercel.app", PROD);
  assert.equal(r.ok, false);
});
test("server: production deployment on preview host is blocked", () => {
  const r = resolveServerConfig({ VERCEL_ENV: "production" }, "x.vercel.app", PROD);
  assert.equal(r.ok, false);
});
test("server: production deployment on production host allowed", () => {
  const r = resolveServerConfig({ VERCEL_ENV: "production" }, "www.sudanesetouch.com", PROD);
  assert.equal(r.ok, true); assert.equal(r.env, "production");
});

function fakeRes() {
  return { statusCode: 0, headers: {}, body: "",
    setHeader(k, v) { this.headers[k] = v; },
    end(b) { this.body = b || ""; } };
}
test("api/store-og on preview without test config: 503 and zero fetch", async () => {
  const handler = require("../api/store-og.js");
  const oldEnv = { ...process.env }; const oldFetch = global.fetch;
  let fetches = 0; global.fetch = async () => { fetches++; throw new Error("must not fetch"); };
  process.env.VERCEL_ENV = "preview"; process.env.VERCEL_URL = "x.vercel.app";
  delete process.env.ST_SUPABASE_ENV; delete process.env.ST_SUPABASE_URL; delete process.env.ST_SUPABASE_PUBLISHABLE_KEY;
  try {
    const res = fakeRes();
    await handler({ method: "GET", headers: { host: "x.vercel.app" }, query: { id: "123e4567-e89b-42d3-a456-426614174000" } }, res);
    assert.equal(res.statusCode, 503); assert.equal(fetches, 0);
  } finally { process.env = oldEnv; global.fetch = oldFetch; }
});
test("api/provider-og on preview with prod ST url: 503 and zero fetch", async () => {
  delete require.cache[require.resolve("../api/provider-og.js")];
  const handler = require("../api/provider-og.js");
  const oldEnv = { ...process.env }; const oldFetch = global.fetch;
  let fetches = 0; global.fetch = async () => { fetches++; throw new Error("must not fetch"); };
  process.env.VERCEL_ENV = "preview"; process.env.VERCEL_URL = "x.vercel.app";
  process.env.ST_SUPABASE_ENV = "preview"; process.env.ST_SUPABASE_URL = PROD.url; process.env.ST_SUPABASE_PUBLISHABLE_KEY = PROD.key;
  try {
    const res = fakeRes();
    await handler({ method: "GET", headers: { host: "x.vercel.app" }, query: { id: "123e4567-e89b-42d3-a456-426614174000" } }, res);
    assert.equal(res.statusCode, 503); assert.equal(fetches, 0);
  } finally { process.env = oldEnv; global.fetch = oldFetch; }
});
