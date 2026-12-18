/* Sales Management foundation. Requires the existing global supabaseClient, esc, and showToast. */
(function () {
  "use strict";

  var STATUS = {
    recorded: "مسجلة",
    pending_confirmation: "بانتظار التأكيد",
    confirmed: "مؤكدة",
    completed: "مكتملة",
    cancelled: "ملغاة",
    refunded: "مستردة"
  };
  var TYPE = { product: "منتج", service: "خدمة" };
  var loaded = null;

  function n(value) {
    return new Intl.NumberFormat("ar-SA", { maximumFractionDigits: 2 }).format(Number(value || 0));
  }
  function date(value) {
    if (!value) return "—";
    try { return new Date(value).toLocaleString("ar-SA-u-nu-latn", { dateStyle: "medium", timeStyle: "short" }); } catch (e) { return String(value); }
  }
  function safe(value) {
    return typeof window.esc === "function" ? window.esc(String(value == null ? "" : value)) : String(value == null ? "" : value).replace(/[&<>"']/g, function (x) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[x]; });
  }
  function showError(body, message) {
    body.innerHTML = '<div class="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-sm">' + safe(message) + '</div>';
  }
  function csv(rows) {
    var headers = ["id", "sale_type", "source", "status", "quantity", "unit_price", "total_amount", "currency", "sale_at"];
    var lines = [headers.join(",")].concat(rows.map(function (row) { return headers.map(function (key) { return '"' + String(row[key] == null ? "" : row[key]).replace(/"/g, '""') + '"'; }).join(","); }));
    var blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    var url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = "sales-report.csv"; a.click();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  function card(label, value, tone) {
    return '<div class="p-4 rounded-2xl bg-' + (tone || "[#FBF7F2]") + ' border border-[#E8DACA]"><div class="text-2xl font-extrabold text-[#4A332A]">' + n(value) + '</div><div class="mt-1 text-xs text-[#735447]">' + safe(label) + '</div></div>';
  }
  function rowsTable(rows) {
    if (!rows.length) return '<p class="text-sm text-[#735447]">لا توجد عمليات بيع مسجلة ضمن الفترة.</p>';
    return '<div class="overflow-x-auto"><table class="w-full text-xs text-right"><thead><tr class="bg-[#EFE0C3]"><th class="p-2">النوع</th><th class="p-2">الحالة</th><th class="p-2">الكمية</th><th class="p-2">سعر الوحدة</th><th class="p-2">الإجمالي</th><th class="p-2">العملة</th><th class="p-2">التاريخ</th></tr></thead><tbody>' + rows.map(function (r) {
      return '<tr class="border-b border-[#E8DACA]"><td class="p-2">' + safe(TYPE[r.sale_type] || r.sale_type) + '</td><td class="p-2">' + safe(STATUS[r.status] || r.status) + '</td><td class="p-2">' + n(r.quantity) + '</td><td class="p-2">' + n(r.unit_price) + '</td><td class="p-2 font-bold">' + n(r.total_amount) + '</td><td class="p-2">' + safe(r.currency || "") + '</td><td class="p-2 whitespace-nowrap">' + safe(date(r.sale_at)) + '</td></tr>';
    }).join("") + '</tbody></table></div>';
  }
  async function load(client, from, to, offset) {
    if (!client) throw new Error("اتصال Supabase غير متاح");
    var result = await client.rpc("admin_sales_dashboard_v2", { p_from: from || null, p_to: to || null, p_limit: 1000, p_offset: offset || 0 });
    if (result.error) throw result.error;
    loaded = result.data || { summary: {}, latest: [] };
    return loaded;
  }
  function dateRange(body) {
    return '<div class="flex flex-wrap items-end gap-2 mb-4"><label class="text-xs font-bold text-[#4A332A]">من<input id="salesFrom" type="date" class="block mt-1 px-3 py-2 rounded-xl bg-white border" /></label><label class="text-xs font-bold text-[#4A332A]">إلى<input id="salesTo" type="date" class="block mt-1 px-3 py-2 rounded-xl bg-white border" /></label><button id="salesRefresh" type="button" class="px-4 py-2 rounded-xl bg-[#4A332A] text-white text-xs font-bold">تحديث</button><button id="salesExport" type="button" class="px-4 py-2 rounded-xl bg-[#EFE0C3] text-[#4A332A] text-xs font-bold">تصدير CSV</button></div>';
  }
  async function renderAdminSales(body, client) {
    body.innerHTML = '<div class="space-y-4"><h2 class="text-lg font-extrabold text-[#4A332A]">💰 المبيعات – سجل العمليات</h2><p class="text-xs text-[#735447]">يعرض هذا القسم عمليات البيع المسجلة يدوياً، ولا يعتبر مشاهدة المنتج أو ضغط واتساب أو حالة «تم البيع» عملية مالية.</p>' + dateRange(body) + '<div id="salesSummary" class="grid grid-cols-2 md:grid-cols-4 gap-2">جاري التحميل...</div><div class="p-4 rounded-2xl bg-white border border-[#E8DACA]"><h3 class="font-bold text-[#4A332A] mb-3">آخر العمليات</h3><div id="salesRows">جاري التحميل...</div></div></div>';
    var from = function () { var v = document.getElementById("salesFrom").value; return v ? new Date(v + "T00:00:00").toISOString() : null; };
    var to = function () { var v = document.getElementById("salesTo").value; return v ? new Date(v + "T00:00:00").getTime() + 86400000 : null; };
    async function refresh() {
      var summary = document.getElementById("salesSummary"), rows = document.getElementById("salesRows");
      summary.textContent = "جاري التحميل..."; rows.textContent = "جاري التحميل...";
      try {
        var data = await load(client, from(), to() ? new Date(to()).toISOString() : null, 0), groups = Array.isArray(data.by_currency) ? data.by_currency : [], latest = Array.isArray(data.rows) ? data.rows : [];
        summary.innerHTML = groups.length ? groups.map(function (g) { return card("عمليات مؤكدة — " + (g.currency || ""), g.operations) + card("قيمة المبيعات — " + (g.currency || ""), g.gross_sales); }).join("") + card("إجمالي السجلات", data.total_count) : card("إجمالي السجلات", data.total_count);
        rows.innerHTML = rowsTable(latest);
      } catch (e) { showError(rows, "تعذر تحميل سجل المبيعات: " + (e.message || e)); summary.textContent = "تعذر التحميل"; }
    }
    document.getElementById("salesRefresh").onclick = refresh;
    document.getElementById("salesExport").onclick = function () { if (loaded && Array.isArray(loaded.latest)) csv(loaded.latest); else void refresh(); };
    await refresh();
  }
  window.LamsaSalesManagement = { renderAdminSales: renderAdminSales };
})();
