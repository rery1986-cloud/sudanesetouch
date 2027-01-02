const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = p => fs.readFileSync(path.join(__dirname, "..", p), "utf8");

test("trial is 3 months from store creation, remaining days computed", () => {
  const src = read("assets/js/trial-countdown.js");
  const fn = src.slice(src.indexOf("function trialInfo"), src.indexOf("function trialDateText"));
  const trialInfo = new Function(fn + "; return trialInfo;")();
  const t = trialInfo("2026-11-27T10:00:00Z", "2027-01-02T10:00:00Z");
  assert.equal(t.end.toISOString().slice(0, 10), "2027-02-27");
  assert.equal(t.daysLeft, 56);
  assert.equal(t.expired, false);
  const old = trialInfo("2026-09-01T10:00:00Z", "2027-01-02T10:00:00Z");
  assert.equal(old.expired, true);
  assert.equal(trialInfo("not-a-date"), null);
});

test("merchant dashboard and admin stores show the countdown", () => {
  assert.ok(read("assets/js/dashboard.js").includes('id="trialCountdown"'));
  const adm = read("assets/js/admin-dashboard.js");
  assert.ok(adm.includes("عداد الفترة التجريبية"), "admin summary present");
  assert.ok(adm.includes("trialLine(x.created_at)"), "per-store remaining days");
  const idx = read("index.html");
  assert.ok(idx.includes("trial-countdown.js?v=20270102-trial"), "cache-busted include");
  assert.ok(idx.includes("loadTrialCountdown()"), "loader wired");
});

test("expiry notices at 30/7 days and expiry, once per store, no payment", () => {
  const sql = read("supabase/migrations/20270102000003_trial_countdown_notifications.sql");
  for (const m of ["'d30'", "'d7'", "'expired'"]) assert.ok(sql.includes(m), m);
  assert.ok(sql.includes("trial_notice_sent"), "once-only marker");
  assert.ok(sql.includes("interval '3 months'"), "3 months from creation");
  assert.ok(sql.includes("cron.schedule('trial-countdown-notices'"), "daily schedule");
  assert.ok(!/commission|payment|charge/i.test(sql.replace(/--.*$/gm, "")), "no commission/payment activation");
});
