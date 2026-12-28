// P1 closure: merchant-contact protection draft — local simulation.
// No production contact. The JS model mirrors the draft SQL logic and reads
// its limits from the draft itself, so drift between draft and test fails.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const draft = fs.readFileSync(path.join(root, "docs/drafts/merchant-contact-protection-DRAFT.sql"), "utf8");
const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
const commerce = fs.readFileSync(path.join(root, "assets/js/commerce.js"), "utf8");

const hourly = Number(draft.match(/limit_hourly_new constant int := (\d+)/)[1]);
const daily = Number(draft.match(/limit_daily_new\s+constant int := (\d+)/)[1]);

// Mirror of the draft function: log entries {actor, merchant, outcome, at(ms)}
function makeReveal(log) {
  return function reveal({ actor, merchant, now, isOwner = false, isAdmin = false, isActive = true, phone = "PHONE" }) {
    if (!actor || !merchant) return null;
    if (isOwner || isAdmin) {
      log.push({ actor, merchant, outcome: isOwner ? "owner" : "admin", at: now });
      return phone;
    }
    if (!isActive) {
      log.push({ actor, merchant, outcome: "disabled", at: now });
      throw new Error("account_disabled");
    }
    const H = 3600e3, D = 24 * H;
    const already = log.some(l => l.actor === actor && l.merchant === merchant &&
      (l.outcome === "revealed" || l.outcome === "repeat") && l.at > now - D);
    if (already) {
      log.push({ actor, merchant, outcome: "repeat", at: now });
      return phone;
    }
    const distinct = since => new Set(log.filter(l =>
      l.actor === actor && l.outcome === "revealed" && l.at > since).map(l => l.merchant)).size;
    if (distinct(now - H) >= hourly || distinct(now - D) >= daily) {
      log.push({ actor, merchant, outcome: "rate_limited", at: now });
      throw new Error("contact_reveal_rate_limited");
    }
    log.push({ actor, merchant, outcome: "revealed", at: now });
    return phone;
  };
}

test("draft is outside migrations and marked not applied", () => {
  assert.match(draft, /DRAFT ONLY — NOT APPLIED/);
  const mig = fs.readdirSync(path.join(root, "supabase/migrations"));
  assert.ok(!mig.some(f => /contact.*protection|reveal/i.test(f)), "draft must not be a migration");
});

test("draft: identity, is_active, advisory lock, audit log without phone", () => {
  assert.match(draft, /auth\.uid\(\)/);
  assert.match(draft, /NOT p\.is_active/);
  assert.match(draft, /pg_advisory_xact_lock/);
  assert.match(draft, /CREATE TABLE IF NOT EXISTS public\.contact_reveal_log/);
  const table = draft.slice(draft.indexOf("contact_reveal_log ("), draft.indexOf(");", draft.indexOf("contact_reveal_log (")));
  assert.ok(!/phone/i.test(table), "audit log must not store the phone number");
  assert.match(draft, /REVOKE ALL ON public\.contact_reveal_log FROM PUBLIC, anon, authenticated/);
  assert.match(draft, /REVOKE EXECUTE ON FUNCTION public\.get_merchant_contact\(uuid\) FROM PUBLIC, anon/);
});

test("bulk collection of all merchants is blocked by hourly+daily limits", () => {
  const log = [], reveal = makeReveal(log), t0 = Date.now();
  let got = 0, blocked = 0;
  for (let i = 0; i < 66; i++) {
    try { reveal({ actor: "u1", merchant: "m" + i, now: t0 + i * 1000 }); got++; }
    catch (e) { assert.equal(e.message, "contact_reveal_rate_limited"); blocked++; }
  }
  assert.equal(got, hourly, "only the hourly allowance of new merchants");
  assert.equal(blocked, 66 - hourly);
  // Even spreading over hours, the daily cap stops a full sweep in one day.
  const log2 = [], reveal2 = makeReveal(log2);
  let got2 = 0;
  for (let i = 0; i < 66; i++) {
    try { reveal2({ actor: "u1", merchant: "m" + i, now: t0 + i * 20 * 60e3 }); got2++; } catch (e) { /* limited */ }
  }
  assert.ok(got2 <= daily, "daily cap bounds one-day collection, got " + got2);
  assert.ok(got2 < 66, "cannot collect all 66 merchant numbers in a day");
});

test("legitimate use: few merchants, repeats free, window expiry restores", () => {
  const log = [], reveal = makeReveal(log), t0 = Date.now();
  for (let i = 0; i < 5; i++) assert.equal(reveal({ actor: "u", merchant: "m" + i, now: t0 }), "PHONE");
  for (let i = 0; i < 20; i++) assert.equal(reveal({ actor: "u", merchant: "m0", now: t0 + i }), "PHONE");
  // After hourly window passes, new merchants allowed again.
  assert.equal(reveal({ actor: "u", merchant: "new", now: t0 + 3600e3 + 1 }), "PHONE");
});

test("disabled account rejected; owner/admin exempt and logged", () => {
  const log = [], reveal = makeReveal(log), t0 = Date.now();
  assert.throws(() => reveal({ actor: "u", merchant: "m", now: t0, isActive: false }), /account_disabled/);
  for (let i = 0; i < 100; i++) reveal({ actor: "admin", merchant: "m" + i, now: t0, isAdmin: true });
  reveal({ actor: "owner", merchant: "own", now: t0, isOwner: true });
  assert.ok(log.some(l => l.outcome === "disabled"));
  assert.equal(log.filter(l => l.outcome === "admin").length, 100);
  assert.ok(log.some(l => l.outcome === "owner"));
});

test("every attempt is audit-logged with an outcome", () => {
  const log = [], reveal = makeReveal(log), t0 = Date.now();
  for (let i = 0; i < hourly + 2; i++) { try { reveal({ actor: "u", merchant: "m" + i, now: t0 }); } catch (e) {} }
  assert.equal(log.length, hourly + 2);
  assert.ok(log.every(l => ["revealed", "repeat", "owner", "admin", "order_exempt", "rate_limited", "disabled"].includes(l.outcome)));
});

test("draft exempts a customer with a real order at that merchant", () => {
  assert.match(draft, /order_exempt/);
  assert.match(draft, /sales_orders/);
  assert.match(draft, /customer_user_id = actor/);
});

test("frontend handles rate-limit/disabled without breaking WhatsApp flow", () => {
  assert.match(index, /contact_reveal_rate_limited/);
  assert.match(index, /account_disabled/);
  assert.match(commerce, /contact_reveal_rate_limited/);
  assert.match(commerce, /account_disabled/);
  // Existing legitimate paths still call the RPC.
  assert.match(index, /get_merchant_contact/);
  assert.match(commerce, /get_merchant_contact/);
});
