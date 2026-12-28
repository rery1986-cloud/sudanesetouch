/* عمليات إدارية P2/P3 — إيقاف/تفعيل حساب، كل المنتجات، سجل قرارات المراجعة،
   إلغاء/إعادة جدولة حجز. كل إجراء يمر بـRPC خادمية؛ لا نجاح وهمي: الخطأ
   الخادمي يظهر كما هو. الخادم هو الحكم في الصلاحيات، والواجهة تخفي فقط. */
(function (global) {
  "use strict";

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  var PRODUCT_STATUSES = ["draft", "published", "archived", "sold", "pending_review", "rejected"];
  var PRODUCT_STATUS_AR = { draft: "مسودة", published: "منشور", archived: "مؤرشف", sold: "مباع", pending_review: "قيد المراجعة", rejected: "مرفوض" };

  // من يرى زر الإيقاف/التفعيل: الإدارة الرئيسية دائماً، والمشرفة فقط
  // بصلاحية manage_reports وعلى حسابات غير طاقم (الخادم يفرض نفس القاعدة).
  function canToggleUserActive(actor, target) {
    if (!actor || !target || !target.id) return false;
    if (actor.id && actor.id === target.id) return false;
    if (actor.role === "admin") return true;
    if (actor.role !== "moderator") return false;
    var perms = Array.isArray(actor.permissions) ? actor.permissions : [];
    if (perms.indexOf("manage_reports") === -1) return false;
    if (target.role === "admin" || target.role === "moderator") return false;
    if (target.account_type === "moderator") return false;
    return true;
  }

  function userActiveButton(actor, target) {
    if (!canToggleUserActive(actor, target)) return "-";
    var active = target.is_active !== false;
    return '<button type="button" class="adm-user-active px-2 py-1 rounded font-bold ' +
      (active ? "bg-rose-100 text-rose-800" : "bg-emerald-100 text-emerald-800") +
      '" data-uid="' + esc(target.id) + '" data-active="' + (active ? "0" : "1") +
      '" data-name="' + esc(target.full_name || target.email || "") + '">' +
      (active ? "إيقاف الحساب" : "تفعيل الحساب") + "</button>";
  }

  function validateReason(active, reason) {
    var r = String(reason || "").trim();
    if (!active && !r) return "سبب الإيقاف مطلوب (يُسجَّل في سجل التدقيق).";
    if (r.length > 600) return "السبب أطول من 600 حرف.";
    return "";
  }

  // ترجمة أخطاء الخادم المعروفة؛ غير المعروف يظهر كما هو بصدق.
  var ERROR_AR = {
    "not allowed": "غير مصرح لهذا الحساب بتنفيذ هذا الإجراء.",
    "cannot change your own account state": "لا يمكنك تغيير حالة حسابك أنت.",
    "cannot suspend a super admin": "لا يمكن إيقاف حساب الإدارة الرئيسية.",
    "moderators cannot change staff accounts": "المشرفة لا تغيّر حسابات الطاقم.",
    "reason required to suspend an account": "سبب الإيقاف مطلوب.",
    "user not found": "الحساب غير موجود.",
    "booking not found": "الحجز غير موجود.",
    "reason required": "السبب مطلوب ويُسجَّل في سجل الحجز.",
    "new time must be in the future": "الموعد الجديد يجب أن يكون في المستقبل.",
    "new time is the same as current": "الموعد الجديد هو نفسه الموعد الحالي."
  };
  function friendlyError(err) {
    var m = String((err && err.message) || err || "خطأ غير معروف");
    for (var k in ERROR_AR) if (m.indexOf(k) !== -1) return ERROR_AR[k];
    if (m.indexOf("account is already") !== -1) return "الحساب أصلاً في هذه الحالة.";
    if (m.indexOf("booking status does not allow") !== -1) return "حالة الحجز الحالية لا تسمح بهذا الإجراء.";
    if (m.indexOf("Could not find the function") !== -1 || m.indexOf("does not exist") !== -1)
      return "هذه الميزة غير مفعّلة على الخادم بعد (بانتظار تطبيق التحديث بموافقة الإدارة).";
    return m;
  }

  function promptModal(title, fields, submitLabel) {
    return new Promise(function (resolve) {
      var ov = document.createElement("div");
      ov.className = "fixed inset-0 z-[320] bg-black/50 flex items-center justify-center p-4";
      ov.innerHTML = '<form class="bg-white rounded-3xl p-5 w-full max-w-md space-y-3 text-sm" dir="rtl">' +
        '<h3 class="font-extrabold text-base text-[#4A332A]">' + esc(title) + "</h3>" +
        fields.map(function (f) {
          if (f.type === "datetime-local")
            return '<label class="block text-xs font-bold">' + esc(f.label) +
              '<input type="datetime-local" name="' + esc(f.name) + '" required class="mt-1 w-full px-3 py-2 rounded-xl bg-[#FBF7F2] border" /></label>';
          return '<label class="block text-xs font-bold">' + esc(f.label) +
            '<textarea name="' + esc(f.name) + '" maxlength="600" rows="3" class="mt-1 w-full px-3 py-2 rounded-xl bg-[#FBF7F2] border" placeholder="' + esc(f.placeholder || "") + '"></textarea></label>';
        }).join("") +
        '<div class="flex gap-2"><button type="submit" class="flex-1 px-3 py-2 rounded-xl bg-[#4A332A] text-white font-bold">' + esc(submitLabel) +
        '</button><button type="button" data-cancel class="flex-1 px-3 py-2 rounded-xl bg-gray-100 font-bold">إلغاء</button></div></form>';
      document.body.appendChild(ov);
      ov.querySelector("[data-cancel]").onclick = function () { ov.remove(); resolve(null); };
      ov.querySelector("form").onsubmit = function (e) {
        e.preventDefault();
        var fd = new FormData(e.target), out = {};
        fields.forEach(function (f) { out[f.name] = String(fd.get(f.name) || "").trim(); });
        ov.remove(); resolve(out);
      };
    });
  }

  // يربط أزرار إيقاف/تفعيل الحساب داخل حاوية (جدول المستخدمين).
  function attachUserActiveButtons(container, client, toast, rerender) {
    if (!container || container.__admOpsUserBound) return;
    container.__admOpsUserBound = true;
    container.addEventListener("click", async function (ev) {
      var b = ev.target.closest ? ev.target.closest(".adm-user-active") : null;
      if (!b) return;
      var active = b.dataset.active === "1";
      var vals = await promptModal(
        (active ? "تفعيل حساب " : "إيقاف حساب ") + (b.dataset.name || ""),
        [{ name: "reason", label: active ? "سبب التفعيل (اختياري، يُسجَّل في التدقيق)" : "سبب الإيقاف (مطلوب، يُسجَّل في التدقيق)", placeholder: "اكتبي السبب باختصار" }],
        active ? "تأكيد التفعيل" : "تأكيد الإيقاف");
      if (!vals) return;
      var bad = validateReason(active, vals.reason);
      if (bad) return toast(bad, "error");
      b.disabled = true;
      var r = await client.rpc("admin_set_user_active", {
        p_user_id: b.dataset.uid, p_active: active, p_reason: vals.reason || null
      });
      if (r.error) { b.disabled = false; return toast("تعذر التنفيذ: " + friendlyError(r.error), "error"); }
      toast(active ? "تم تفعيل الحساب وسُجّل في التدقيق" : "تم إيقاف الحساب وسُجّل في التدقيق");
      if (rerender) rerender();
    });
  }

  function pagerHtml(total, limit, offset) {
    var from = total ? offset + 1 : 0, to = Math.min(offset + limit, total);
    return '<div class="flex items-center gap-2 text-[11px] mt-2">' +
      '<button type="button" data-page="prev" class="px-2 py-1 rounded bg-[#EFE0C3] font-bold" ' + (offset <= 0 ? "disabled" : "") + ">السابق</button>" +
      "<span>عرض " + from + "–" + to + " من " + total + "</span>" +
      '<button type="button" data-page="next" class="px-2 py-1 rounded bg-[#EFE0C3] font-bold" ' + (offset + limit >= total ? "disabled" : "") + ">التالي</button></div>";
  }

  // تبويب «كل المنتجات»: بحث + فلاتر حالة/متجر/تصنيف + ترقيم صفحات خادمي.
  async function renderAllProducts(body, client, toast) {
    var state = { search: "", status: "", store: "", category: "", limit: 50, offset: 0 };
    body.innerHTML =
      '<h2 class="text-lg font-extrabold text-[#4A332A] mb-2">كل المنتجات</h2>' +
      '<div class="grid sm:grid-cols-2 lg:grid-cols-5 gap-2 mb-2 text-xs">' +
      '<input data-f="search" class="px-3 py-2 rounded-xl bg-white border" placeholder="بحث بالاسم أو الوصف أو المتجر…" />' +
      '<select data-f="status" class="px-3 py-2 rounded-xl bg-white border"><option value="">كل الحالات</option>' +
      PRODUCT_STATUSES.map(function (s) { return '<option value="' + s + '">' + PRODUCT_STATUS_AR[s] + "</option>"; }).join("") + "</select>" +
      '<input data-f="store" class="px-3 py-2 rounded-xl bg-white border" placeholder="المتجر (اسم أو معرّف)" />' +
      '<input data-f="category" class="px-3 py-2 rounded-xl bg-white border" placeholder="التصنيف" />' +
      '<button type="button" data-go class="px-3 py-2 rounded-xl bg-[#4A332A] text-white font-bold">تطبيق الفلاتر</button></div>' +
      '<div data-list>جاري التحميل...</div>';
    var list = body.querySelector("[data-list]");
    async function load() {
      list.textContent = "جاري التحميل...";
      var r = await client.rpc("admin_list_all_products", {
        p_search: state.search || null, p_status: state.status || null,
        p_store: state.store || null, p_category: state.category || null,
        p_limit: state.limit, p_offset: state.offset
      });
      if (r.error) { list.innerHTML = '<p class="text-rose-700 text-xs">تعذر التحميل: ' + esc(friendlyError(r.error)) + "</p>"; return; }
      var rows = (r.data && r.data.rows) || [], total = Number((r.data && r.data.total) || 0);
      list.innerHTML = '<div class="overflow-x-auto"><table class="w-full text-[11px] text-right"><thead><tr class="bg-[#EFE0C3]">' +
        ["المنتج", "المتجر", "التصنيف", "السعر", "الحالة", "المخزون", "رفض سابق", "أُنشئ"].map(function (h) { return '<th class="p-2 whitespace-nowrap">' + h + "</th>"; }).join("") +
        "</tr></thead><tbody>" +
        (rows.map(function (x) {
          return '<tr class="border-t border-[#E8DACA]"><td class="p-2 font-bold">' + esc(x.name || "-") + '</td><td class="p-2">' + esc(x.store || "-") +
            '</td><td class="p-2">' + esc(x.category || "-") + '</td><td class="p-2 whitespace-nowrap">' + esc(String(x.price == null ? "-" : x.price)) + " " + esc(x.currency || "") +
            '</td><td class="p-2">' + esc(PRODUCT_STATUS_AR[x.status] || x.status || "-") + '</td><td class="p-2">' + esc(String(x.stock_quantity == null ? "-" : x.stock_quantity)) +
            '</td><td class="p-2">' + esc(String(x.times_rejected || 0)) + '</td><td class="p-2 whitespace-nowrap">' + esc(x.created_at ? new Date(x.created_at).toLocaleDateString("ar") : "-") + "</td></tr>";
        }).join("") || '<tr><td class="p-3" colspan="8">لا منتجات مطابقة.</td></tr>') +
        "</tbody></table></div>" + pagerHtml(total, state.limit, state.offset);
      list.querySelectorAll("[data-page]").forEach(function (b) {
        b.onclick = function () {
          state.offset = Math.max(0, state.offset + (b.dataset.page === "next" ? state.limit : -state.limit));
          void load();
        };
      });
    }
    body.querySelector("[data-go]").onclick = function () {
      body.querySelectorAll("[data-f]").forEach(function (el) { state[el.dataset.f] = el.value.trim(); });
      state.offset = 0; void load();
    };
    await load();
  }

  // سجل قرارات مراجعة المنتجات: من راجع، القرار، السبب، الوقت.
  async function renderReviewLog(container, client) {
    container.innerHTML = '<h3 class="text-sm font-extrabold text-[#4A332A] mt-5 mb-2">سجل قرارات المراجعة</h3><div data-log>جاري التحميل...</div>';
    var box = container.querySelector("[data-log]");
    var offset = 0, limit = 50;
    async function load() {
      var r = await client.rpc("admin_list_product_review_log", { p_limit: limit, p_offset: offset, p_product_id: null });
      if (r.error) { box.innerHTML = '<p class="text-rose-700 text-xs">تعذر تحميل السجل: ' + esc(friendlyError(r.error)) + "</p>"; return; }
      var rows = (r.data && r.data.rows) || [], total = Number((r.data && r.data.total) || 0);
      box.innerHTML = '<div class="overflow-x-auto"><table class="w-full text-[11px] text-right"><thead><tr class="bg-[#EFE0C3]">' +
        ["الوقت", "المنتج", "المتجر", "القرار", "السبب/الملاحظة", "المراجِعة"].map(function (h) { return '<th class="p-2 whitespace-nowrap">' + h + "</th>"; }).join("") +
        "</tr></thead><tbody>" +
        (rows.map(function (x) {
          return '<tr class="border-t border-[#E8DACA]"><td class="p-2 whitespace-nowrap">' + esc(x.created_at ? new Date(x.created_at).toLocaleString("ar") : "-") +
            '</td><td class="p-2 font-bold">' + esc(x.product_name || "-") + '</td><td class="p-2">' + esc(x.store || "-") +
            '</td><td class="p-2">' + (x.decision === "approved" ? "✅ اعتماد" : "❌ رفض") +
            '</td><td class="p-2">' + esc([x.reason, x.note].filter(Boolean).join(" — ") || "-") +
            '</td><td class="p-2">' + esc(x.reviewer_name || (x.decided_by ? "الإدارة" : "غير مسجلة (قرار قديم)")) + "</td></tr>";
        }).join("") || '<tr><td class="p-3" colspan="6">لا قرارات مراجعة مسجلة بعد.</td></tr>') +
        "</tbody></table></div>" + pagerHtml(total, limit, offset);
      box.querySelectorAll("[data-page]").forEach(function (b) {
        b.onclick = function () { offset = Math.max(0, offset + (b.dataset.page === "next" ? limit : -limit)); void load(); };
      });
    }
    await load();
  }

  // إجراءات الحجز الإدارية: إلغاء/إعادة جدولة فقط لحجز معلّق أو مؤكد
  // (الخادم يفرض نفس الحارس)، وسجل التدخلات متاح دائماً للإدارة.
  function bookingActions(booking) {
    if (!booking || !booking.id) return "-";
    var h = '<button type="button" class="adm-bk-history px-2 py-1 rounded font-bold bg-[#EFE0C3]" data-bid="' + esc(booking.id) + '">السجل</button> ';
    if (booking.status !== "pending" && booking.status !== "confirmed") return h;
    return h +
      '<button type="button" class="adm-bk-reschedule px-2 py-1 rounded font-bold bg-amber-100 text-amber-800" data-bid="' + esc(booking.id) + '" data-num="' + esc(booking.booking_number || "") + '">إعادة جدولة</button> ' +
      '<button type="button" class="adm-bk-cancel px-2 py-1 rounded font-bold bg-rose-100 text-rose-800" data-bid="' + esc(booking.id) + '" data-num="' + esc(booking.booking_number || "") + '">إلغاء إداري</button>';
  }

  function attachBookingButtons(container, client, toast, rerender) {
    if (!container || container.__admOpsBkBound) return;
    container.__admOpsBkBound = true;
    container.addEventListener("click", async function (ev) {
      var b = ev.target.closest ? ev.target.closest(".adm-bk-cancel,.adm-bk-reschedule,.adm-bk-history") : null;
      if (!b) return;
      if (b.classList.contains("adm-bk-history")) {
        var hr = await client.rpc("admin_list_booking_history", { p_booking_id: b.dataset.bid });
        if (hr.error) return toast("تعذر تحميل السجل: " + friendlyError(hr.error), "error");
        var rows = Array.isArray(hr.data) ? hr.data : [];
        var ov = document.createElement("div");
        ov.className = "fixed inset-0 z-[320] bg-black/50 flex items-center justify-center p-4";
        ov.innerHTML = '<div class="bg-white rounded-3xl p-5 w-full max-w-md space-y-2 text-sm" dir="rtl">' +
          '<h3 class="font-extrabold text-base text-[#4A332A]">سجل تدخلات الإدارة على الحجز</h3>' +
          (rows.length ? rows.map(function (x) {
            return '<div class="border-t border-[#E8DACA] py-2 text-xs"><strong>' +
              (x.action === "cancelled" ? "إلغاء إداري" : "إعادة جدولة") + "</strong> — " +
              esc(x.created_at ? new Date(x.created_at).toLocaleString("ar") : "-") +
              "<br>السبب: " + esc(x.reason || "-") +
              (x.action === "rescheduled" ? "<br>من " + esc(x.old_scheduled_at ? new Date(x.old_scheduled_at).toLocaleString("ar") : "-") +
                " إلى " + esc(x.new_scheduled_at ? new Date(x.new_scheduled_at).toLocaleString("ar") : "-") : "") +
              "<br>بواسطة: " + esc(x.actor_name || "الإدارة") + "</div>";
          }).join("") : '<p class="text-xs text-[#735447]">لا تدخلات إدارية مسجلة على هذا الحجز.</p>') +
          '<button type="button" data-close class="w-full px-3 py-2 rounded-xl bg-gray-100 font-bold">إغلاق</button></div>';
        document.body.appendChild(ov);
        ov.querySelector("[data-close]").onclick = function () { ov.remove(); };
        return;
      }
      var cancel = b.classList.contains("adm-bk-cancel");
      var vals = await promptModal(
        (cancel ? "إلغاء الحجز #" : "إعادة جدولة الحجز #") + (b.dataset.num || ""),
        cancel
          ? [{ name: "reason", label: "سبب الإلغاء (مطلوب، يُسجَّل ويصل لمقدم الخدمة)", placeholder: "اكتبي السبب باختصار" }]
          : [{ name: "when", type: "datetime-local", label: "الموعد الجديد" },
             { name: "reason", label: "سبب إعادة الجدولة (مطلوب، يُسجَّل ويصل للطرفين)", placeholder: "اكتبي السبب باختصار" }],
        cancel ? "تأكيد الإلغاء" : "تأكيد إعادة الجدولة");
      if (!vals) return;
      if (!String(vals.reason || "").trim()) return toast("السبب مطلوب ويُسجَّل في سجل الحجز.", "error");
      var r;
      if (cancel) {
        r = await client.rpc("admin_cancel_booking", { p_booking_id: b.dataset.bid, p_reason: vals.reason });
      } else {
        var when = new Date(vals.when);
        if (isNaN(when.getTime()) || when.getTime() <= Date.now())
          return toast("الموعد الجديد يجب أن يكون في المستقبل.", "error");
        r = await client.rpc("admin_reschedule_booking", {
          p_booking_id: b.dataset.bid, p_new_scheduled_at: when.toISOString(), p_reason: vals.reason
        });
      }
      if (r.error) return toast("تعذر التنفيذ: " + friendlyError(r.error), "error");
      toast(cancel ? "أُلغي الحجز وسُجّل وأُشعر الطرفان" : "أُعيدت جدولة الحجز وسُجّل وأُشعر الطرفان");
      if (rerender) rerender();
    });
  }

  var api = {
    esc: esc,
    PRODUCT_STATUSES: PRODUCT_STATUSES,
    PRODUCT_STATUS_AR: PRODUCT_STATUS_AR,
    canToggleUserActive: canToggleUserActive,
    userActiveButton: userActiveButton,
    validateReason: validateReason,
    friendlyError: friendlyError,
    attachUserActiveButtons: attachUserActiveButtons,
    renderAllProducts: renderAllProducts,
    renderReviewLog: renderReviewLog,
    bookingActions: bookingActions,
    attachBookingButtons: attachBookingButtons
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.LamsaAdminOps = api;
})(typeof window !== "undefined" ? window : globalThis);
