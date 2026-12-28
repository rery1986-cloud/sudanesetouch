/* خدمة العملاء P4 — إسناد لمشرفة، أولوية/SLA، متأخرات، سجل معالجة.
   كل إجراء عبر RPC خادمية بفحص صلاحية (إدارة أو مشرفة manage_reports)؛
   لا نجاح وهمي. إن لم تكن الهجرة مطبقة على الخادم بعد، تُرجع الدالة
   {missing:true} فيعرض index العرض القديم كما هو. */
(function (global) {
  "use strict";

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  var PRIORITIES = ["low", "normal", "high", "urgent"];
  var PRIORITY_AR = { low: "منخفضة", normal: "عادية", high: "عالية", urgent: "عاجلة" };
  var PRIORITY_SLA_HOURS = { urgent: 4, high: 12, normal: 48, low: 96 };
  var STATUSES = ["open", "in_review", "answered", "closed"];
  var STATUS_AR = { open: "مفتوحة", in_review: "قيد المراجعة", answered: "تم الرد", closed: "مغلقة" };
  var CATEGORY_AR = {
    account: "الحساب", order_or_booking: "طلب أو حجز", payment: "الدفع",
    technical: "مشكلة تقنية", report_user: "بلاغ عن مستخدم", other: "أخرى",
    report: "بلاغ عن حساب أو محتوى", suggestion: "اقتراح أو ملاحظة"
  };
  var ACTION_AR = {
    created: "أُنشئت التذكرة", assigned: "أُسندت", unassigned: "أُلغي الإسناد",
    priority_changed: "تغيّرت الأولوية", status_changed: "تغيّرت الحالة",
    reply: "رد الإدارة", sla_changed: "تغيّر موعد SLA", note: "ملاحظة معالجة"
  };
  // نفس انتقالات الخادم؛ الواجهة تعرض المسموح فقط والخادم هو الحكم.
  var TRANSITIONS = {
    open: ["in_review", "answered", "closed"],
    in_review: ["open", "answered", "closed"],
    answered: ["open", "in_review", "closed"],
    closed: ["open"]
  };

  function allowedTransitions(status) {
    return (TRANSITIONS[status] || []).slice();
  }

  function isOverdue(ticket, nowMs) {
    if (!ticket || (ticket.status !== "open" && ticket.status !== "in_review")) return false;
    if (typeof ticket.is_overdue === "boolean" && nowMs == null) return ticket.is_overdue;
    if (!ticket.sla_due_at) return false;
    return new Date(ticket.sla_due_at).getTime() < (nowMs == null ? Date.now() : nowMs);
  }

  function slaBadge(ticket, nowMs) {
    if (!ticket || ticket.status === "answered" || ticket.status === "closed")
      return '<span class="px-2 py-1 rounded-full bg-gray-100 text-gray-700 font-bold">SLA: منتهية المعالجة</span>';
    if (!ticket.sla_due_at)
      return '<span class="px-2 py-1 rounded-full bg-gray-100 text-gray-700 font-bold">SLA: غير محدد</span>';
    var due = new Date(ticket.sla_due_at);
    var when = due.toLocaleString("ar", { dateStyle: "medium", timeStyle: "short" });
    if (isOverdue(ticket, nowMs)) {
      var hrs = ticket.hours_overdue != null ? Number(ticket.hours_overdue)
        : Math.round(((nowMs == null ? Date.now() : nowMs) - due.getTime()) / 360000) / 10;
      return '<span class="px-2 py-1 rounded-full bg-rose-100 text-rose-800 font-extrabold">⏰ متأخرة عن SLA منذ ' +
        esc(String(hrs)) + " ساعة (الموعد " + esc(when) + ")</span>";
    }
    return '<span class="px-2 py-1 rounded-full bg-emerald-100 text-emerald-800 font-bold">SLA حتى ' + esc(when) + "</span>";
  }

  function priorityBadge(priority) {
    var cls = priority === "urgent" ? "bg-rose-600 text-white"
      : priority === "high" ? "bg-amber-200 text-amber-900"
      : priority === "low" ? "bg-gray-100 text-gray-700" : "bg-[#EFE0C3] text-[#4A332A]";
    return '<span class="px-2 py-1 rounded-full font-bold ' + cls + '">أولوية ' +
      esc(PRIORITY_AR[priority] || priority || "عادية") + "</span>";
  }

  function friendlyError(err) {
    var m = String((err && err.message) || err || "خطأ غير معروف");
    if (m.indexOf("not allowed") !== -1) return "غير مصرح لهذا الحساب: يلزم صلاحية «معالجة البلاغات» (manage_reports) أو الإدارة الرئيسية.";
    if (m.indexOf("assignee must be") !== -1) return "المسندة يجب أن تكون إدارة نشطة أو مشرفة بصلاحية «معالجة البلاغات».";
    if (m.indexOf("already assigned") !== -1) return "التذكرة مسندة أصلاً لهذه الشخصية.";
    if (m.indexOf("invalid priority") !== -1) return "أولوية غير صالحة.";
    if (m.indexOf("invalid status") !== -1) return "حالة غير صالحة.";
    if (m.indexOf("sla due time must be in the future") !== -1) return "موعد SLA الجديد يجب أن يكون في المستقبل.";
    if (m.indexOf("status transition") !== -1) return "انتقال الحالة هذا غير مسموح من الحالة الحالية.";
    if (m.indexOf("ticket is already") !== -1) return "التذكرة أصلاً في هذه الحالة.";
    if (m.indexOf("ticket not found") !== -1) return "التذكرة غير موجودة.";
    if (isMissingRpc(err)) return "ميزة إسناد/SLA غير مفعّلة على الخادم بعد (بانتظار تطبيق التحديث بموافقة الإدارة).";
    return m;
  }

  function isMissingRpc(err) {
    var m = String((err && err.message) || err || "");
    return m.indexOf("Could not find the function") !== -1 ||
      (m.indexOf("function") !== -1 && m.indexOf("does not exist") !== -1) ||
      m.indexOf("PGRST202") !== -1;
  }

  function historyLine(h) {
    var label = ACTION_AR[h.action] || h.action;
    var detail = "";
    if (h.action === "assigned") detail = "إلى " + (h.new_assignee_name || "مشرفة");
    else if (h.action === "priority_changed")
      detail = (PRIORITY_AR[h.old_value] || h.old_value || "-") + " ← " + (PRIORITY_AR[h.new_value] || h.new_value || "-");
    else if (h.action === "status_changed")
      detail = (STATUS_AR[h.old_value] || h.old_value || "-") + " ← " + (STATUS_AR[h.new_value] || h.new_value || "-");
    else if (h.action === "sla_changed")
      detail = h.new_value ? "الموعد الجديد " + new Date(h.new_value).toLocaleString("ar") : "";
    else if (h.action === "created") detail = STATUS_AR[h.new_value] || "";
    return { label: label, detail: detail, note: h.note || "",
             actor: h.actor_name || "الإدارة",
             when: h.created_at ? new Date(h.created_at).toLocaleString("ar") : "-" };
  }

  async function renderSupport(body, client, toast) {
    var state = { status: "", priority: "", assignee: "", overdue: false, search: "", limit: 50, offset: 0 };
    var assignees = [];
    body.innerHTML = '<p class="text-xs text-[#735447]">جاري تحميل تذاكر الدعم...</p>';

    var ar = await client.rpc("staff_list_support_assignees");
    if (ar.error) {
      if (isMissingRpc(ar.error)) return { missing: true };
      body.innerHTML = '<p class="text-rose-700 text-xs">تعذر التحميل: ' + esc(friendlyError(ar.error)) + "</p>";
      return { ok: false };
    }
    assignees = Array.isArray(ar.data) ? ar.data : [];

    body.innerHTML =
      '<div class="space-y-3 text-xs">' +
      '<div data-sup-counts class="flex flex-wrap gap-2"></div>' +
      '<div class="grid sm:grid-cols-2 lg:grid-cols-5 gap-2">' +
      '<select data-f="status" class="px-3 py-2 rounded-xl bg-white border"><option value="">كل الحالات</option>' +
      STATUSES.map(function (s) { return '<option value="' + s + '">' + STATUS_AR[s] + "</option>"; }).join("") + "</select>" +
      '<select data-f="priority" class="px-3 py-2 rounded-xl bg-white border"><option value="">كل الأولويات</option>' +
      PRIORITIES.map(function (p) { return '<option value="' + p + '">أولوية ' + PRIORITY_AR[p] + " (SLA " + PRIORITY_SLA_HOURS[p] + " ساعة)</option>"; }).join("") + "</select>" +
      '<select data-f="assignee" class="px-3 py-2 rounded-xl bg-white border"><option value="">كل المسندات</option>' +
      assignees.map(function (a) { return '<option value="' + esc(a.id) + '">' + esc(a.full_name || "مشرفة") + (a.is_admin ? " (إدارة)" : "") + "</option>"; }).join("") + "</select>" +
      '<input data-f="search" class="px-3 py-2 rounded-xl bg-white border" placeholder="بحث برقم التذكرة أو العنوان…" />' +
      '<div class="flex gap-2"><button type="button" data-go class="flex-1 px-3 py-2 rounded-xl bg-[#4A332A] text-white font-bold">تطبيق</button>' +
      '<button type="button" data-overdue class="flex-1 px-3 py-2 rounded-xl bg-rose-100 text-rose-800 font-extrabold">⏰ المتأخرات فقط</button></div>' +
      "</div><div data-sup-list>جاري التحميل...</div></div>";

    var list = body.querySelector("[data-sup-list]");
    var counts = body.querySelector("[data-sup-counts]");

    function ticketHtml(x) {
      var overdue = isOverdue(x);
      return '<article class="p-4 rounded-2xl bg-white border ' + (overdue ? "border-rose-300" : "border-[#E8DACA]") +
        ' space-y-2" data-ticket="' + esc(x.id) + '">' +
        '<div class="flex flex-wrap items-center justify-between gap-2"><strong class="text-sm text-[#4A332A]">' +
        esc(x.subject || CATEGORY_AR[x.category] || x.category || "أخرى") + "</strong>" +
        '<span class="px-2 py-1 rounded-full bg-[#EFE0C3] font-bold">' + esc(STATUS_AR[x.status] || x.status) + "</span></div>" +
        '<p class="whitespace-pre-wrap break-words text-[#4A332A]">' + esc(x.details || "") + "</p>" +
        '<div class="flex flex-wrap gap-2 items-center">' + priorityBadge(x.priority) + slaBadge(x) +
        '<span class="px-2 py-1 rounded-full bg-[#FBF7F2] font-bold">المسندة: ' + esc(x.assignee_name || "غير مسندة") + "</span></div>" +
        '<div class="flex flex-wrap gap-x-3 gap-y-1 text-[#735447]"><span>التصنيف: ' + esc(CATEGORY_AR[x.category] || x.category || "-") +
        "</span><span>الرقم: " + esc(x.ticket_no || "-") + "</span><span>من: " + esc(x.requester_name || "-") +
        "</span><span>أُنشئت: " + esc(x.created_at ? new Date(x.created_at).toLocaleString("ar") : "-") + "</span></div>" +
        (x.admin_reply ? '<div class="p-2 rounded-xl bg-[#FBF7F2]">رد الإدارة: ' + esc(x.admin_reply) + "</div>" : "") +
        '<div class="grid sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-1">' +
        '<label class="font-bold">إسناد إلى<select data-act="assignee" class="mt-1 w-full px-2 py-2 rounded-xl border bg-white">' +
        '<option value="">— غير مسندة —</option>' +
        assignees.map(function (a) {
          return '<option value="' + esc(a.id) + '"' + (x.assigned_to === a.id ? " selected" : "") + ">" +
            esc(a.full_name || "مشرفة") + (a.is_admin ? " (إدارة)" : "") + " · مفتوح لديها " + esc(String(a.open_tickets || 0)) + "</option>";
        }).join("") + "</select></label>" +
        '<label class="font-bold">الأولوية<select data-act="priority" class="mt-1 w-full px-2 py-2 rounded-xl border bg-white">' +
        PRIORITIES.map(function (p) {
          return '<option value="' + p + '"' + (x.priority === p ? " selected" : "") + ">" + PRIORITY_AR[p] + " (SLA " + PRIORITY_SLA_HOURS[p] + " ساعة)</option>";
        }).join("") + "</select></label>" +
        '<label class="font-bold">الحالة<select data-act="status" class="mt-1 w-full px-2 py-2 rounded-xl border bg-white">' +
        '<option value="' + esc(x.status) + '" selected>' + esc(STATUS_AR[x.status] || x.status) + " (الحالية)</option>" +
        allowedTransitions(x.status).map(function (s) { return '<option value="' + s + '">' + STATUS_AR[s] + "</option>"; }).join("") +
        "</select></label>" +
        '<label class="font-bold">رد على صاحبة التذكرة (اختياري)<input data-act="reply" maxlength="2000" class="mt-1 w-full px-2 py-2 rounded-xl border bg-white" placeholder="يصلها إشعار داخل المنصة" /></label>' +
        "</div>" +
        '<div class="flex flex-wrap gap-2"><button type="button" data-save class="px-4 py-2 rounded-xl bg-[#4A332A] text-white font-bold">حفظ المعالجة</button>' +
        '<button type="button" data-history class="px-4 py-2 rounded-xl bg-[#EFE0C3] font-bold">سجل المعالجة</button></div>' +
        '<div data-history-box></div></article>';
    }

    async function load() {
      list.textContent = "جاري التحميل...";
      var r = await client.rpc("staff_list_support_tickets", {
        p_status: state.status || null, p_priority: state.priority || null,
        p_assigned_to: state.assignee || null, p_overdue_only: state.overdue,
        p_search: state.search || null, p_limit: state.limit, p_offset: state.offset
      });
      if (r.error) { list.innerHTML = '<p class="text-rose-700">تعذر التحميل: ' + esc(friendlyError(r.error)) + "</p>"; return; }
      var d = r.data || {}, rows = d.rows || [], total = Number(d.total || 0);
      counts.innerHTML =
        '<span class="px-3 py-1.5 rounded-full bg-rose-100 text-rose-800 font-extrabold">⏰ متأخرة عن SLA: ' + esc(String(d.overdue_count || 0)) + "</span>" +
        '<span class="px-3 py-1.5 rounded-full bg-amber-100 text-amber-900 font-bold">غير مسندة (مفتوحة): ' + esc(String(d.unassigned_count || 0)) + "</span>" +
        '<span class="px-3 py-1.5 rounded-full bg-[#EFE0C3] font-bold">المعروضة: ' + rows.length + " من " + total + "</span>" +
        (state.overdue ? '<span class="px-3 py-1.5 rounded-full bg-rose-600 text-white font-bold">عرض المتأخرات فقط — اضغطي «تطبيق» للإلغاء</span>' : "");
      list.innerHTML = rows.length
        ? '<div class="space-y-3">' + rows.map(ticketHtml).join("") + "</div>"
        : '<p class="text-[#735447]">' + (state.overdue ? "لا تذاكر متأخرة عن SLA 🎉" : "لا تذاكر مطابقة.") + "</p>";
    }

    body.querySelector("[data-go]").onclick = function () {
      body.querySelectorAll("[data-f]").forEach(function (el) { state[el.dataset.f] = el.value.trim(); });
      state.overdue = false; state.offset = 0; void load();
    };
    body.querySelector("[data-overdue]").onclick = function () {
      state.overdue = true; state.offset = 0; void load();
    };

    list.addEventListener("click", async function (ev) {
      var card = ev.target.closest ? ev.target.closest("[data-ticket]") : null;
      if (!card) return;
      var id = card.dataset.ticket;
      if (ev.target.closest("[data-history]")) {
        var box = card.querySelector("[data-history-box]");
        box.textContent = "جاري تحميل السجل...";
        var hr = await client.rpc("staff_list_support_history", { p_ticket_id: id });
        if (hr.error) { box.innerHTML = '<p class="text-rose-700">تعذر تحميل السجل: ' + esc(friendlyError(hr.error)) + "</p>"; return; }
        var rows = Array.isArray(hr.data) ? hr.data : [];
        box.innerHTML = rows.length ? '<div class="border-t border-[#E8DACA] pt-2 space-y-1">' + rows.map(function (h) {
          var l = historyLine(h);
          return '<p><strong>' + esc(l.label) + "</strong>" + (l.detail ? " — " + esc(l.detail) : "") +
            (l.note ? '<span class="block whitespace-pre-wrap text-[#735447]">' + esc(l.note) + "</span>" : "") +
            '<span class="block text-[10px] text-[#735447]">' + esc(l.actor) + " · " + esc(l.when) + "</span></p>";
        }).join("") + "</div>" : '<p class="text-[#735447]">لا سجل معالجة بعد (تذكرة سابقة لهذه الميزة).</p>';
        return;
      }
      var saveBtn = ev.target.closest("[data-save]");
      if (!saveBtn) return;
      var assignee = card.querySelector('[data-act="assignee"]').value || null;
      var priority = card.querySelector('[data-act="priority"]').value;
      var status = card.querySelector('[data-act="status"]').value;
      var reply = card.querySelector('[data-act="reply"]').value.trim();
      saveBtn.disabled = true;
      // ترتيب ثابت: إسناد ثم أولوية ثم حالة/رد؛ أي خطأ خادمي يوقف ويظهر بصدق.
      var steps = [
        ["staff_assign_support_ticket", { p_ticket_id: id, p_assigned_to: assignee }, "already assigned"],
        ["staff_set_support_priority", { p_ticket_id: id, p_priority: priority, p_sla_due_at: null }, null],
        ["staff_set_support_status", { p_ticket_id: id, p_status: status, p_reply: reply || null, p_note: null }, "ticket is already"]
      ];
      for (var i = 0; i < steps.length; i++) {
        var r = await client.rpc(steps[i][0], steps[i][1]);
        if (r.error && !(steps[i][2] && String(r.error.message || "").indexOf(steps[i][2]) !== -1)) {
          saveBtn.disabled = false;
          toast("تعذر الحفظ: " + friendlyError(r.error), "error");
          void load();
          return;
        }
      }
      toast("حُفظت معالجة التذكرة وسُجّلت في سجل المعالجة");
      void load();
    });

    await load();
    return { ok: true };
  }

  var api = {
    esc: esc, PRIORITIES: PRIORITIES, PRIORITY_AR: PRIORITY_AR,
    PRIORITY_SLA_HOURS: PRIORITY_SLA_HOURS, STATUSES: STATUSES, STATUS_AR: STATUS_AR,
    allowedTransitions: allowedTransitions, isOverdue: isOverdue,
    slaBadge: slaBadge, priorityBadge: priorityBadge,
    friendlyError: friendlyError, isMissingRpc: isMissingRpc,
    historyLine: historyLine, renderSupport: renderSupport
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.LamsaAdminSupport = api;
})(typeof window !== "undefined" ? window : globalThis);
