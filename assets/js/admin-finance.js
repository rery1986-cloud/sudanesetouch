/* الإيرادات والتقارير P6 — تسويات تجار بعمولة 0٪ + تقارير مجدولة داخل
   المنصة + تصدير CSV. بصدق: «إقرار/تسجيل لا تحصيل» — المبالغ من طلبات
   أكّدها التجار، والتسوية تسجيل إداري فقط، و«دُفع يدوياً» يعني دفعاً خارج
   المنصة سجّلته الإدارة بمرجع؛ المنصة لا تنفّذ أي دفع. التقارير تُحفظ
   داخل المنصة فقط: لا بريد ولا واتساب ولا خدمة مدفوعة. الإجماليات منفصلة
   بكل عملة ولا تُجمع عبر العملات أبداً. للإدارة الرئيسية فقط خادمياً. */
(function (global) {
  "use strict";

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  var SETTLEMENT_STATUS_AR = {
    draft: "مسودة", approved: "معتمدة",
    paid_manual: "سُجّل دفع يدوي خارج المنصة", cancelled: "ملغاة"
  };
  var ORDER_STATUS_AR = {
    recorded: "مسجل", pending_confirmation: "بانتظار تأكيد التاجر",
    confirmed: "مؤكد (إقرار تاجر)", completed: "مكتمل",
    cancelled: "ملغي", refunded: "مُسجل كمسترجع (ليس إثبات رد مالي)"
  };
  var CADENCE_AR = { daily: "يومي", weekly: "أسبوعي" };
  var HONESTY = "إقرار/تسجيل لا تحصيل: المبالغ من طلبات أكّدها التجار وليست أموالاً محصّلة أو محوّلة عبر المنصة. العمولة 0٪ حالياً. تواصل واتساب ليس عملية بيع.";

  function money(v) {
    var n = Number(v || 0);
    return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  // إجماليات منفصلة بكل عملة — لا جمع عبر العملات أبداً.
  function totalsByCurrency(rows) {
    var by = {};
    (rows || []).forEach(function (r) {
      var cur = String(r.currency || "");
      if (!by[cur]) by[cur] = { currency: cur, orders_count: 0, gross_amount: 0, commission_amount: 0, net_amount: 0 };
      by[cur].orders_count += 1;
      by[cur].gross_amount += Number(r.total_amount || 0);
      by[cur].commission_amount += Number(r.commission_amount || 0);
      by[cur].net_amount += Number(
        r.merchant_net_amount != null ? r.merchant_net_amount
          : Number(r.total_amount || 0) - Number(r.commission_amount || 0));
    });
    return Object.keys(by).sort().map(function (k) {
      var t = by[k];
      t.gross_amount = Math.round(t.gross_amount * 100) / 100;
      t.commission_amount = Math.round(t.commission_amount * 100) / 100;
      t.net_amount = Math.round(t.net_amount * 100) / 100;
      return t;
    });
  }

  function csvCell(v) {
    var s = String(v == null ? "" : v);
    // حماية من حقن الصيغ عند الفتح في جداول البيانات.
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }

  // CSV: صفوف الطلبات ثم إجماليات منفصلة بكل عملة (من الخادم إن توفرت).
  function buildCsv(rows, totals) {
    var lines = [[
      "رقم الطلب", "التاريخ", "المتجر", "الحالة", "حالة الدفع المسجلة",
      "طريقة الدفع المسجلة", "العملة", "الإجمالي",
      "نسبة العمولة المسجلة %", "مبلغ العمولة", "صافي التاجر المسجل"
    ].map(csvCell).join(",")];
    (rows || []).forEach(function (r) {
      lines.push([
        r.sale_number, r.sale_at, r.store_name || "",
        ORDER_STATUS_AR[r.status] || r.status || "",
        r.payment_status || "", r.payment_method || "",
        r.currency || "", Number(r.total_amount || 0).toFixed(2),
        Number(r.commission_rate_snapshot || 0),
        Number(r.commission_amount || 0).toFixed(2),
        Number(r.merchant_net_amount != null ? r.merchant_net_amount
          : Number(r.total_amount || 0) - Number(r.commission_amount || 0)).toFixed(2)
      ].map(csvCell).join(","));
    });
    lines.push("");
    lines.push(["إجماليات منفصلة بكل عملة — إقرار/تسجيل لا تحصيل"].map(csvCell).join(","));
    lines.push(["العملة", "عدد الطلبات", "الإجمالي", "العمولة", "الصافي المسجل"].map(csvCell).join(","));
    (totals && totals.length ? totals : totalsByCurrency(rows)).forEach(function (t) {
      lines.push([t.currency, t.orders_count,
        Number(t.gross_amount || 0).toFixed(2),
        Number(t.commission_amount || 0).toFixed(2),
        Number(t.net_amount || 0).toFixed(2)].map(csvCell).join(","));
    });
    return "﻿" + lines.join("\r\n");
  }

  function validateSettlementInput(input) {
    input = input || {};
    if (!String(input.merchant_id || "").trim()) return "اختاري المتجر.";
    if (!/^[A-Za-z]{3,8}$/.test(String(input.currency || "").trim()))
      return "العملة 3–8 أحرف (مثال SDG أو SAR).";
    if (!input.period_start || !input.period_end) return "حددي بداية الفترة ونهايتها.";
    if (new Date(input.period_end).getTime() <= new Date(input.period_start).getTime())
      return "نهاية الفترة يجب أن تكون بعد بدايتها.";
    return "";
  }

  function validateReportInput(input) {
    input = input || {};
    var name = String(input.name || "").trim();
    if (name.length < 3 || name.length > 120) return "اسم التقرير بين 3 و120 حرفاً.";
    if (input.cadence !== "daily" && input.cadence !== "weekly")
      return "التكرار يومي أو أسبوعي فقط.";
    if (input.currency && !/^[A-Za-z]{3,8}$/.test(String(input.currency).trim()))
      return "العملة 3–8 أحرف (مثال SDG أو SAR).";
    return "";
  }

  function friendlyError(err) {
    var m = String((err && err.message) || err || "خطأ غير معروف");
    if (m.indexOf("not allowed") !== -1) return "غير مصرح: التسويات والتقارير للإدارة الرئيسية فقط.";
    if (m.indexOf("overlapping settlement") !== -1)
      return "توجد تسوية غير ملغاة متداخلة مع هذه الفترة لنفس المتجر والعملة — ألغيها أولاً أو غيّري الفترة.";
    if (m.indexOf("no unsettled confirmed orders") !== -1)
      return "لا طلبات مؤكدة/مكتملة غير مُسوّاة في هذه الفترة لهذا المتجر والعملة.";
    if (m.indexOf("only a draft") !== -1) return "الاعتماد للمسودات فقط.";
    if (m.indexOf("only an approved") !== -1) return "تسجيل الدفع اليدوي للتسويات المعتمدة فقط.";
    if (m.indexOf("manual payment reference is required") !== -1)
      return "مرجع الدفع اليدوي إلزامي (رقم تحويل/إيصال خارج المنصة) — المنصة لا تنفّذ دفعاً.";
    if (m.indexOf("only a draft or approved") !== -1)
      return "الإلغاء للمسودة أو المعتمدة فقط؛ ما سُجّل دفعه يدوياً لا يُلغى.";
    if (m.indexOf("store not found") !== -1) return "المتجر المحدد غير موجود.";
    if (m.indexOf("period end must be after") !== -1) return "نهاية الفترة يجب أن تكون بعد بدايتها.";
    if (isMissingRpc(err)) return "هذه الميزة غير مفعّلة على الخادم بعد (بانتظار تطبيق التحديث بموافقة رؤي).";
    return m;
  }

  function isMissingRpc(err) {
    var m = String((err && err.message) || err || "");
    return m.indexOf("Could not find the function") !== -1 ||
      (m.indexOf("function") !== -1 && m.indexOf("does not exist") !== -1) ||
      m.indexOf("PGRST202") !== -1;
  }

  var inputCls = ' class="mt-1 w-full px-2 py-2 rounded-xl border bg-white"';
  function field(label, inner) {
    return '<label class="block font-bold">' + esc(label) + inner + "</label>";
  }
  function honestyBox() {
    return '<p class="p-3 rounded-2xl bg-[#FFF8E7] border border-[#C89D54]/40 font-bold">🧾 ' +
      esc(HONESTY) + "</p>";
  }
  function tableHtml(headers, rowsHtml) {
    return '<div class="overflow-x-auto"><table class="w-full text-[11px] text-right"><thead><tr class="bg-[#EFE0C3]">' +
      headers.map(function (h) { return '<th class="p-2 whitespace-nowrap">' + esc(h) + "</th>"; }).join("") +
      "</tr></thead><tbody>" + rowsHtml + "</tbody></table></div>";
  }

  async function renderSettlements(body, client, toast, isAdmin) {
    body.innerHTML = '<p class="text-xs text-[#735447]">جاري تحميل أرصدة التجار والتسويات...</p>';
    if (!isAdmin) {
      body.innerHTML = '<div class="space-y-3 text-xs">' + honestyBox() +
        '<p class="p-3 rounded-2xl bg-white border border-[#E8DACA] font-bold">التسويات للإدارة الرئيسية فقط.</p></div>';
      return { ok: false };
    }

    async function load() {
      var bal = await client.rpc("admin_merchant_balances", { p_from: null, p_to: null });
      if (bal.error) {
        body.innerHTML = '<p class="text-rose-700 text-xs">تعذر التحميل: ' + esc(friendlyError(bal.error)) + "</p>";
        return;
      }
      var list = await client.rpc("admin_list_settlements", { p_status: null });
      if (list.error) {
        body.innerHTML = '<p class="text-rose-700 text-xs">تعذر تحميل التسويات: ' + esc(friendlyError(list.error)) + "</p>";
        return;
      }
      var balances = (bal.data && bal.data.rows) || [];
      var settlements = Array.isArray(list.data) ? list.data : [];
      var storeOptions = balances.map(function (b) {
        return '<option value="' + esc(b.merchant_id) + '" data-currency="' + esc(b.currency) + '">' +
          esc(b.store_name) + " — " + esc(b.currency) + "</option>";
      }).join("");

      body.innerHTML = '<div class="space-y-4 text-xs">' + honestyBox() +
        "<section><h3 class=\"text-sm font-extrabold text-[#4A332A] mb-2\">أرصدة التجار من الطلبات المؤكدة/المكتملة (منفصلة بالعملة)</h3>" +
        (balances.length ? tableHtml(
          ["المتجر", "العملة", "طلبات مؤكدة", "الإجمالي المسجل", "عمولة 0٪", "مسودات", "معتمدة", "سُجّل دفعها يدوياً", "المتبقي غير المُسوّى"],
          balances.map(function (b) {
            return '<tr class="border-t border-[#E8DACA]"><td class="p-2 font-bold">' + esc(b.store_name) + "</td>" +
              '<td class="p-2">' + esc(b.currency) + "</td>" +
              '<td class="p-2">' + esc(String(b.orders_count)) + "</td>" +
              '<td class="p-2 whitespace-nowrap">' + money(b.gross_amount) + "</td>" +
              '<td class="p-2">' + money(b.commission_amount) + "</td>" +
              '<td class="p-2">' + money(b.draft_amount) + "</td>" +
              '<td class="p-2">' + money(b.approved_amount) + "</td>" +
              '<td class="p-2">' + money(b.paid_manual_amount) + "</td>" +
              '<td class="p-2 font-extrabold whitespace-nowrap">' + money(b.outstanding_amount) + "</td></tr>";
          }).join(""))
          : '<p class="text-[#735447]">لا طلبات مؤكدة/مكتملة بعد — لا أرصدة لتسويتها بصدق.</p>') +
        "</section>" +
        '<form data-settle-form class="p-4 rounded-2xl bg-white border border-[#E8DACA] space-y-3">' +
        '<h3 class="text-sm font-extrabold text-[#4A332A]">تسوية جديدة (مسودة تسجيل فقط)</h3>' +
        '<div class="grid sm:grid-cols-2 lg:grid-cols-4 gap-2">' +
        field("المتجر والعملة", '<select name="store_currency" required' + inputCls + ">" + storeOptions + "</select>") +
        field("من تاريخ", '<input name="period_start" type="date" required' + inputCls + " />") +
        field("إلى تاريخ (غير شامل)", '<input name="period_end" type="date" required' + inputCls + " />") +
        field("ملاحظة (اختياري)", '<input name="note" maxlength="300"' + inputCls + " />") +
        "</div>" +
        '<p class="text-[11px] text-[#735447]">تُحسب من الطلبات المؤكدة/المكتملة غير المُسوّاة في الفترة، بعمولة مسجلة 0٪. ' +
        "إنشاء المسودة لا يحصّل ولا يحوّل أي مال.</p>" +
        '<button type="submit" class="px-4 py-2 rounded-xl bg-[#4A332A] text-white font-bold">إنشاء مسودة تسوية</button></form>' +
        "<section><h3 class=\"text-sm font-extrabold text-[#4A332A] mb-2\">سجل التسويات</h3>" +
        (settlements.length ? tableHtml(
          ["المتجر", "الفترة", "طلبات", "الإجمالي", "العمولة", "الصافي المسجل", "الحالة", "مرجع الدفع اليدوي", "إجراء"],
          settlements.map(function (s) {
            var actions = "";
            if (s.status === "draft")
              actions = '<button type="button" data-approve class="px-2 py-1 rounded bg-emerald-100 font-bold">اعتماد</button> ' +
                '<button type="button" data-cancel class="px-2 py-1 rounded bg-rose-100 text-rose-800 font-bold">إلغاء</button>';
            else if (s.status === "approved")
              actions = '<button type="button" data-paid class="px-2 py-1 rounded bg-[#EFE0C3] font-bold">تسجيل دفع يدوي خارج المنصة</button> ' +
                '<button type="button" data-cancel class="px-2 py-1 rounded bg-rose-100 text-rose-800 font-bold">إلغاء</button>';
            return '<tr class="border-t border-[#E8DACA]" data-settlement="' + esc(s.id) + '">' +
              '<td class="p-2 font-bold">' + esc(s.store_name) + "</td>" +
              '<td class="p-2 whitespace-nowrap">' + esc(new Date(s.period_start).toLocaleDateString("ar")) +
              " ← " + esc(new Date(s.period_end).toLocaleDateString("ar")) + "</td>" +
              '<td class="p-2">' + esc(String(s.orders_count)) + "</td>" +
              '<td class="p-2 whitespace-nowrap">' + money(s.gross_amount) + " " + esc(s.currency) + "</td>" +
              '<td class="p-2">' + money(s.commission_amount) + " (" + esc(String(s.commission_rate_snapshot)) + "٪)</td>" +
              '<td class="p-2 font-extrabold whitespace-nowrap">' + money(s.net_amount) + " " + esc(s.currency) + "</td>" +
              '<td class="p-2 font-bold">' + esc(SETTLEMENT_STATUS_AR[s.status] || s.status) + "</td>" +
              '<td class="p-2" dir="ltr">' + esc(s.paid_manual_reference || "-") + "</td>" +
              '<td class="p-2 whitespace-nowrap">' + (actions || "-") +
              ' <button type="button" data-audit class="px-2 py-1 rounded bg-gray-100 font-bold">سجل التدقيق</button></td></tr>';
          }).join(""))
          : '<p class="text-[#735447]">لا تسويات مسجلة بعد.</p>') +
        '<div data-audit-box></div></section></div>';

      var form = body.querySelector("[data-settle-form]");
      if (form) form.onsubmit = async function (ev) {
        ev.preventDefault();
        var fd = new FormData(form);
        var sel = form.querySelector('[name="store_currency"]');
        var opt = sel && sel.options[sel.selectedIndex];
        var input = {
          merchant_id: sel ? sel.value : "",
          currency: opt ? opt.dataset.currency : "",
          period_start: fd.get("period_start") ? new Date(fd.get("period_start") + "T00:00:00Z").toISOString() : "",
          period_end: fd.get("period_end") ? new Date(fd.get("period_end") + "T00:00:00Z").toISOString() : ""
        };
        var bad = validateSettlementInput(input);
        if (bad) return toast(bad, "error");
        var r = await client.rpc("admin_create_settlement", {
          p_merchant_id: input.merchant_id, p_currency: input.currency,
          p_period_start: input.period_start, p_period_end: input.period_end,
          p_note: String(fd.get("note") || "") || null
        });
        if (r.error) return toast("تعذر الإنشاء: " + friendlyError(r.error), "error");
        toast("أُنشئت مسودة تسوية مسجّلة فقط — لا تحصيل ولا تحويل مال.");
        void load();
      };

      body.querySelectorAll("[data-settlement]").forEach(function (tr) {
        var id = tr.dataset.settlement;
        async function act(status, reference) {
          var r = await client.rpc("admin_set_settlement_status", {
            p_id: id, p_status: status, p_note: null,
            p_paid_manual_reference: reference || null
          });
          if (r.error) return toast("تعذر التنفيذ: " + friendlyError(r.error), "error");
          toast((r.data && r.data.honesty) || "سُجّل الإجراء.");
          void load();
        }
        var approve = tr.querySelector("[data-approve]");
        if (approve) approve.onclick = function () {
          if (global.confirm("اعتماد مسودة التسوية؟ الاعتماد تسجيل إداري فقط ولا ينفّذ دفعاً.")) void act("approved");
        };
        var paid = tr.querySelector("[data-paid]");
        if (paid) paid.onclick = function () {
          var ref = global.prompt("مرجع الدفع اليدوي خارج المنصة (رقم تحويل/إيصال) — إلزامي. المنصة لن تنفّذ أي دفع، فقط تسجّل أنك دفعتِ خارجها:");
          if (ref == null) return;
          if (!String(ref).trim()) return toast("مرجع الدفع اليدوي إلزامي.", "error");
          void act("paid_manual", String(ref).trim());
        };
        var cancel = tr.querySelector("[data-cancel]");
        if (cancel) cancel.onclick = function () {
          if (global.confirm("إلغاء التسوية؟ تُحرَّر طلباتها لتسوية لاحقة ويبقى الإلغاء في سجل التدقيق.")) void act("cancelled");
        };
        var audit = tr.querySelector("[data-audit]");
        if (audit) audit.onclick = async function () {
          var box = body.querySelector("[data-audit-box]");
          var r = await client.rpc("admin_settlement_audit", { p_id: id });
          if (r.error) return toast("تعذر تحميل سجل التدقيق: " + friendlyError(r.error), "error");
          var rows = Array.isArray(r.data) ? r.data : [];
          box.innerHTML = '<div class="p-3 rounded-2xl bg-white border border-[#E8DACA] space-y-1">' +
            '<strong>سجل تدقيق التسوية</strong>' +
            (rows.length ? rows.map(function (a) {
              return '<p>' + esc(new Date(a.created_at).toLocaleString("ar")) + " — " +
                esc(SETTLEMENT_STATUS_AR[a.to_status] || a.action) +
                (a.from_status ? " (من: " + esc(SETTLEMENT_STATUS_AR[a.from_status] || a.from_status) + ")" : "") +
                " · بواسطة " + esc(a.actor_name || "الإدارة") +
                (a.note ? " · " + esc(a.note) : "") + "</p>";
            }).join("") : "<p>لا سجل بعد.</p>") + "</div>";
        };
      });
    }
    await load();
    return { ok: true };
  }

  async function renderReports(body, client, toast, isAdmin) {
    body.innerHTML = '<p class="text-xs text-[#735447]">جاري تحميل التقارير...</p>';
    if (!isAdmin) {
      body.innerHTML = '<div class="space-y-3 text-xs">' + honestyBox() +
        '<p class="p-3 rounded-2xl bg-white border border-[#E8DACA] font-bold">التقارير والتصدير للإدارة الرئيسية فقط.</p></div>';
      return { ok: false };
    }
    var editing = null;
    var lastExport = null;

    async function load() {
      var defs = await client.rpc("admin_list_report_definitions");
      if (defs.error) {
        body.innerHTML = '<p class="text-rose-700 text-xs">تعذر التحميل: ' + esc(friendlyError(defs.error)) + "</p>";
        return;
      }
      var runs = await client.rpc("admin_list_report_runs", { p_definition_id: null, p_limit: 50 });
      var bal = await client.rpc("admin_merchant_balances", { p_from: null, p_to: null });
      var definitions = Array.isArray(defs.data) ? defs.data : [];
      var runRows = Array.isArray(runs.data) ? runs.data : [];
      var balances = (bal.data && bal.data.rows) || [];
      var storeIds = {};
      balances.forEach(function (b) { storeIds[b.merchant_id] = b.store_name; });
      var storeOptions = '<option value="">كل المتاجر</option>' + Object.keys(storeIds).map(function (id) {
        return '<option value="' + esc(id) + '">' + esc(storeIds[id]) + "</option>";
      }).join("");
      var statusOptions = '<option value="">كل الحالات</option>' + Object.keys(ORDER_STATUS_AR).map(function (s) {
        return '<option value="' + s + '"' + (s === "confirmed" ? " selected" : "") + ">" +
          esc(ORDER_STATUS_AR[s]) + "</option>";
      }).join("");

      function totalsHtml(summary) {
        var totals = (summary && summary.totals_by_currency) || [];
        if (!totals.length) return '<p class="text-[#735447]">لا طلبات في الفترة بالفلاتر المختارة.</p>';
        return tableHtml(["العملة", "طلبات", "الإجمالي المسجل", "العمولة", "الصافي المسجل"],
          totals.map(function (t) {
            return '<tr class="border-t border-[#E8DACA]"><td class="p-2 font-bold">' + esc(t.currency) + "</td>" +
              '<td class="p-2">' + esc(String(t.orders_count)) + "</td>" +
              '<td class="p-2 whitespace-nowrap">' + money(t.gross_amount) + "</td>" +
              '<td class="p-2">' + money(t.commission_amount) + "</td>" +
              '<td class="p-2 font-extrabold whitespace-nowrap">' + money(t.net_amount) + "</td></tr>";
          }).join(""));
      }

      body.innerHTML = '<div class="space-y-4 text-xs">' + honestyBox() +
        '<section class="p-4 rounded-2xl bg-white border border-[#E8DACA] space-y-3">' +
        '<h3 class="text-sm font-extrabold text-[#4A332A]">تصدير CSV بفلاتر (إجماليات منفصلة بالعملة)</h3>' +
        '<form data-export-form class="grid sm:grid-cols-2 lg:grid-cols-5 gap-2">' +
        field("من تاريخ", '<input name="from" type="date"' + inputCls + " />") +
        field("إلى تاريخ (غير شامل)", '<input name="to" type="date"' + inputCls + " />") +
        field("المتجر", '<select name="store_id"' + inputCls + ">" + storeOptions + "</select>") +
        field("العملة (فارغ=الكل)", '<input name="currency" maxlength="8" placeholder="SDG"' + inputCls + " />") +
        field("الحالة", '<select name="status"' + inputCls + ">" + statusOptions + "</select>") +
        '<div class="flex items-end gap-2"><button type="submit" class="px-4 py-2 rounded-xl bg-[#4A332A] text-white font-bold">معاينة الإجماليات</button>' +
        '<button type="button" data-download class="px-4 py-2 rounded-xl bg-[#EFE0C3] font-bold">تنزيل CSV</button></div></form>' +
        '<div data-export-out><p class="text-[#735447]">الافتراضي: آخر 30 يوماً، حالة «مؤكد» (إقرار تاجر).</p></div></section>' +

        '<form data-def-form class="p-4 rounded-2xl bg-white border border-[#E8DACA] space-y-3">' +
        '<h3 class="text-sm font-extrabold text-[#4A332A]">' +
        (editing ? "تعديل تقرير مجدول: " + esc(editing.name) : "تقرير مجدول جديد (داخل المنصة فقط)") + "</h3>" +
        '<div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">' +
        field("اسم التقرير", '<input name="name" maxlength="120" required' + inputCls +
          ' value="' + esc(editing ? editing.name : "") + '" placeholder="ملخص مبيعات يومي" />') +
        field("التكرار", '<select name="cadence"' + inputCls + ">" +
          '<option value="daily"' + (editing && editing.cadence === "daily" ? " selected" : "") + ">يومي</option>" +
          '<option value="weekly"' + (editing && editing.cadence === "weekly" ? " selected" : "") + ">أسبوعي</option></select>") +
        field("المتجر", '<select name="store_id"' + inputCls + ">" + storeOptions + "</select>") +
        field("العملة (فارغ=الكل منفصلة)", '<input name="currency" maxlength="8" placeholder="SDG"' + inputCls +
          ' value="' + esc(editing && editing.filters ? editing.filters.currency || "" : "") + '" />') +
        field("الحالة", '<select name="status"' + inputCls + ">" + statusOptions + "</select>") +
        '<label class="flex items-end gap-2 font-bold pb-2"><input name="is_active" type="checkbox"' +
        (!editing || editing.is_active ? " checked" : "") + " /> فعّال</label>" +
        "</div>" +
        '<p class="text-[11px] text-[#735447]">يُولّد التقرير ويُحفظ داخل المنصة فقط عند حلول موعده عبر مهمة مجدولة خادمية ' +
        "(cron-ready؛ تفعيل الجدولة على الإنتاج خطوة منفصلة بموافقة رؤي) — لا بريد ولا واتساب ولا خدمة مدفوعة. " +
        "يمكن توليده يدوياً الآن من الزر بجانبه.</p>" +
        '<div class="flex gap-2"><button type="submit" class="px-4 py-2 rounded-xl bg-[#4A332A] text-white font-bold">' +
        (editing ? "حفظ التعديل" : "إنشاء التقرير المجدول") + "</button>" +
        (editing ? '<button type="button" data-cancel-edit class="px-4 py-2 rounded-xl bg-gray-100 font-bold">إلغاء التعديل</button>' : "") +
        '<button type="button" data-run-due class="px-4 py-2 rounded-xl bg-[#EFE0C3] font-bold">توليد المستحقة الآن</button></div></form>' +

        "<section><h3 class=\"text-sm font-extrabold text-[#4A332A] mb-2\">التقارير المجدولة</h3>" +
        (definitions.length ? tableHtml(
          ["الاسم", "التكرار", "الفلاتر", "الحالة", "آخر توليد", "الموعود التالي", "مرات التوليد", "إجراء"],
          definitions.map(function (d) {
            var f = d.filters || {};
            return '<tr class="border-t border-[#E8DACA]" data-def="' + esc(d.id) + '">' +
              '<td class="p-2 font-bold">' + esc(d.name) + "</td>" +
              '<td class="p-2">' + esc(CADENCE_AR[d.cadence] || d.cadence) + "</td>" +
              '<td class="p-2">' + esc(d.store_name || "كل المتاجر") + " · " +
              esc(f.currency || "كل العملات منفصلة") + " · " +
              esc(ORDER_STATUS_AR[f.status] || f.status || "كل الحالات") + "</td>" +
              '<td class="p-2 font-bold">' + (d.is_active ? "فعّال" : "معطّل") + "</td>" +
              '<td class="p-2 whitespace-nowrap">' + esc(d.last_run_at ? new Date(d.last_run_at).toLocaleString("ar") : "-") + "</td>" +
              '<td class="p-2 whitespace-nowrap">' + esc(d.next_run_at ? new Date(d.next_run_at).toLocaleString("ar") : "-") + "</td>" +
              '<td class="p-2">' + esc(String(d.runs_count)) + "</td>" +
              '<td class="p-2 whitespace-nowrap">' +
              '<button type="button" data-generate class="px-2 py-1 rounded bg-emerald-100 font-bold">توليد الآن</button> ' +
              '<button type="button" data-edit class="px-2 py-1 rounded bg-[#EFE0C3] font-bold">تعديل</button> ' +
              '<button type="button" data-delete class="px-2 py-1 rounded bg-rose-100 text-rose-800 font-bold">حذف التعريف</button></td></tr>';
          }).join(""))
          : '<p class="text-[#735447]">لا تقارير مجدولة بعد.</p>') + "</section>" +

        "<section><h3 class=\"text-sm font-extrabold text-[#4A332A] mb-2\">التقارير المولّدة (محفوظة داخل المنصة)</h3>" +
        (runRows.length ? runRows.map(function (r) {
          return '<article class="p-3 mb-2 rounded-2xl bg-white border border-[#E8DACA] space-y-2">' +
            '<div class="flex flex-wrap justify-between gap-2"><strong>' +
            esc(r.definition_name || "تقرير يدوي") + "</strong>" +
            '<span class="font-bold ' + (r.status === "generated" ? "text-emerald-700" : "text-rose-700") + '">' +
            (r.status === "generated" ? "وُلّد وحُفظ داخل المنصة" : "فشل التوليد") +
            (r.trigger_source === "cron" ? " · مجدول" : " · يدوي") + "</span></div>" +
            '<p class="text-[#735447]">الفترة: ' + esc(new Date(r.period_start).toLocaleString("ar")) +
            " ← " + esc(new Date(r.period_end).toLocaleString("ar")) +
            " · وُلّد " + esc(new Date(r.generated_at).toLocaleString("ar")) + "</p>" +
            (r.status === "generated" ? totalsHtml(r.summary)
              : '<p class="text-rose-700">' + esc(r.error_message || "خطأ غير معروف") + "</p>") +
            "</article>";
        }).join("") : '<p class="text-[#735447]">لا تقارير مولّدة بعد.</p>') +
        "</section></div>";

      var exportForm = body.querySelector("[data-export-form]");
      async function fetchExport() {
        var fd = new FormData(exportForm);
        var args = {
          p_from: fd.get("from") ? new Date(fd.get("from") + "T00:00:00Z").toISOString() : null,
          p_to: fd.get("to") ? new Date(fd.get("to") + "T00:00:00Z").toISOString() : null,
          p_store_id: String(fd.get("store_id") || "") || null,
          p_currency: String(fd.get("currency") || "").trim() || null,
          p_status: String(fd.get("status") || "") || null,
          p_limit: 5000
        };
        var r = await client.rpc("admin_sales_export", args);
        if (r.error) { toast("تعذر التصدير: " + friendlyError(r.error), "error"); return null; }
        lastExport = r.data;
        return r.data;
      }
      if (exportForm) {
        exportForm.onsubmit = async function (ev) {
          ev.preventDefault();
          var data = await fetchExport();
          if (!data) return;
          var out = body.querySelector("[data-export-out]");
          out.innerHTML = '<p class="font-bold mb-2">' + esc(String(data.row_count)) + " طلباً بالفلاتر" +
            (data.truncated ? " — المعروض/المصدَّر أول " + esc(String(data.returned_count)) + " فقط، ضيّقي الفترة." : "") +
            "</p>" + totalsHtml(data.summary);
        };
        var dl = exportForm.querySelector("[data-download]");
        if (dl) dl.onclick = async function () {
          var data = await fetchExport();
          if (!data) return;
          var totals = (data.summary && data.summary.totals_by_currency) || [];
          var csv = buildCsv(data.rows || [], totals);
          var url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
          var a = document.createElement("a");
          a.href = url; a.download = "sudanese-touch-sales-export.csv";
          a.click();
          setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
          toast(data.truncated
            ? "نُزّل CSV بأول " + String(data.returned_count) + " طلباً من " + String(data.row_count) + " — ضيّقي الفترة للباقي."
            : "نُزّل CSV بإجماليات منفصلة بكل عملة.");
        };
      }

      var defForm = body.querySelector("[data-def-form]");
      if (defForm) {
        var cancel = defForm.querySelector("[data-cancel-edit]");
        if (cancel) cancel.onclick = function () { editing = null; void load(); };
        var runDue = defForm.querySelector("[data-run-due]");
        if (runDue) runDue.onclick = async function () {
          var r = await client.rpc("admin_run_due_reports");
          if (r.error) return toast("تعذر التوليد: " + friendlyError(r.error), "error");
          toast("وُلّدت " + String((r.data && r.data.generated) || 0) +
            " تقارير مستحقة وحُفظت داخل المنصة (فشل " + String((r.data && r.data.failed) || 0) + ").");
          void load();
        };
        defForm.onsubmit = async function (ev) {
          ev.preventDefault();
          var fd = new FormData(defForm);
          var input = {
            name: String(fd.get("name") || ""), cadence: String(fd.get("cadence") || ""),
            currency: String(fd.get("currency") || "")
          };
          var bad = validateReportInput(input);
          if (bad) return toast(bad, "error");
          var r = await client.rpc("admin_upsert_report_definition", {
            p_id: editing ? editing.id : null, p_name: input.name,
            p_cadence: input.cadence,
            p_store_id: String(fd.get("store_id") || "") || null,
            p_currency: input.currency.trim() || null,
            p_status: String(fd.get("status") || "") || null,
            p_is_active: !!fd.get("is_active")
          });
          if (r.error) return toast("تعذر الحفظ: " + friendlyError(r.error), "error");
          toast(editing ? "حُفظ تعديل التقرير المجدول" : "أُنشئ التقرير المجدول — يُحفظ داخل المنصة فقط.");
          editing = null; void load();
        };
      }

      body.querySelectorAll("[data-def]").forEach(function (tr) {
        var row = definitions.filter(function (d) { return d.id === tr.dataset.def; })[0];
        var gen = tr.querySelector("[data-generate]");
        if (gen) gen.onclick = async function () {
          var r = await client.rpc("admin_generate_report", {
            p_definition_id: row.id, p_from: null, p_to: null
          });
          if (r.error) return toast("تعذر التوليد: " + friendlyError(r.error), "error");
          toast("وُلّد التقرير وحُفظ داخل المنصة — لم يُرسل بريد أو واتساب.");
          void load();
        };
        var edit = tr.querySelector("[data-edit]");
        if (edit) edit.onclick = function () { editing = row; void load(); };
        var del = tr.querySelector("[data-delete]");
        if (del) del.onclick = async function () {
          if (!global.confirm("حذف تعريف التقرير «" + row.name + "»؟ التقارير المولّدة سابقاً تبقى محفوظة.")) return;
          var r = await client.rpc("admin_delete_report_definition", { p_id: row.id });
          if (r.error) return toast("تعذر الحذف: " + friendlyError(r.error), "error");
          toast("حُذف التعريف؛ التقارير السابقة محفوظة.");
          void load();
        };
      });
    }
    await load();
    return { ok: true };
  }

  var api = {
    esc: esc, money: money, HONESTY: HONESTY,
    SETTLEMENT_STATUS_AR: SETTLEMENT_STATUS_AR,
    ORDER_STATUS_AR: ORDER_STATUS_AR, CADENCE_AR: CADENCE_AR,
    totalsByCurrency: totalsByCurrency, buildCsv: buildCsv, csvCell: csvCell,
    validateSettlementInput: validateSettlementInput,
    validateReportInput: validateReportInput,
    friendlyError: friendlyError, isMissingRpc: isMissingRpc,
    renderSettlements: renderSettlements, renderReports: renderReports
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.LamsaAdminFinance = api;
})(typeof window !== "undefined" ? window : globalThis);
