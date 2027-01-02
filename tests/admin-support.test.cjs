"use strict";
// اختبارات دعم P4 — منطق نقي ووصلات ثابتة، بلا قاعدة وبلا بيانات حقيقية.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const SUP = require(path.join(root, "assets/js/admin-support.js"));
const SA = require(path.join(root, "assets/js/super-admin.js"));
const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
const mig = fs.readFileSync(path.join(root, "supabase/migrations/20261228000005_support_p4.sql"), "utf8");

test("SLA hours per priority mirror server intervals", () => {
  assert.deepEqual(SUP.PRIORITY_SLA_HOURS, { urgent: 4, high: 12, normal: 48, low: 96 });
  for (const [p, h] of [["urgent", 4], ["high", 12], ["low", 96]])
    assert.ok(mig.includes(`when '${p}' then interval '${h} hours'`), p);
  assert.ok(mig.includes("else interval '48 hours'"));
});

test("overdue only for open/in_review past SLA; badge honest", () => {
  const now = Date.parse("2026-12-28T12:00:00Z");
  const late = { status: "open", sla_due_at: "2026-12-28T10:00:00Z" };
  assert.equal(SUP.isOverdue(late, now), true);
  assert.equal(SUP.isOverdue({ ...late, status: "in_review" }, now), true);
  assert.equal(SUP.isOverdue({ ...late, status: "answered" }, now), false);
  assert.equal(SUP.isOverdue({ ...late, status: "closed" }, now), false);
  assert.equal(SUP.isOverdue({ status: "open", sla_due_at: "2026-12-29T10:00:00Z" }, now), false);
  assert.equal(SUP.isOverdue({ status: "open" }, now), false);
  assert.ok(SUP.slaBadge(late, now).includes("متأخرة عن SLA منذ 2 ساعة"));
  assert.ok(SUP.slaBadge({ status: "closed", sla_due_at: late.sla_due_at }, now).includes("منتهية المعالجة"));
  assert.ok(SUP.priorityBadge("urgent").includes("عاجلة"));
});

test("status workflow transitions mirror server guard", () => {
  assert.deepEqual(SUP.allowedTransitions("open"), ["in_review", "answered", "closed"]);
  assert.deepEqual(SUP.allowedTransitions("closed"), ["open"]);
  assert.deepEqual(SUP.allowedTransitions("answered"), ["open", "in_review", "closed"]);
  assert.deepEqual(SUP.allowedTransitions("bogus"), []);
  assert.ok(mig.includes("when 'closed' then v_next = 'open'"));
  assert.ok(mig.includes("status transition % -> % is not allowed"));
});

test("errors mapped honestly; missing RPC detected for legacy fallback", () => {
  assert.ok(SUP.friendlyError({ message: "not allowed" }).includes("manage_reports"));
  assert.ok(SUP.friendlyError({ message: "assignee must be an active admin" }).includes("المسندة"));
  assert.equal(SUP.isMissingRpc({ message: "Could not find the function public.staff_list_support_assignees" }), true);
  assert.equal(SUP.isMissingRpc({ message: "not allowed" }), false);
  assert.equal(SUP.friendlyError({ message: "weird" }), "weird");
});

test("history lines label actions without exposing ids", () => {
  const a = SUP.historyLine({ action: "assigned", new_assignee_name: "مشرفة أ", actor_name: "الإدارة", created_at: "2026-12-28T10:00:00Z" });
  assert.equal(a.label, "أُسندت"); assert.ok(a.detail.includes("مشرفة أ"));
  const s = SUP.historyLine({ action: "status_changed", old_value: "open", new_value: "answered" });
  assert.ok(s.detail.includes("مفتوحة") && s.detail.includes("تم الرد"));
});

test("index wires support module with legacy fallback; section note honest", () => {
  assert.ok(index.includes('src="/assets/js/admin-support.js"'));
  assert.ok(index.includes("LamsaAdminSupport.renderSupport"));
  assert.ok(index.includes("sup.missing"));
  // العرض القديم باقٍ: إرسال/قائمة/تحديث حالة مباشرة
  assert.ok(index.includes('from("support_tickets").select("id, ticket_no'));
  assert.ok(SA.sectionById("support").note.includes("مطبقة حية على الإنتاج"));
  assert.equal(SA.sectionById("support").status, "working");
  assert.deepEqual(SA.sectionById("support").tabs, ["disputes", "complaints", "reviews"]);
});

test("P4 migration: staff-only RPCs, history RLS/no grants, column grants, no contact/anon", () => {
  for (const fn of ["staff_list_support_tickets", "staff_list_support_assignees",
    "staff_assign_support_ticket", "staff_set_support_priority",
    "staff_set_support_status", "staff_list_support_history"])
    assert.ok(mig.includes("function public." + fn), fn);
  assert.ok((mig.match(/is_support_staff\(\)/g) || []).length >= 7);
  assert.ok(mig.includes("mod_has_perm('manage_reports')"));
  assert.ok(mig.includes("create table if not exists public.support_ticket_history"));
  assert.ok(mig.includes("revoke all on table public.support_ticket_history from public, anon, authenticated"));
  assert.ok(mig.includes("grant insert (category, subject, details)"));
  assert.ok(mig.includes("grant update (status, admin_reply, replied_at, updated_at)"));
  assert.ok(!mig.includes("grant update (assigned_to"));
  assert.ok(mig.includes("add column if not exists assigned_to"));
  assert.ok(mig.includes("support_tickets_priority_check"));
  assert.ok(mig.includes("insert into public.merchant_notifications"));
  assert.ok(!/grant execute[^;]*to anon/i.test(mig));
  assert.ok(!mig.includes("contact_phone") && !mig.includes("phone_private"));
  assert.ok(mig.includes("NOT applied to production"));
});
