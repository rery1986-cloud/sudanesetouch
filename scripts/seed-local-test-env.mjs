#!/usr/bin/env node
/*
 * Local-only test seed: admin + 2 demo stores + 1 customer (all fake).
 * Refuses any non-localhost Supabase URL. Never copies real data.
 * Usage:
 *   ST_LOCAL_SUPABASE_URL=http://127.0.0.1:54321 \
 *   ST_LOCAL_SERVICE_KEY=<local service key from `supabase status`> \
 *   node scripts/seed-local-test-env.mjs
 */
import { randomBytes } from "node:crypto";

const url = process.env.ST_LOCAL_SUPABASE_URL || "";
const serviceKey = process.env.ST_LOCAL_SERVICE_KEY || "";
let host;
try { host = new URL(url).hostname; } catch { host = ""; }
if (!["127.0.0.1", "localhost", "::1"].includes(host)) {
  console.error("REFUSED: seed is local-only; ST_LOCAL_SUPABASE_URL must be localhost.");
  process.exit(1);
}
if (!serviceKey) { console.error("REFUSED: ST_LOCAL_SERVICE_KEY missing (local key only)."); process.exit(1); }

const users = [
  { email: "admin@example.test", role: "admin", name: "إدارة تجريبية" },
  { email: "store1@example.test", role: "merchant", name: "متجر تجريبي ١", store: "متجر الاختبار الأول", currency: "SDG" },
  { email: "store2@example.test", role: "merchant", name: "متجر تجريبي ٢", store: "متجر الاختبار الثاني", currency: "SAR" },
  { email: "customer@example.test", role: "customer", name: "عميلة تجريبية" },
];

async function api(path, init = {}) {
  const r = await fetch(url + path, {
    ...init,
    headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  const text = await r.text();
  let body; try { body = JSON.parse(text); } catch { body = text; }
  return { ok: r.ok, status: r.status, body };
}

for (const u of users) {
  const password = "Test-" + randomBytes(9).toString("base64url") + "!";
  const created = await api("/auth/v1/admin/users", {
    method: "POST",
    body: JSON.stringify({ email: u.email, password, email_confirm: true, user_metadata: { full_name: u.name, role: u.role, seed: "p3-local" } }),
  });
  if (!created.ok) { console.log(u.email, "auth create:", created.status, "(may already exist)"); continue; }
  console.log(u.email, "created; local password:", password);
  if (u.store) {
    const m = await api("/rest/v1/merchants", {
      method: "POST", headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ user_id: created.body.id, business_name: u.store, verification_status: "approved", is_available: true, contact_phone: "+249000000001" }),
    });
    console.log("  merchant row:", m.status, m.ok ? "ok" : "(schema gap — check local migrations)");
  }
}
console.log("Done. Local fake data only; nothing was sent to production.");
