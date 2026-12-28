/* إدارة الإشعارات — قسم مستقل في مركز الإدارة.
   لا يغيّر قاعدة البيانات ولا يضيف جدولاً ولا حقلاً: يستخدم الدوال الموجودة فعلاً
   في الإنتاج (admin_list_announcements / admin_create_announcement /
   admin_send_announcement)، ويقرأ جدول admin_notifications لوارد الإدارة
   وadmin_get_user_detail لتفاصيل الحساب المرتبط بالإشعار. */
(function (global) {
  "use strict";

  var AUD_AR = { all: "الكل (عملاء ومقدمات وتجار)", customers: "العملاء", merchants: "التجار", providers: "مقدمات الخدمات" };
  var AUD_LIST = ["all", "customers", "merchants", "providers"];
  var KIND_AR = {
    new_user: "تسجيل جديد", product_review: "مراجعة منتج", ad: "إعلان",
    merchant: "متجر", provider: "مقدمة خدمة", new_order: "طلب جديد",
    order_escalation: "تصعيد طلب", new_booking: "حجز جديد", booking_escalation: "تصعيد حجز"
  };

  /* ما يُرسل تلقائياً من الخادم اليوم، وما لا يزال ناقصاً. لا أرقام هنا، فقط الوضع. */
  var AUTO = [
    ["رسالة ترحيب", "مرة واحدة لكل حساب جديد", "يعمل"],
    ["تم بيع منتجك", "للتاجرة عند تسجيل بيع", "يعمل"],
    ["رسالة جديدة", "عند وصول رسالة داخل المنصة", "يعمل"],
    ["حالة الإعلان أو المتجر", "عند اعتماد أو رفض الإعلان، أو إيقاف المتجر", "يعمل"],
    ["تحديث طلب أو حجز", "عند تغيّر حالة الطلب أو الحجز، ويصل على الهاتف أيضاً", "يعمل"],
    ["إعلان داخلي من الإدارة", "من هذا القسم إلى الجمهور المختار", "يعمل"],
    ["إشعار لحساب واحد بنص حر", "تنبيه حساب معيّن برسالة من الإدارة", "غير موجود بعد"],
    ["إشعار على الهاتف للإعلانات", "الإعلانات الداخلية لا تصل على الهاتف حالياً", "غير موجود بعد"]
  ];

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function dt(v) {
    if (!v) return "—";
    try { return new Date(v).toLocaleString("ar", { dateStyle: "short", timeStyle: "short" }); }
    catch (e) { return String(v); }
  }
  function num(v) { var x = Number(v); return isFinite(x) ? String(x) : "0"; }
  function tone(kind) {
    return kind === "يعمل" ? "bg-emerald-100 text-emerald-800" : "bg-[#EFE0C3] text-[#4A332A]";
  }

  function render(body, client, toast, isAdmin) {
    var state = { tab: isAdmin ? "send" : "sent", sent: [], inbox: [], detail: {}, loading: true, err: "", busy: false };
    var say = typeof toast === "function" ? toast : function () {};

    function loadSent() {
      return Promise.resolve(client.rpc("admin_list_announcements")).then(function (r) {
        if (r && r.error) { state.err = "تعذر تحميل الإشعارات: " + (r.error.message || ""); state.sent = []; return; }
        state.sent = Array.isArray(r && r.data) ? r.data : [];
        state.err = "";
      }, function () { state.err = "تعذر تحميل الإشعارات."; });
    }
    function loadInbox() {
      if (!isAdmin) return Promise.resolve();
      return Promise.resolve(client.from("admin_notifications")
        .select("id,kind,title,body,created_at,read_at,ref_user_id")
        .order("created_at", { ascending: false }).limit(100)).then(function (r) {
          state.inbox = Array.isArray(r && r.data) ? r.data : [];
        }, function () { state.inbox = []; });
    }
    function reload() { state.loading = true; paint(); return Promise.all([loadSent(), loadInbox()]).then(function () { state.loading = false; paint(); }); }

    function tabsHtml() {
      var t = [["send", "✍️ إرسال إشعار"], ["sent", "📤 المُرسلة"], ["inbox", "📥 وارد الإدارة"], ["auto", "⚙️ التلقائي"]];
      if (!isAdmin) t = t.filter(function (x) { return x[0] === "sent" || x[0] === "auto"; });
      return '<div class="flex flex-wrap gap-1.5 mb-3">' + t.map(function (x) {
        return '<button type="button" data-nf-tab="' + x[0] + '" class="px-3 py-1.5 rounded-xl text-[11px] font-bold ' +
          (state.tab === x[0] ? "bg-[#4A332A] text-white" : "bg-[#EFE0C3] text-[#4A332A]") + '">' + x[1] + "</button>";
      }).join("") + "</div>";
    }

    function statsHtml() {
      var sent = state.sent.filter(function (x) { return x.status === "sent"; });
      var drafts = state.sent.filter(function (x) { return x.status !== "sent"; });
      var total = sent.reduce(function (a, x) { return a + (Number(x.recipient_count) || 0); }, 0);
      var unread = state.inbox.filter(function (x) { return !x.read_at; }).length;
      var tile = function (label, value, sub) {
        return '<div class="p-3 rounded-2xl bg-white border border-[#E8DACA] text-center">' +
          '<div class="text-lg font-extrabold text-[#4A332A]">' + value + "</div>" +
          '<div class="text-[10px] text-[#735447]">' + label + "</div>" +
          (sub ? '<div class="text-[10px] text-[#735447]">' + sub + "</div>" : "") + "</div>";
      };
      return '<div class="grid grid-cols-2 md:grid-cols-4 gap-2 mb-3">' +
        tile("أُرسل", num(sent.length), "إشعار") +
        tile("مسودات", num(drafts.length), "لم تُرسل") +
        tile("إجمالي المستلمين", num(total), "حساب") +
        tile("غير مقروء في وارد الإدارة", num(unread), isAdmin ? "" : "للإدارة الرئيسية") +
        "</div>";
    }

    function previewHtml(title, text) {
      return '<div class="p-3 rounded-2xl bg-[#FBF7F2] border border-[#E8DACA]">' +
        '<div class="text-[10px] text-[#735447] mb-1">معاينة كما تظهر في إشعارات حساب المستخدمة</div>' +
        '<div class="p-3 rounded-xl bg-white border border-[#E8DACA]">' +
        '<div class="text-xs font-extrabold text-[#4A332A]">' + (title ? esc(title) : "عنوان الإشعار") + "</div>" +
        '<div class="text-[11px] text-[#4A332A] whitespace-pre-wrap break-words mt-1">' + (text ? esc(text) : "نص الإشعار يظهر هنا.") + "</div>" +
        '<div class="text-[10px] text-[#735447] mt-1">الآن · إدارة سودانيز تاتش</div></div></div>';
    }

    function sendHtml() {
      if (!isAdmin) return '<p class="p-3 rounded-2xl bg-[#FFF8E7] border border-[#C89D54]/40 text-xs font-bold">عرض فقط: إرسال الإشعارات للإدارة الرئيسية.</p>';
      return '<form data-nf-form class="p-4 rounded-2xl bg-white border border-[#E8DACA] space-y-3">' +
        '<h3 class="text-sm font-extrabold text-[#4A332A]">إشعار داخلي جديد</h3>' +
        '<label class="block text-[11px] font-bold text-[#4A332A]">العنوان<input name="title" maxlength="160" required class="mt-1 w-full px-3 py-2 rounded-xl bg-[#FBF7F2] border border-[#E8DACA] text-xs" /></label>' +
        '<label class="block text-[11px] font-bold text-[#4A332A]">النص<textarea name="body" rows="5" maxlength="2000" required class="mt-1 w-full px-3 py-2 rounded-xl bg-[#FBF7F2] border border-[#E8DACA] text-xs"></textarea></label>' +
        '<label class="block text-[11px] font-bold text-[#4A332A]">الجمهور<select name="audience" class="mt-1 w-full px-3 py-2 rounded-xl bg-[#FBF7F2] border border-[#E8DACA] text-xs">' +
        AUD_LIST.map(function (a) { return '<option value="' + a + '">' + AUD_AR[a] + "</option>"; }).join("") + "</select></label>" +
        '<div data-nf-preview></div>' +
        '<p class="text-[11px] text-[#735447]">يصل كإشعار داخل حساب كل مستلمة في الجمهور المختار فقط: لا يُنشر علناً ولا تظهر أسماء المستلمات ولا أرقامهن. لا تذكري أسماء مقدمات قسم النساء في النص. لا واتساب ولا SMS ولا بريد. ' +
        "الإرسال لحساب واحد بنص حر يحتاج إضافة خادمية صغيرة ولم يُبنَ بعد.</p>" +
        '<div class="flex flex-wrap gap-2">' +
        '<button type="submit" data-nf-send="1" class="px-4 py-2 rounded-xl bg-[#4A332A] text-white font-bold text-xs">إرسال الآن</button>' +
        '<button type="submit" data-nf-send="0" class="px-4 py-2 rounded-xl bg-[#EFE0C3] font-bold text-xs">حفظ مسودة</button>' +
        "</div></form>";
    }

    function sentHtml() {
      if (!state.sent.length) return '<p class="text-xs text-[#735447] p-3 rounded-2xl bg-white border border-[#E8DACA]">لا إشعارات بعد.</p>';
      return '<div class="space-y-2">' + state.sent.map(function (x) {
        var isSent = x.status === "sent";
        return '<article class="p-4 rounded-2xl bg-white border border-[#E8DACA]" data-nf-ann="' + esc(x.id) + '">' +
          '<div class="flex flex-wrap items-center justify-between gap-2">' +
          '<strong class="text-sm text-[#4A332A]">' + esc(x.title) + "</strong>" +
          '<span class="px-2 py-1 rounded-full text-[11px] font-bold ' + (isSent ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900") + '">' +
          (isSent ? "أُرسل إلى " + num(x.recipient_count) + " حساب" : "مسودة") + "</span></div>" +
          '<p class="text-[11px] text-[#4A332A] whitespace-pre-wrap break-words mt-1">' + esc(x.body) + "</p>" +
          '<p class="text-[10px] text-[#735447] mt-1">الجمهور: ' + esc(AUD_AR[x.audience] || x.audience) +
          " · أُنشئ " + esc(dt(x.created_at)) + (x.sent_at ? " · أُرسل " + esc(dt(x.sent_at)) : "") +
          " · بواسطة " + esc(x.created_by_name || "الإدارة") + "</p>" +
          (isAdmin && !isSent ? '<button type="button" data-nf-send-draft class="mt-2 px-3 py-1.5 rounded-xl bg-[#4A332A] text-white font-bold text-[11px]">إرسال المسودة الآن</button>' : "") +
          "</article>";
      }).join("") + "</div>";
    }

    function inboxHtml() {
      if (!isAdmin) return '<p class="text-xs text-[#735447]">وارد الإدارة للإدارة الرئيسية فقط.</p>';
      if (!state.inbox.length) return '<p class="text-xs text-[#735447] p-3 rounded-2xl bg-white border border-[#E8DACA]">لا إشعارات إدارية.</p>';
      var unread = state.inbox.filter(function (x) { return !x.read_at; }).length;
      return '<div class="space-y-2">' +
        '<div class="flex flex-wrap items-center justify-between gap-2">' +
        '<span class="text-[11px] text-[#735447]">' + num(unread) + " غير مقروء من " + num(state.inbox.length) + "</span>" +
        (unread ? '<button type="button" data-nf-read-all class="px-3 py-1.5 rounded-xl bg-[#EFE0C3] font-bold text-[11px]">تعليم الكل مقروء</button>' : "") +
        "</div>" +
        state.inbox.map(function (x) {
          var det = state.detail[x.id];
          return '<article class="p-3 rounded-2xl bg-white border border-[#E8DACA] ' + (x.read_at ? "" : "border-r-4 border-r-[#6D1A36]") + '" data-nf-nid="' + esc(x.id) + '" data-nf-uid="' + esc(x.ref_user_id || "") + '">' +
            '<div class="flex flex-wrap items-center justify-between gap-2">' +
            '<span class="text-xs font-extrabold text-[#4A332A]">' + esc(x.title) + "</span>" +
            '<span class="text-[10px] text-[#735447]">' + esc(KIND_AR[x.kind] || x.kind) + " · " + esc(dt(x.created_at)) + "</span></div>" +
            (x.body ? '<p class="text-[11px] text-[#4A332A] whitespace-pre-wrap break-words mt-1">' + esc(x.body) + "</p>" : "") +
            (det ? '<div class="mt-2 p-2 rounded-xl bg-[#FBF7F2] border border-[#E8DACA] text-[11px] text-[#4A332A]">' +
              (det.error ? esc(det.error) :
                "<div>الاسم: " + esc(det.full_name || "—") + "</div>" +
                '<div dir="ltr" class="text-right">' + esc(det.email || "—") + "</div>" +
                "<div>النوع: " + esc(det.account_type || det.role || "—") + " · المدينة: " + esc(det.city || "—") + "</div>" +
                "<div>الحالة: " + esc(det.approval_status || det.account_status || "—") + " · التسجيل: " + esc(dt(det.created_at)) + "</div>") +
              "</div>" : "") +
            (x.ref_user_id && !det ? '<button type="button" data-nf-user class="mt-2 px-3 py-1 rounded-xl bg-[#EFE0C3] font-bold text-[10px]">تفاصيل الحساب</button>' : "") +
            "</article>";
        }).join("") + "</div>";
    }

    function autoHtml() {
      return '<div class="p-4 rounded-2xl bg-white border border-[#E8DACA]">' +
        '<h3 class="text-sm font-extrabold text-[#4A332A] mb-1">الإشعارات التلقائية</h3>' +
        '<p class="text-[11px] text-[#735447] mb-2">هذه تُرسل من الخادم بلا تدخّل. لا يمكن تعديل نصها من هنا بعد.</p>' +
        '<div class="overflow-x-auto"><table class="w-full text-[11px] text-right"><thead><tr class="bg-[#EFE0C3] text-[#4A332A]">' +
        '<th class="p-2">الإشعار</th><th class="p-2">متى يُرسل</th><th class="p-2">الحالة</th></tr></thead><tbody>' +
        AUTO.map(function (r) {
          return '<tr class="border-t border-[#F0E6DA]"><td class="p-2 font-bold">' + esc(r[0]) + '</td><td class="p-2">' + esc(r[1]) + "</td>" +
            '<td class="p-2"><span class="px-2 py-1 rounded-full font-bold ' + tone(r[2]) + '">' + esc(r[2]) + "</span></td></tr>";
        }).join("") + "</tbody></table></div></div>";
    }

    function paint() {
      var view = state.tab === "send" ? sendHtml() : state.tab === "inbox" ? inboxHtml() : state.tab === "auto" ? autoHtml() : sentHtml();
      body.innerHTML = '<div class="space-y-3 text-xs">' + statsHtml() + tabsHtml() +
        (state.err ? '<p class="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-[11px] font-bold text-rose-800">' + esc(state.err) + "</p>" : "") +
        (state.loading ? '<p class="text-[11px] text-[#735447]">جاري التحميل…</p>' : view) + "</div>";
      wire();
    }

    function wire() {
      body.querySelectorAll("[data-nf-tab]").forEach(function (b) {
        b.onclick = function () { state.tab = b.dataset.nfTab; paint(); };
      });

      var form = body.querySelector("[data-nf-form]");
      if (form) {
        var prev = form.querySelector("[data-nf-preview]");
        var drawPreview = function () {
          if (prev) prev.innerHTML = previewHtml(form.title.value, form.body.value);
        };
        form.title.oninput = drawPreview; form.body.oninput = drawPreview;
        drawPreview();
        var sendNow = true;
        form.querySelectorAll("[data-nf-send]").forEach(function (b) {
          b.onclick = function () { sendNow = b.dataset.nfSend === "1"; };
        });
        form.onsubmit = function (ev) {
          ev.preventDefault();
          if (state.busy) return;
          var title = String(form.title.value || "").trim();
          var text = String(form.body.value || "").trim();
          var audience = String(form.audience.value || "all");
          if (title.length < 3 || title.length > 160) return say("العنوان من ٣ إلى ١٦٠ حرفاً", "error");
          if (text.length < 3 || text.length > 2000) return say("النص من ٣ إلى ٢٠٠٠ حرف", "error");
          if (sendNow && !global.confirm("سيصل الإشعار الآن إلى «" + (AUD_AR[audience] || audience) + "» داخل حساباتهم. لا يمكن التراجع بعد الإرسال. متابعة؟")) return;
          state.busy = true;
          Promise.resolve(client.rpc("admin_create_announcement", { p_title: title, p_body: text, p_audience: audience, p_send: sendNow }))
            .then(function (r) {
              state.busy = false;
              if (r && r.error) return say("تعذر التنفيذ: " + (r.error.message || ""), "error");
              var n = r && r.data ? Number(r.data.recipient_count) || 0 : 0;
              say(sendNow ? "أُرسل الإشعار إلى " + n + " حساب" : "حُفظت المسودة");
              state.tab = "sent";
              void reload();
            }, function () { state.busy = false; say("تعذر التنفيذ", "error"); });
        };
      }

      body.querySelectorAll("[data-nf-ann]").forEach(function (card) {
        var btn = card.querySelector("[data-nf-send-draft]");
        if (!btn) return;
        btn.onclick = function () {
          if (state.busy) return;
          if (!global.confirm("إرسال هذه المسودة الآن داخل المنصة؟")) return;
          state.busy = true;
          Promise.resolve(client.rpc("admin_send_announcement", { p_id: card.dataset.nfAnn })).then(function (r) {
            state.busy = false;
            if (r && r.error) return say("تعذر الإرسال: " + (r.error.message || ""), "error");
            say("أُرسل إلى " + String((r && r.data && r.data.recipient_count) || 0) + " حساب");
            void reload();
          }, function () { state.busy = false; say("تعذر الإرسال", "error"); });
        };
      });

      var readAll = body.querySelector("[data-nf-read-all]");
      if (readAll) {
        readAll.onclick = function () {
          var ids = state.inbox.filter(function (x) { return !x.read_at; }).map(function (x) { return x.id; });
          if (!ids.length) return;
          Promise.resolve(client.from("admin_notifications").update({ read_at: new Date().toISOString() }).in("id", ids)).then(function (r) {
            if (r && r.error) return say("تعذر التعليم: " + (r.error.message || ""), "error");
            state.inbox = state.inbox.map(function (x) { return x.read_at ? x : Object.assign({}, x, { read_at: new Date().toISOString() }); });
            paint();
          }, function () { say("تعذر التعليم", "error"); });
        };
      }

      body.querySelectorAll("[data-nf-user]").forEach(function (b) {
        b.onclick = function () {
          var card = b.closest("[data-nf-nid]");
          var uid = card && card.dataset.nfUid;
          var nid = card && card.dataset.nfNid;
          if (!uid) return;
          Promise.resolve(client.rpc("admin_get_user_detail", { p_user_id: uid })).then(function (r) {
            state.detail[nid] = (r && !r.error && r.data) ? r.data : { error: "تعذر تحميل تفاصيل الحساب." };
            paint();
          }, function () { state.detail[nid] = { error: "تعذر تحميل تفاصيل الحساب." }; paint(); });
        };
      });
    }

    paint();
    return reload().then(function () { return { ok: true }; });
  }

  var api = { render: render, AUD_AR: AUD_AR, AUTO: AUTO };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.LamsaAdminNotifications = api;
})(typeof window !== "undefined" ? window : globalThis);
