"use strict";
// اختبارات إيرادات/تقارير P6 — منطق نقي ووصلات ثابتة، بلا قاعدة وبلا بيانات حقيقية.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const FIN = require(path.join(root, "assets/js/admin-finance.js"));
const SA = require(path.join(root, "assets/js/super-admin.js"));
const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
const mig = fs.readFileSync(
  path.join(root, "supabase/migrations/20261228000007_revenue_reports_p6.sql"), "utf8");

test("totals separated by currency, never summed across", () => {
  const rows = [
    { currency: "SDG", total_amount: 1000, commission_amount: 0, merchant_net_amount: 1000 },
    { currency: "SDG", total_amount: 500.25, commission_amount: 0, merchant_net_amount: 500.25 },
    { currency: "SAR", total_amount: 200, commission_amount: 0, merchant_net_amount: 200 },
  ];
  const t = FIN.totalsByCurrency(rows);
  assert.equal(t.length, 2);
  assert.deepEqual(t[0], { currency: "SAR", orders_count: 1, gross_amount: 200, commission_amount: 0, net_amount: 200 });
  assert.deepEqual(t[1], { currency: "SDG", orders_count: 2, gross_amount: 1500.25, commission_amount: 0, net_amount: 1500.25 });
  assert.ok(!t.some((x) => x.gross_amount === 1700.25));
});

test("CSV: rows + per-currency totals, quoting and formula-injection guard", () => {
  const rows = [
    { sale_number: 100001, sale_at: "2026-12-28T00:00:00Z", store_name: "=cmd|' /C calc'!A0",
      status: "confirmed", payment_status: "unpaid", payment_method: "whatsapp",
      currency: "SDG", total_amount: 1000, commission_rate_snapshot: 0,
      commission_amount: 0, merchant_net_amount: 1000 },
    { sale_number: 100002, sale_at: "2026-12-28T01:00:00Z", store_name: 'متجر "أ"',
      status: "completed", currency: "SAR", total_amount: 50,
      commission_rate_snapshot: 0, commission_amount: 0, merchant_net_amount: 50 },
  ];
  const csv = FIN.buildCsv(rows, null);
  assert.ok(csv.startsWith("﻿"));
  assert.ok(csv.includes("إجماليات منفصلة بكل عملة — إقرار/تسجيل لا تحصيل"));
  assert.ok(csv.includes('"SDG","1","1000.00","0.00","1000.00"'));
  assert.ok(csv.includes('"SAR","1","50.00","0.00","50.00"'));
  assert.ok(csv.includes("\"'=cmd"), "formula injection prefixed");
  assert.ok(csv.includes('""أ""'), "quotes escaped");
  assert.ok(csv.includes("مؤكد (إقرار تاجر)"));
  // Server totals win over client recomputation when provided.
  const csv2 = FIN.buildCsv(rows, [
    { currency: "SDG", orders_count: 9, gross_amount: 9000, commission_amount: 0, net_amount: 9000 }]);
  assert.ok(csv2.includes('"SDG","9","9000.00"'));
});

test("settlement/report input validation mirrors server", () => {
  const ok = { merchant_id: "m1", currency: "SDG",
    period_start: "2026-12-01", period_end: "2026-12-28" };
  assert.equal(FIN.validateSettlementInput(ok), "");
  assert.ok(FIN.validateSettlementInput({ ...ok, merchant_id: "" }));
  assert.ok(FIN.validateSettlementInput({ ...ok, currency: "x" }));
  assert.ok(FIN.validateSettlementInput({ ...ok, period_end: "2026-12-01" }));
  assert.equal(FIN.validateReportInput({ name: "ملخص يومي", cadence: "daily" }), "");
  assert.ok(FIN.validateReportInput({ name: "x", cadence: "daily" }));
  assert.ok(FIN.validateReportInput({ name: "ملخص", cadence: "monthly" }));
  assert.ok(FIN.validateReportInput({ name: "ملخص", cadence: "weekly", currency: "!" }));
  assert.ok(mig.includes("cadence must be daily or weekly"));
  assert.ok(mig.includes("period end must be after period start"));
});

