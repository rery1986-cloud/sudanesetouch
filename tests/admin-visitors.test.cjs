"use strict";
// اختبارات الزوار المجهولين — خصوصية بالبناء، بلا قاعدة إنتاج.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");
const V = require(path.join(root, "assets/js/admin-visitors.js"));
const src = fs.readFileSync(path.join(root, "assets/js/admin-visitors.js"), "utf8");
const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
const legal = fs.readFileSync(path.join(root, "assets/js/legal-text.js"), "utf8");
const mig = fs.readFileSync(path.join(root, "supabase/migrations/20261228000008_admin_visitors.sql"), "utf8");

test("tracker stores no identity: sessionStorage random id only", () => {
  assert.ok(src.includes("sessionStorage"), "معرف جلسة مؤقت");
  assert.ok(!src.includes("localStorage"), "لا معرف دائم");
  assert.ok(!/auth_user_id|\buser_id\b|\bemail\b|\bphone\b|ip_address|\bcity\b/.test(src), "لا هوية/رقم/بريد/مدينة/IP");
  assert.ok(index.includes('localStorage.removeItem("st_anon_id")'), "المعرف الدائم القديم يُزال");
  assert.ok(!index.includes('rpc("log_anon_usage"'), "التتبع القديم متوقف");
});

test("migration: locked tables, admin-only read, 90-day cleanup", () => {
  assert.ok(mig.includes("enable row level security"));
  assert.ok(mig.includes("revoke all on public.visitor_sessions from public, anon, authenticated"));
  assert.ok(mig.includes("revoke all on public.visitor_events from public, anon, authenticated"));
  assert.ok((mig.match(/private\.is_platform_admin\(\)/g) || []).length >= 2, "القراءة للإدارة العليا");
  assert.ok(mig.includes("interval '90 days'"), "حذف بعد 90 يوماً");
  assert.ok(mig.includes("visitor-data-cleanup-90d"), "cron يومي");
  assert.ok(!/create policy/i.test(mig), "لا سياسات وصول مباشر");
  for (const col of ["full_name", "email", "phone", "city", "ip_address", "user_id"])
    assert.ok(!new RegExp("^\\s+" + col + "\\s", "m").test(mig), "لا عمود " + col);
});

test("privacy policy discloses visitor sessions before activation", () => {
  assert.ok(legal.includes("إحصاءات الزوار المجهولة"));
  assert.ok(legal.includes("90 يوماً"));
  assert.ok(legal.includes("لا نستخدمها للإعلانات ولا نشاركها مع أي طرف ثالث"));
  assert.ok(legal.includes("الإدارة العليا"));
});

test("session state labels honest (open/bounce/registered/ended)", () => {
  const now = Date.now();
  const iso = t => new Date(t).toISOString();
  assert.equal(V.sessionState({ started_at: iso(now - 60000), last_seen_at: iso(now), page_count: 3 })[0], "مفتوحة");
  assert.equal(V.sessionState({ started_at: iso(now - 3600000), last_seen_at: iso(now - 3590000), page_count: 1 })[0], "مغادرة سريعة");
  assert.equal(V.sessionState({ started_at: iso(now - 3600000), last_seen_at: iso(now - 1800000), page_count: 4, is_registered: true })[0], "مسجّلة");
  assert.equal(V.sessionState({ started_at: iso(now - 3600000), last_seen_at: iso(now - 1800000), page_count: 4 })[0], "انتهت");
  assert.equal(V.fmtDur(400), "6:40");
});

test("index wires visitors tab admin-only and dashboard extras", () => {
  assert.ok(index.includes('["visitors", "◎ الزوار"]'));
  assert.ok(index.includes("صفحة الزوار متاحة للإدارة العليا فقط"));
  assert.ok(index.includes('<script src="/assets/js/admin-visitors.js"></script>'));
  assert.ok(index.includes("LamsaVisitors.renderExtras"));
  assert.ok(index.includes("LamsaVisitors.track(route)"));
});
