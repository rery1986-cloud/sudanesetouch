(function () {
  "use strict";

  var CATEGORIES = {
    account: "الحساب",
    order_or_booking: "طلب أو حجز",
    payment: "الدفع",
    technical: "مشكلة تقنية",
    report_user: "بلاغ عن مستخدم",
    other: "أخرى"
  };
  var STATUSES = {
    open: "مفتوحة",
    in_review: "قيد المراجعة",
    answered: "تم الرد",
    closed: "مغلقة"
  };
  var state = { tab: "new", notice: "", noticeTicket: "", filter: "", search: "" };

  function safeEsc(value) {
    try {
      if (typeof window.esc === "function") return window.esc(value == null ? "" : String(value));
    } catch (e) {}
    var el = document.createElement("div");
    el.textContent = value == null ? "" : String(value);
    return el.innerHTML;
  }

  function user() {
    try { return typeof window.currentUser === "function" ? window.currentUser() : null; } catch (e) { return null; }
  }

  function toast(message, type) {
    try {
      if (typeof window.showToast === "function") window.showToast(message, type || "success");
    } catch (e) {}
  }

  function modalClose() {
    try { if (typeof window.closeModal === "function") window.closeModal(); } catch (e) {}
  }

  function client() {
    return window.supabaseClient || null;
  }

  function categoryOptions(selected) {
    return Object.keys(CATEGORIES).map(function (key) {
      return '<option value="' + key + '"' + (selected === key ? " selected" : "") + '>' + CATEGORIES[key] + '</option>';
    }).join("");
  }

  function statusOptions(selected, includeAll) {
    var html = includeAll ? '<option value="">كل الحالات</option>' : "";
    Object.keys(STATUSES).forEach(function (key) {
      html += '<option value="' + key + '"' + (selected === key ? " selected" : "") + '>' + STATUSES[key] + '</option>';
    });
    return html;
  }

  function shell(u) {
    var admin = !!u && u.role === "admin";
    var tabs = '<div class="flex flex-wrap gap-2 mb-4" role="tablist">'
      + '<button type="button" id="stTabNew" class="st-tab px-3 py-2 rounded-xl text-sm font-bold">تذكرة جديدة</button>'
      + '<button type="button" id="stTabMine" class="st-tab px-3 py-2 rounded-xl text-sm font-bold">تذاكري</button>'
      + (admin ? '<button type="button" id="stTabAll" class="st-tab px-3 py-2 rounded-xl text-sm font-bold">كل التذاكر</button>' : "")
      + '</div><div id="stPanel"></div>';
    return '<div dir="rtl" class="text-right"><h2 class="text-xl font-extrabold text-[#4A332A] mb-1">🎫 دعم لمسة</h2>'
      + '<p class="text-xs text-[#735447] mb-4">تابعي طلبات الدعم وأرسل تفاصيل المشكلة للإدارة.</p>' + tabs + '</div>';
  }

  function styleTabs() {
    ["stTabNew", "stTabMine", "stTabAll"].forEach(function (id) {
      var button = document.getElementById(id);
      if (!button) return;
      var active = (id === "stTabNew" && state.tab === "new") || (id === "stTabMine" && state.tab === "mine") || (id === "stTabAll" && state.tab === "all");
      button.className = "st-tab px-3 py-2 rounded-xl text-sm font-bold " + (active ? "bg-[#6E4E42] text-white" : "bg-[#EFE0C3] text-[#4A332A]");
    });
  }

  function newPanel() {
    return '<form id="stNewForm" class="space-y-3">'
      + '<label class="block text-sm font-bold text-[#4A332A]">التصنيف<select name="category" required class="mt-1 w-full px-3 py-2.5 rounded-xl bg-white border border-[#D9C3A5]">'
      + '<option value="" selected disabled>اختر التصنيف</option>' + categoryOptions("") + '</select></label>'
      + '<label class="block text-sm font-bold text-[#4A332A]">عنوان التذكرة<input name="subject" minlength="3" maxlength="120" required class="mt-1 w-full px-3 py-2.5 rounded-xl bg-white border border-[#D9C3A5]" /></label>'
      + '<label class="block text-sm font-bold text-[#4A332A]">التفاصيل<textarea name="details" minlength="10" maxlength="2000" required rows="6" class="mt-1 w-full px-3 py-2.5 rounded-xl bg-white border border-[#D9C3A5]"></textarea></label>'
      + '<button id="stSubmitBtn" type="submit" class="w-full py-2.5 rounded-xl bg-[#6E4E42] text-white font-bold">إرسال التذكرة</button>'
      + '<p class="text-xs text-[#735447]">اكتب بين 10 و2000 حرف في التفاصيل.</p></form>';
  }

  function noticeHtml() {
    if (!state.notice) return "";
    return '<div class="mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-bold">'
      + safeEsc(state.notice)
      + (state.noticeTicket ? ' <button type="button" id="stCopyTicket" class="underline mr-2">نسخ الرقم</button>' : "")
      + '</div>';
  }

  function ticketCard(ticket, admin) {
    var status = STATUSES[ticket.status] || ticket.status || "غير معروفة";
    var category = CATEGORIES[ticket.category] || ticket.category || "أخرى";
    var date = ticket.created_at ? new Date(ticket.created_at).toLocaleString("ar", { dateStyle: "medium", timeStyle: "short" }) : "";
    var reply = ticket.admin_reply ? '<div class="mt-3 p-3 rounded-xl bg-[#F3EAE0] text-sm"><strong>رد الإدارة:</strong><p class="mt-1 whitespace-pre-wrap">' + safeEsc(ticket.admin_reply) + '</p></div>' : "";
    if (!admin) {
      return '<article class="border border-[#D9C3A5] rounded-2xl p-4 bg-white shadow-sm mb-3">'
        + '<div class="flex items-center justify-between gap-2"><strong class="text-[#4A332A]">' + safeEsc(ticket.ticket_no) + '</strong><span class="px-2 py-1 rounded-lg text-xs font-bold bg-[#EFE0C3] text-[#4A332A]">' + safeEsc(status) + '</span></div>'
        + '<p class="text-xs text-[#735447] mt-2">' + safeEsc(category) + ' · ' + safeEsc(date) + '</p><h3 class="font-bold text-[#4A332A] mt-2">' + safeEsc(ticket.subject) + '</h3>' + reply + '</article>';
    }
    return '<article class="border border-[#D9C3A5] rounded-2xl p-4 bg-white shadow-sm mb-3 st-admin-ticket" data-ticket="' + safeEsc(ticket.ticket_no) + '">'
      + '<div class="flex items-center justify-between gap-2"><strong class="text-[#4A332A]">' + safeEsc(ticket.ticket_no) + '</strong><span class="text-xs text-[#735447]">' + safeEsc(date) + '</span></div>'
      + '<p class="text-xs text-[#735447] mt-2">' + safeEsc(category) + ' · المستخدم: ' + safeEsc(ticket.user_id || "") + '</p>'
      + '<h3 class="font-bold text-[#4A332A] mt-2">' + safeEsc(ticket.subject) + '</h3>'
      + '<p class="mt-2 text-sm whitespace-pre-wrap text-[#4A332A]">' + safeEsc(ticket.details) + '</p>'
      + '<div class="mt-3 grid gap-2"><label class="text-sm font-bold text-[#4A332A]">الحالة<select class="st-admin-status w-full mt-1 px-3 py-2 rounded-xl border bg-white">' + statusOptions(ticket.status, false) + '</select></label>'
      + '<label class="text-sm font-bold text-[#4A332A]">الرد<textarea class="st-admin-reply w-full mt-1 px-3 py-2 rounded-xl border bg-white" rows="3">' + safeEsc(ticket.admin_reply || "") + '</textarea></label>'
      + '<button type="button" class="st-save-admin w-full py-2 rounded-xl bg-[#6E4E42] text-white font-bold">حفظ</button></div>' + reply + '</article>';
  }

  function panelHost() { return document.getElementById("stPanel"); }

  async function loadMine() {
    var host = panelHost();
    if (!host) return;
    host.innerHTML = noticeHtml() + '<div class="text-center text-sm text-[#735447] py-6">جارٍ تحميل تذاكرك...</div>';
    var c = client();
    if (!c) { host.innerHTML = '<p class="text-sm text-rose-700">خدمة الدعم غير متاحة حالياً.</p>'; return; }
    var result = await c.from("support_tickets").select("ticket_no,category,subject,status,admin_reply,replied_at,created_at").order("created_at", { ascending: false }).limit(50);
    if (result.error) { host.innerHTML = '<p class="text-sm text-rose-700">تعذر تحميل تذاكرك حالياً. حاول مرة أخرى لاحقاً.</p>'; return; }
    var rows = Array.isArray(result.data) ? result.data : [];
    host.innerHTML = noticeHtml() + (rows.length ? rows.map(function (row) { return ticketCard(row, false); }).join("") : '<p class="text-sm text-[#735447] text-center py-6">لا توجد تذاكر بعد</p>');
    bindCopy();
  }

  async function loadAll() {
    var host = panelHost();
    if (!host) return;
    host.innerHTML = '<div class="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-4"><select id="stAdminFilter" class="px-3 py-2 rounded-xl border bg-white">' + statusOptions(state.filter, true) + '</select><input id="stAdminSearch" value="' + safeEsc(state.search) + '" placeholder="بحث برقم التذكرة" class="px-3 py-2 rounded-xl border bg-white" /></div><div class="text-center text-sm text-[#735447] py-6">جارٍ تحميل التذاكر...</div>';
    var c = client();
    if (!c) { host.innerHTML = '<p class="text-sm text-rose-700">خدمة الدعم غير متاحة حالياً.</p>'; return; }
    var result = await c.from("support_tickets").select("id,ticket_no,user_id,category,subject,details,status,admin_reply,replied_at,created_at,updated_at").order("created_at", { ascending: false }).limit(50);
    if (result.error) { host.innerHTML = '<p class="text-sm text-rose-700">تعذر تحميل كل التذاكر. تأكد من صلاحية حساب الإدارة.</p>'; return; }
    var rows = Array.isArray(result.data) ? result.data : [];
    var filterRows = rows.filter(function (row) { return (!state.filter || row.status === state.filter) && (!state.search || String(row.ticket_no || "").toLowerCase().includes(state.search.toLowerCase())); });
    host.querySelector("#stAdminFilter").onchange = function (e) { state.filter = e.target.value; loadAll(); };
    host.querySelector("#stAdminSearch").oninput = function (e) { state.search = e.target.value; renderAdminRows(rows); };
    var list = document.createElement("div");
    list.id = "stAdminRows";
    list.innerHTML = filterRows.length ? filterRows.map(function (row) { return ticketCard(row, true); }).join("") : '<p class="text-sm text-[#735447] text-center py-6">لا توجد نتائج</p>';
    host.appendChild(list);
    bindAdminSave();
    function renderAdminRows(allRows) {
      var target = document.getElementById("stAdminRows");
      if (!target) return;
      var filtered = allRows.filter(function (row) { return (!state.filter || row.status === state.filter) && (!state.search || String(row.ticket_no || "").toLowerCase().includes(state.search.toLowerCase())); });
      target.innerHTML = filtered.length ? filtered.map(function (row) { return ticketCard(row, true); }).join("") : '<p class="text-sm text-[#735447] text-center py-6">لا توجد نتائج</p>';
      bindAdminSave();
    }
  }

  function bindAdminSave() {
    document.querySelectorAll(".st-save-admin").forEach(function (button) {
      button.onclick = async function () {
        var card = button.closest(".st-admin-ticket");
        if (!card) return;
        var ticketNo = card.getAttribute("data-ticket") || "";
        var statusEl = card.querySelector(".st-admin-status");
        var replyEl = card.querySelector(".st-admin-reply");
        button.disabled = true;
        var reply = String(replyEl ? replyEl.value : "").trim();
        var payload = { status: statusEl ? statusEl.value : "open", admin_reply: reply || null, replied_at: reply ? new Date().toISOString() : null, updated_at: new Date().toISOString() };
        var result = await client().from("support_tickets").update(payload).eq("ticket_no", ticketNo);
        button.disabled = false;
        if (result.error) return toast("تعذر الحفظ: صلاحية المدير غير متاحة لحسابك", "error");
        toast("تم حفظ التذكرة");
      };
    });
  }

  function bindCopy() {
    var copy = document.getElementById("stCopyTicket");
    if (!copy) return;
    copy.onclick = async function () {
      try { await navigator.clipboard.writeText(state.noticeTicket); toast("تم نسخ رقم التذكرة"); }
      catch (e) { toast("تعذر النسخ تلقائياً، الرقم هو " + state.noticeTicket, "warn"); }
    };
  }

  function renderTab() {
    styleTabs();
    var host = panelHost();
    if (!host) return;
    if (state.tab === "new") {
      host.innerHTML = noticeHtml() + newPanel();
      var form = document.getElementById("stNewForm");
      if (form) form.onsubmit = submitTicket;
      bindCopy();
    } else if (state.tab === "mine") {
      loadMine();
    } else {
      loadAll();
    }
  }

  async function submitTicket(event) {
    event.preventDefault();
    var form = event.currentTarget;
    var button = document.getElementById("stSubmitBtn");
    var data = new FormData(form);
    var category = String(data.get("category") || "");
    var subject = String(data.get("subject") || "").trim();
    var details = String(data.get("details") || "").trim();
    if (!CATEGORIES[category]) return toast("اختر تصنيف التذكرة", "error");
    if (subject.length < 3 || subject.length > 120) return toast("عنوان التذكرة يجب أن يكون بين 3 و120 حرفاً", "error");
    if (details.length < 10 || details.length > 2000) return toast("تفاصيل التذكرة يجب أن تكون بين 10 و2000 حرف", "error");
    if (!client()) return toast("خدمة الدعم غير متاحة حالياً", "error");
    button.disabled = true;
    var result = await client().from("support_tickets").insert({ category: category, subject: subject, details: details }).select("ticket_no,status").single();
    button.disabled = false;
    if (result.error || !result.data) return toast("تعذر إرسال التذكرة حالياً. حاول مرة أخرى لاحقاً.", "error");
    state.noticeTicket = String(result.data.ticket_no || "");
    state.notice = "تم استلام تذكرتك، رقمها " + state.noticeTicket;
    state.tab = "mine";
    renderTab();
  }

  function openSupport() {
    var u = user();
    if (!u) { toast("سجّل الدخول لفتح تذكرة دعم", "error"); try { if (typeof window.showLoginModal === "function") window.showLoginModal(); } catch (e) {} return; }
    state.tab = "new";
    state.notice = "";
    state.noticeTicket = "";
    try {
      if (typeof window.openModal !== "function") return toast("تعذر فتح الدعم حالياً", "error");
      window.openModal(shell(u));
      document.getElementById("stTabNew").onclick = function () { state.tab = "new"; renderTab(); };
      document.getElementById("stTabMine").onclick = function () { state.tab = "mine"; renderTab(); };
      var all = document.getElementById("stTabAll");
      if (all) all.onclick = function () { state.tab = "all"; renderTab(); };
      renderTab();
    } catch (e) { toast("تعذر فتح الدعم حالياً", "error"); }
  }

  window.openSupportTickets = openSupport;

  document.addEventListener("click", function (event) {
    var button = event.target && event.target.closest ? event.target.closest('[data-action="support"]') : null;
    if (!button) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    openSupport();
  }, true);
})();
