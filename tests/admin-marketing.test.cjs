"use strict";
// اختبارات تسويق P5 — منطق نقي ووصلات ثابتة، بلا قاعدة وبلا بيانات حقيقية.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const MKT = require(path.join(root, "assets/js/admin-marketing.js"));
const SA = require(path.join(root, "assets/js/super-admin.js"));
const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
const mig = fs.readFileSync(path.join(root, "supabase/migrations/20261228000006_marketing_p5.sql"), "utf8");

test("discount math mirrors server: percent rounded, fixed capped at amount", () => {
  assert.equal(MKT.discountAmount({ discount_type: "percent", discount_value: 10 }, 200), 20);
  assert.equal(MKT.discountAmount({ discount_type: "percent", discount_value: 12.5 }, 100), 12.5);
  assert.equal(MKT.discountAmount({ discount_type: "fixed", discount_value: 500 }, 300), 300);
  assert.equal(MKT.discountAmount({ discount_type: "fixed", discount_value: 50 }, 300), 50);
  assert.ok(mig.includes("round(p_amount * v_c.discount_value / 100.0, 2)"));
  assert.ok(mig.includes("least(v_c.discount_value, p_amount)"));
});

test("coupon input validation mirrors server rules", () => {
  const ok = { code: "WELCOME10", discount_type: "percent", discount_value: 10, per_user_limit: 1 };
  assert.equal(MKT.validateCouponInput(ok), "");
  assert.ok(MKT.validateCouponInput({ ...ok, code: "x" }));
  assert.ok(MKT.validateCouponInput({ ...ok, code: "bad code!" }));
  assert.ok(MKT.validateCouponInput({ ...ok, discount_value: 101 }));
  assert.ok(MKT.validateCouponInput({ ...ok, discount_value: 0 }));
  assert.ok(MKT.validateCouponInput({ code: "FIX50", discount_type: "fixed", discount_value: 50 }));
  assert.equal(MKT.validateCouponInput({ code: "FIX50", discount_type: "fixed", discount_value: 50, currency: "SDG" }), "");
  assert.ok(MKT.validateCouponInput({ ...ok, starts_at: "2026-12-29", ends_at: "2026-12-28" }));
  assert.ok(mig.includes("percent discount cannot exceed 100"));
  assert.ok(mig.includes("fixed discount requires a currency"));
});

test("coupon state + verdict reasons honest in Arabic", () => {
  const now = Date.parse("2026-12-28T12:00:00Z");
  assert.equal(MKT.couponState({ is_active: true }, now), "active");
  assert.equal(MKT.couponState({ is_active: false }, now), "inactive");
  assert.equal(MKT.couponState({ is_active: true, ends_at: "2026-12-01" }, now), "expired");
  assert.equal(MKT.couponState({ is_active: true, usage_limit: 5, used_count: 5 }, now), "exhausted");
  for (const r of ["not_found", "expired", "below_min_order", "store_mismatch",
    "category_mismatch", "currency_mismatch", "per_user_limit_reached"])
    assert.ok(MKT.REASON_AR[r] && mig.includes(`'${r}'`), r);
});

test("announcement validation + audiences; no public exposure in UI copy", () => {
  assert.deepEqual(MKT.AUDIENCES, ["all", "customers", "merchants", "providers"]);
  assert.equal(MKT.validateAnnouncementInput({ title: "عرض جديد", body: "تفاصيل العرض هنا", audience: "customers" }), "");
  assert.ok(MKT.validateAnnouncementInput({ title: "x", body: "تفاصيل", audience: "all" }));
  assert.ok(MKT.validateAnnouncementInput({ title: "عنوان صالح", body: "نص صالح هنا", audience: "women" }));
  const src = fs.readFileSync(path.join(root, "assets/js/admin-marketing.js"), "utf8");
  assert.ok(src.includes("لا تذكري أسماء مقدمات قسم النساء"));
  assert.ok(src.includes("لا واتساب ولا SMS"));
  assert.ok(src.includes("غير مربوط بإتمام الشراء بعد"));
});

test("index wires marketing tabs; moderator perm manage_ads; section note honest", () => {
  assert.ok(index.includes('src="/assets/js/admin-marketing.js"'));
  assert.ok(index.includes('["coupons",'));
  assert.ok(index.includes('["announcements",'));
  assert.ok(index.includes('coupons: ["manage_ads"], announcements: ["manage_ads"], notifications: ["manage_ads"]'));
  assert.ok(index.includes("renderCoupons") && index.includes("LamsaAdminNotifications"));
  assert.deepEqual(SA.sectionById("marketing").tabs,
    ["ads", "bazaars", "discounts", "coupons", "announcements", "subs"]);
  assert.ok(SA.sectionById("marketing").note.includes("بموافقة رؤي"));
  assert.ok(SA.sectionById("marketing").note.includes("غير مربوط بإتمام الشراء بعد"));
  assert.equal(SA.sectionById("marketing").status, "partial");
});

test("P5 migration: admin-only money/broadcast, staff lists, RLS no grants, privacy", () => {
  for (const fn of ["admin_list_campaign_coupons", "admin_upsert_campaign_coupon",
    "admin_set_campaign_coupon_active", "admin_delete_campaign_coupon",
    "validate_campaign_coupon", "redeem_campaign_coupon",
    "admin_list_announcements", "admin_create_announcement", "admin_send_announcement"])
    assert.ok(mig.includes("function public." + fn), fn);
  for (const t of ["campaign_coupons", "campaign_coupon_redemptions", "platform_announcements"]) {
    assert.ok(mig.includes(`create table if not exists public.${t}`), t);
    assert.ok(mig.includes(`revoke all on table public.${t} from public, anon, authenticated`), t);
  }
  assert.ok(mig.includes("mod_has_perm('manage_ads')"));
  assert.ok((mig.match(/is_platform_admin\(\)/g) || []).length >= 6);
  assert.ok(mig.includes("already redeemed; deactivate it instead"));
  assert.ok(mig.includes("announcement already sent"));
  assert.ok(mig.includes("p.role not in ('admin', 'moderator')"));
  assert.ok(mig.includes("insert into public.merchant_notifications"));
  assert.ok(mig.includes("NOT wired into checkout"));
  assert.ok(!/grant execute[^;]*to anon/i.test(mig));
  assert.ok(!mig.includes("contact_phone") && !mig.includes("phone_private"));
  assert.ok(!mig.includes("audience = 'women'") && !mig.includes("sp.audience"));
  assert.ok(mig.includes("revoke all on function public.redeem_campaign_coupon(text, numeric, text, uuid, text, text) from public, anon, authenticated"));
  assert.ok(mig.includes("revoke all on function public.validate_campaign_coupon(text, numeric, text, uuid, text) from public, anon, authenticated"));
  assert.ok(!/grant execute on function public\.(redeem|validate)_campaign_coupon/.test(mig));
  assert.ok(mig.includes("NOT applied to production"));
});
