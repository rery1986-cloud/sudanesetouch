"use strict";
// اختبارات عمليات الإدارة P2/P3 — منطق نقي ووصلات ثابتة، بلا قاعدة وبلا بيانات حقيقية.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const OPS = require(path.join(root, "assets/js/admin-ops.js"));
const SA = require(path.join(root, "assets/js/super-admin.js"));
const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
const migP2 = fs.readFileSync(path.join(root, "supabase/migrations/20261228000003_admin_ops_p2.sql"), "utf8");

test("suspend button: admin always, moderator only manage_reports on non-staff, never self", () => {
  const client = { id: "u1", role: "client", account_type: "client", is_active: true };
  assert.equal(OPS.canToggleUserActive({ id: "a", role: "admin" }, client), true);
  assert.equal(OPS.canToggleUserActive({ id: "u1", role: "admin" }, client), false);
  assert.equal(OPS.canToggleUserActive({ id: "m", role: "moderator", permissions: ["manage_reports"] }, client), true);
  assert.equal(OPS.canToggleUserActive({ id: "m", role: "moderator", permissions: ["manage_providers"] }, client), false);
  assert.equal(OPS.canToggleUserActive({ id: "m", role: "moderator", permissions: ["manage_reports"] },
    { id: "u2", role: "moderator", account_type: "moderator" }), false);
  assert.equal(OPS.canToggleUserActive({ id: "c", role: "client" }, client), false);
  assert.equal(OPS.canToggleUserActive(null, client), false);
  assert.ok(OPS.userActiveButton({ id: "a", role: "admin" }, client).includes("إيقاف الحساب"));
  assert.ok(OPS.userActiveButton({ id: "a", role: "admin" }, { ...client, is_active: false }).includes("تفعيل الحساب"));
  assert.equal(OPS.userActiveButton({ id: "c", role: "client" }, client), "-");
});

test("reason required to suspend, optional to activate, capped", () => {
  assert.ok(OPS.validateReason(false, ""));
  assert.equal(OPS.validateReason(false, "إساءة متكررة"), "");
  assert.equal(OPS.validateReason(true, ""), "");
  assert.ok(OPS.validateReason(false, "x".repeat(601)));
});

test("server errors mapped honestly, unknown shown as-is, missing RPC not claimed live", () => {
  assert.ok(OPS.friendlyError({ message: "not allowed" }).includes("غير مصرح"));
  assert.ok(OPS.friendlyError({ message: "cannot suspend a super admin" }).includes("الإدارة الرئيسية"));
  assert.ok(OPS.friendlyError({ message: "Could not find the function public.admin_set_user_active" }).includes("غير مفعّلة على الخادم بعد"));
  assert.equal(OPS.friendlyError({ message: "weird failure" }), "weird failure");
});

test("index wires admin-ops: script, all-products tab, user button, review log", () => {
  assert.ok(index.includes('src="/assets/js/admin-ops.js"'));
  assert.ok(index.includes('["all-products",'));
  assert.ok(index.includes("attachUserActiveButtons"));
  assert.ok(index.includes("renderAllProducts"));
  assert.ok(index.includes("renderReviewLog"));
  assert.ok(index.includes("admUserActiveCol"));
});

test("P2 migration: guards, audit, reviewer, no anon execute, no contact exposure", () => {
  for (const fn of ["admin_set_user_active", "admin_list_all_products", "admin_list_product_review_log"])
    assert.ok(migP2.includes("function public." + fn), fn);
  assert.ok(migP2.includes("cannot suspend a super admin"));
  assert.ok(migP2.includes("cannot change your own account state"));
  assert.ok(migP2.includes("mod_has_perm('manage_reports')"));
  assert.ok(migP2.includes("insert into public.admin_audit_log"));
  assert.ok(migP2.includes("decided_by)"));
  assert.ok(migP2.includes("(select auth.uid())"));
  assert.ok(!/grant execute[^;]*to anon/i.test(migP2));
  assert.ok(!migP2.includes("contact_phone"));
  assert.ok(migP2.includes("NOT applied to production"));
});

test("section notes honest: applied live, merchant-contact live, MFA available", () => {
  assert.ok(SA.sectionById("users").note.includes("مطبقة حية على الإنتاج"));
  assert.ok(SA.sectionById("products").note.includes("مطبقة حية على الإنتاج"));
  assert.deepEqual(SA.sectionById("products").tabs, ["product-review", "all-products"]);
  assert.ok(SA.sectionById("security").note.includes("حماية كشف أرقام التجار حية"));
  assert.ok(SA.sectionById("security").note.includes("MFA"));
  assert.equal(SA.sectionById("users").status, "working");
  assert.equal(SA.sectionById("products").status, "working");
});

const migP3 = fs.readFileSync(path.join(root, "supabase/migrations/20261228000004_admin_booking_p3.sql"), "utf8");

test("booking actions only for pending/confirmed, history always, no id no buttons", () => {
  const pend = OPS.bookingActions({ id: "b1", booking_number: 7, status: "pending" });
  assert.ok(pend.includes("إلغاء إداري") && pend.includes("إعادة جدولة") && pend.includes("السجل"));
  const done = OPS.bookingActions({ id: "b1", status: "completed" });
  assert.ok(!done.includes("إلغاء إداري") && done.includes("السجل"));
  assert.equal(OPS.bookingActions({ status: "pending" }), "-");
  assert.equal(OPS.bookingActions(null), "-");
});

test("P3 migration: history table RLS/no grants, guards, both-party notifications, no anon", () => {
  for (const fn of ["admin_cancel_booking", "admin_reschedule_booking", "admin_list_booking_history"])
    assert.ok(migP3.includes("function public." + fn), fn);
  assert.ok(migP3.includes("create table if not exists public.booking_admin_history"));
  assert.ok(migP3.includes("enable row level security"));
  assert.ok(migP3.includes("revoke all on table public.booking_admin_history from public, anon, authenticated"));
  assert.ok(migP3.includes("status not in ('pending', 'confirmed')"));
  assert.ok(migP3.includes("new time must be in the future"));
  assert.ok(migP3.includes("insert into public.merchant_notifications"));
  assert.ok(!/grant execute[^;]*to anon/i.test(migP3));
  assert.ok(!migP3.includes("contact_phone") && !migP3.includes("sp.audience") && !migP3.includes("sp.visibility"));
  assert.ok(migP3.includes("NOT applied to production"));
  assert.ok(index.includes("attachBookingButtons") && index.includes("bookingActions"));
  assert.ok(SA.sectionById("services").note.includes("مطبقة حية على الإنتاج"));
  assert.ok(SA.sectionById("services").note.includes("مقدمات النساء لا يظهرن خارج قسمهن"));
  assert.equal(SA.sectionById("services").status, "working");
});