test("honest labels: attestation not collection, manual paid, refunded", () => {
  assert.ok(FIN.HONESTY.includes("إقرار/تسجيل لا تحصيل"));
  assert.ok(FIN.HONESTY.includes("العمولة 0٪"));
  assert.ok(FIN.HONESTY.includes("تواصل واتساب ليس عملية بيع"));
  assert.equal(FIN.SETTLEMENT_STATUS_AR.paid_manual, "سُجّل دفع يدوي خارج المنصة");
  assert.ok(FIN.ORDER_STATUS_AR.refunded.includes("ليس إثبات رد مالي"));
  const src = fs.readFileSync(path.join(root, "assets/js/admin-finance.js"), "utf8");
  assert.ok(src.includes("المنصة لا تنفّذ أي دفع"));
  assert.ok(src.includes("لا بريد ولا واتساب ولا خدمة مدفوعة"));
  assert.ok(FIN.friendlyError({ message: "manual payment reference is required" })
    .includes("لا تنفّذ دفعاً"));
  assert.ok(FIN.friendlyError({ message: "overlapping settlement exists" })
    .includes("متداخلة"));
});

test("index wires settlements/reports tabs admin-only; section notes honest", () => {
  assert.ok(index.includes('src="/assets/js/admin-finance.js"'));
  assert.ok(index.includes('["settlements",'));
  assert.ok(index.includes('["reports",'));
  assert.ok(index.includes("renderSettlements") && index.includes("renderReports"));
  // Not in MOD_TAB_PERM: moderators never see money/report tabs.
  assert.ok(!index.includes("settlements: ["));
  assert.ok(!/reports: \["manage/.test(index));
  assert.deepEqual(SA.sectionById("revenue").tabs, ["revenue", "settlements", "subs"]);
  assert.deepEqual(SA.sectionById("reports").tabs, ["activity", "reports", "summary"]);
  assert.ok(SA.sectionById("revenue").note.includes("إقرار/تسجيل لا تحصيل"));
  assert.ok(SA.sectionById("revenue").note.includes("مطبقة حية على الإنتاج"));
  assert.ok(SA.sectionById("reports").note.includes("لا جدولة تلقائية مفعّلة على الإنتاج بعد"));
  assert.ok(SA.sectionById("reports").note.includes("لا بريد ولا واتساب"));
  assert.equal(SA.sectionById("revenue").status, "working");
  assert.equal(SA.sectionById("reports").status, "partial");
});

test("P6 migration: 0% pinned, admin-only, RLS no grants, no payment execution", () => {
  for (const fn of ["admin_merchant_balances", "admin_create_settlement",
    "admin_list_settlements", "admin_set_settlement_status",
    "admin_settlement_audit", "admin_sales_export",
    "admin_upsert_report_definition", "admin_list_report_definitions",
    "admin_delete_report_definition", "admin_generate_report",
    "admin_run_due_reports", "admin_list_report_runs"])
    assert.ok(mig.includes("function public." + fn), fn);
  for (const t of ["merchant_settlements", "merchant_settlement_items",
    "merchant_settlement_audit", "report_definitions", "report_runs"]) {
    assert.ok(mig.includes(`create table if not exists public.${t}`), t);
    assert.ok(mig.includes(`revoke all on table public.${t} from public, anon, authenticated`), t);
  }
  assert.ok(mig.includes("check (commission_rate_snapshot = 0)"));
  assert.ok(mig.includes("status in ('draft', 'approved', 'paid_manual', 'cancelled')"));
  assert.ok(mig.includes("status in ('confirmed', 'completed')"));
  assert.ok(mig.includes("unique references public.sales_orders(id)"));
  assert.ok(mig.includes("overlapping settlement exists"));
  assert.ok(mig.includes("manual payment reference is required"));
  assert.ok(mig.includes("private.generate_due_reports()"));
  assert.ok(mig.includes("grant execute on function private.generate_due_reports() to service_role"));
  assert.ok(mig.includes("NOT applied to production"));
  assert.ok(mig.includes("إقرار/تسجيل لا تحصيل"));
  assert.ok((mig.match(/is_platform_admin\(\)/g) || []).length >= 10);
  assert.ok(!/grant execute[^;]*to anon/i.test(mig));
  // No payment execution / gateway / email / WhatsApp sending in P6.
  assert.ok(!mig.includes("payment-webhook") && !mig.includes("wa.me"));
  assert.ok(!/insert into public\.payments/.test(mig));
  assert.ok(!mig.includes("contact_phone") && !mig.includes("phone_private"));
});
