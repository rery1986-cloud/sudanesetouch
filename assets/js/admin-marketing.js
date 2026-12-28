/* التسويق P5 — كوبونات حملة + إعلانات داخلية (بث داخل المنصة فقط).
   الإنشاء/التعديل/الإرسال للإدارة الرئيسية خادمياً؛ المشرفة manage_ads
   ترى القوائم فقط. الكوبون غير مربوط بالدفع بعد بصدق: التحقق والاستبدال
   جاهزان خادمياً، وربطهما بإتمام الشراء يحتاج موافقة واختباراً منفصلين.
   لا واتساب ولا SMS ولا خدمة مدفوعة. */
(function (global) {
  "use strict";

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  var AUDIENCES = ["all", "customers", "merchants", "providers"];
  var AUDIENCE_AR = {
    all: "كل المستخدمين", customers: "العملاء",
    merchants: "التجار", providers: "مقدمو الخدمة"
  };
  var COUPON_STATE_AR = {
    active: "فعّال", inactive: "معطّل", scheduled: "مجدول",
    expired: "منتهي", exhausted: "استُنفدت مرات الاستخدام"
  };
  var REASON_AR = {
    ok: "الكوبون صالح", redeemed: "استُبدل الكوبون",
    already_redeemed: "استُبدل سابقاً لنفس الطلب",
    not_found: "الكوبون غير موجود", inactive: "الكوبون معطّل",
    not_started: "الكوبون لم يبدأ بعد", expired: "الكوبون منتهي",
    usage_limit_reached: "استُنفدت مرات استخدام الكوبون",
    per_user_limit_reached: "استخدمتِ هذا الكوبون بالحد الأقصى",
    below_min_order: "قيمة الطلب أقل من الحد الأدنى للكوبون",
    store_mismatch: "الكوبون مخصص لمتجر آخر",
    category_mismatch: "الكوبون مخصص لتصنيف آخر",
    currency_mismatch: "عملة الكوبون مختلفة عن عملة الطلب",
    invalid_amount: "قيمة طلب غير صالحة"
  };

  function discountAmount(coupon, amount) {
    var a = Number(amount) || 0;
    if (!coupon || a <= 0) return 0;
    if (coupon.discount_type === "percent")
      return Math.round(a * Number(coupon.discount_value) ) / 100;
    return Math.min(Number(coupon.discount_value) || 0, a);
  }

  function couponState(coupon, nowMs) {
    if (!coupon) return "inactive";
    if (coupon.state) return coupon.state;
    var now = nowMs == null ? Date.now() : nowMs;
    if (!coupon.is_active) return "inactive";
    if (coupon.starts_at && new Date(coupon.starts_at).getTime() > now) return "scheduled";
    if (coupon.ends_at && new Date(coupon.ends_at).getTime() < now) return "expired";
    if (coupon.usage_limit != null && Number(coupon.used_count || 0) >= Number(coupon.usage_limit)) return "exhausted";
    return "active";
  }

  // تحقق واجهة يطابق الخادم؛ الخادم هو الحكم النهائي دائماً.
  function validateCouponInput(input) {
    input = input || {};
    var code = String(input.code || "").trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,40}$/.test(code)) return "الكود 3–40 حرفاً من A-Z و0-9 و_ و- فقط.";
    if (input.discount_type !== "percent" && input.discount_type !== "fixed") return "نوع الخصم غير صالح.";
    var v = Number(input.discount_value);
    if (!(v > 0)) return "قيمة الخصم يجب أن تكون أكبر من صفر.";
    if (input.discount_type === "percent" && v > 100) return "خصم النسبة لا يتجاوز 100%.";
    if (input.discount_type === "fixed" && !String(input.currency || "").trim())
      return "الخصم الثابت يحتاج عملة (مثال SDG أو SAR).";
    if (Number(input.min_order_amount || 0) < 0) return "الحد الأدنى للطلب لا يكون سالباً.";
    if (input.usage_limit != null && input.usage_limit !== "" && !(Number(input.usage_limit) > 0))
      return "حد الاستخدام الكلي يجب أن يكون أكبر من صفر أو فارغاً (بلا حد).";
    if (!(Number(input.per_user_limit || 1) > 0)) return "حد الاستخدام لكل مستخدمة يجب أن يكون أكبر من صفر.";
    if (input.starts_at && input.ends_at &&
        new Date(input.ends_at).getTime() <= new Date(input.starts_at).getTime())
      return "تاريخ الانتهاء يجب أن يكون بعد تاريخ البدء.";
    return "";
  }

  function validateAnnouncementInput(input) {
    input = input || {};
    var title = String(input.title || "").trim(), body = String(input.body || "").trim();
    if (title.length < 3 || title.length > 160) return "العنوان بين 3 و160 حرفاً.";
    if (body.length < 3 || body.length > 2000) return "النص بين 3 و2000 حرف.";
    if (AUDIENCES.indexOf(input.audience) === -1) return "جمهور غير صالح.";
    return "";
  }

  function friendlyError(err) {
    var m = String((err && err.message) || err || "خطأ غير معروف");
    if (m.indexOf("not allowed") !== -1) return "غير مصرح: إنشاء الكوبونات والإعلانات وإرسالها للإدارة الرئيسية فقط.";
    if (m.indexOf("already exists") !== -1) return "كود الكوبون موجود أصلاً.";
    if (m.indexOf("already redeemed; deactivate") !== -1) return "الكوبون استُخدم فعلاً؛ عطّليه بدل حذفه حتى يبقى سجل الاستخدام.";
    if (m.indexOf("already sent") !== -1) return "الإعلان أُرسل أصلاً ولا يُرسل مرتين.";
    if (m.indexOf("coupon not found") !== -1) return "الكوبون غير موجود.";
    if (m.indexOf("store not found") !== -1) return "المتجر المحدد غير موجود.";
    if (isMissingRpc(err)) return "هذه الميزة غير مفعّلة على الخادم بعد (بانتظار تطبيق التحديث بموافقة الإدارة).";
    return m;
  }

  function isMissingRpc(err) {
    var m = String((err && err.message) || err || "");
    return m.indexOf("Could not find the function") !== -1 ||
      (m.indexOf("function") !== -1 && m.indexOf("does not exist") !== -1) ||
      m.indexOf("PGRST202") !== -1;
  }

  function field(label, inner) {
    return '<label class="block font-bold">' + esc(label) + inner + "</label>";
  }
  var inputCls = ' class="mt-1 w-full px-2 py-2 rounded-xl border bg-white"';

  async function renderCoupons(body, client, toast, isAdmin) {
    body.innerHTML = '<p class="text-xs text-[#735447]">جاري تحميل كوبونات الحملات...</p>';
    var editing = null;

    async function load() {
      var r = await client.rpc("admin_list_campaign_coupons");
      if (r.error) {
        body.innerHTML = '<p class="text-rose-700 text-xs">تعذر التحميل: ' + esc(friendlyError(r.error)) + "</p>";
        return;
      }
      var rows = Array.isArray(r.data) ? r.data : [];
      var form = isAdmin
        ? '<form data-coupon-form class="p-4 rounded-2xl bg-white border border-[#E8DACA] space-y-3">' +
          '<h3 class="text-sm font-extrabold text-[#4A332A]">' + (editing ? "تعديل كوبون " + esc(editing.code) : "كوبون حملة جديد") + "</h3>" +
          '<div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">' +
          field("الكود (A-Z 0-9 _ -)", '<input name="code"' + inputCls + ' maxlength="40" required placeholder="WELCOME10" value="' + esc(editing ? editing.code : "") + '" />') +
          field("عنوان الحملة", '<input name="title"' + inputCls + ' maxlength="160" value="' + esc(editing ? editing.title || "" : "") + '" />') +
          field("نوع الخصم", '<select name="discount_type"' + inputCls + '><option value="percent"' + (editing && editing.discount_type === "percent" ? " selected" : "") + '>نسبة %</option><option value="fixed"' + (editing && editing.discount_type === "fixed" ? " selected" : "") + ">مبلغ ثابت</option></select>") +
          field("قيمة الخصم", '<input name="discount_value" type="number" min="0" step="any" required' + inputCls + ' value="' + esc(editing ? editing.discount_value : "") + '" />') +
          field("العملة (لازمة للثابت)", '<input name="currency"' + inputCls + ' maxlength="8" placeholder="SDG" value="' + esc(editing ? editing.currency || "" : "") + '" />') +
          field("الحد الأدنى للطلب", '<input name="min_order_amount" type="number" min="0" step="any"' + inputCls + ' value="' + esc(editing ? editing.min_order_amount : 0) + '" />') +
          field("معرّف متجر محدد (اختياري)", '<input name="store_id"' + inputCls + ' placeholder="اتركيه فارغاً لكل المتاجر" value="' + esc(editing ? editing.store_id || "" : "") + '" />') +
          field("تصنيف محدد (اختياري)", '<input name="category"' + inputCls + ' value="' + esc(editing ? editing.category || "" : "") + '" />') +
          field("يبدأ", '<input name="starts_at" type="datetime-local"' + inputCls + " />") +
          field("ينتهي", '<input name="ends_at" type="datetime-local"' + inputCls + " />") +
          field("حد الاستخدام الكلي (فارغ=بلا حد)", '<input name="usage_limit" type="number" min="1" step="1"' + inputCls + ' value="' + esc(editing && editing.usage_limit != null ? editing.usage_limit : "") + '" />') +
          field("حد لكل مستخدمة", '<input name="per_user_limit" type="number" min="1" step="1"' + inputCls + ' value="' + esc(editing ? editing.per_user_limit : 1) + '" />') +
          "</div>" +
          '<label class="flex items-center gap-2 font-bold"><input name="is_active" type="checkbox"' +
          (!editing || editing.is_active ? " checked" : "") + ' /> فعّال</label>' +
          '<div class="flex gap-2"><button type="submit" class="px-4 py-2 rounded-xl bg-[#4A332A] text-white font-bold">' +
          (editing ? "حفظ التعديل" : "إنشاء الكوبون") + "</button>" +
          (editing ? '<button type="button" data-cancel-edit class="px-4 py-2 rounded-xl bg-gray-100 font-bold">إلغاء التعديل</button>' : "") +
          "</div></form>"
        : '<p class="p-3 rounded-2xl bg-[#FFF8E7] border border-[#C89D54]/40 font-bold">عرض فقط: إنشاء الكوبونات وتعديلها للإدارة الرئيسية.</p>';

      body.innerHTML = '<div class="space-y-3 text-xs">' +
        '<p class="p-3 rounded-2xl bg-[#FBF7F2] border border-[#E8DACA]">🎟️ كوبونات الحملات منفصلة عن أكواد خصم ما بعد الحجز الحالية. ' +
        "<strong>بصدق: الكوبون غير مربوط بإتمام الشراء بعد</strong> — التحقق والاستبدال جاهزان ومختبَران على الخادم، " +
        "وربطهما بالدفع خطوة لاحقة بموافقة رؤي حتى لا يتغيّر ما تدفعه العميلة دون اختبار كامل.</p>" +
        form +
        (rows.length
          ? '<div class="overflow-x-auto"><table class="w-full text-[11px] text-right"><thead><tr class="bg-[#EFE0C3]">' +
            ["الكود", "الحملة", "الخصم", "الحد الأدنى", "النطاق", "الصلاحية", "الاستخدام", "إجمالي الخصم الممنوح", "الحالة", "إجراء"]
              .map(function (h) { return '<th class="p-2 whitespace-nowrap">' + h + "</th>"; }).join("") +
            "</tr></thead><tbody>" +
            rows.map(function (x) {
              var st = couponState(x);
              return '<tr class="border-t border-[#E8DACA]" data-coupon="' + esc(x.id) + '">' +
                '<td class="p-2 font-extrabold" dir="ltr">' + esc(x.code) + "</td>" +
                '<td class="p-2">' + esc(x.title || "-") + "</td>" +
                '<td class="p-2 whitespace-nowrap">' + esc(String(x.discount_value)) + (x.discount_type === "percent" ? "%" : " " + esc(x.currency || "")) + "</td>" +
                '<td class="p-2">' + esc(String(x.min_order_amount)) + "</td>" +
                '<td class="p-2">' + esc(x.store_name || (x.store_id ? "متجر محدد" : "كل المتاجر")) + (x.category ? " · " + esc(x.category) : "") + "</td>" +
                '<td class="p-2 whitespace-nowrap">' + esc(x.starts_at ? new Date(x.starts_at).toLocaleDateString("ar") : "-") + " ← " +
                esc(x.ends_at ? new Date(x.ends_at).toLocaleDateString("ar") : "بلا نهاية") + "</td>" +
                '<td class="p-2 whitespace-nowrap">' + esc(String(x.used_count)) + " / " + esc(x.usage_limit == null ? "∞" : String(x.usage_limit)) +
                " (لكل مستخدمة " + esc(String(x.per_user_limit)) + ")</td>" +
                '<td class="p-2">' + esc(String(x.total_discount_given == null ? 0 : x.total_discount_given)) + "</td>" +
                '<td class="p-2 font-bold">' + esc(COUPON_STATE_AR[st] || st) + "</td>" +
                '<td class="p-2 whitespace-nowrap">' + (isAdmin
                  ? '<button type="button" data-edit class="px-2 py-1 rounded bg-[#EFE0C3] font-bold">تعديل</button> ' +
                    '<button type="button" data-toggle class="px-2 py-1 rounded bg-amber-100 font-bold">' + (x.is_active ? "تعطيل" : "تفعيل") + "</button> " +
                    '<button type="button" data-delete class="px-2 py-1 rounded bg-rose-100 text-rose-800 font-bold">حذف</button>'
                  : "-") + "</td></tr>";
            }).join("") + "</tbody></table></div>"
          : '<p class="text-[#735447]">لا كوبونات حملات بعد.</p>') +
        "</div>";

      var formEl = body.querySelector("[data-coupon-form]");
      if (formEl) {
        var cancel = formEl.querySelector("[data-cancel-edit]");
        if (cancel) cancel.onclick = function () { editing = null; void load(); };
        formEl.onsubmit = async function (ev) {
          ev.preventDefault();
          var fd = new FormData(formEl);
          var input = {
            code: String(fd.get("code") || ""), title: String(fd.get("title") || ""),
            discount_type: String(fd.get("discount_type") || ""),
            discount_value: Number(fd.get("discount_value")),
            currency: String(fd.get("currency") || ""),
            min_order_amount: Number(fd.get("min_order_amount") || 0),
            store_id: String(fd.get("store_id") || "").trim() || null,
            category: String(fd.get("category") || ""),
            starts_at: fd.get("starts_at") ? new Date(fd.get("starts_at")).toISOString() : null,
            ends_at: fd.get("ends_at") ? new Date(fd.get("ends_at")).toISOString() : null,
            usage_limit: fd.get("usage_limit") ? Number(fd.get("usage_limit")) : null,
            per_user_limit: Number(fd.get("per_user_limit") || 1),
            is_active: !!fd.get("is_active")
          };
          var bad = validateCouponInput(input);
          if (bad) return toast(bad, "error");
          var r2 = await client.rpc("admin_upsert_campaign_coupon", {
            p_id: editing ? editing.id : null, p_code: input.code, p_title: input.title || null,
            p_discount_type: input.discount_type, p_discount_value: input.discount_value,
            p_currency: input.currency || null, p_min_order_amount: input.min_order_amount,
            p_store_id: input.store_id, p_category: input.category || null,
            p_starts_at: input.starts_at, p_ends_at: input.ends_at,
            p_usage_limit: input.usage_limit, p_per_user_limit: input.per_user_limit,
            p_is_active: input.is_active
          });
          if (r2.error) return toast("تعذر الحفظ: " + friendlyError(r2.error), "error");
          toast(editing ? "حُفظ تعديل الكوبون" : "أُنشئ كوبون الحملة");
          editing = null; void load();
        };
      }

      body.querySelectorAll("[data-coupon]").forEach(function (tr) {
        var row = rows.filter(function (x) { return x.id === tr.dataset.coupon; })[0];
        var editBtn = tr.querySelector("[data-edit]");
        if (editBtn) editBtn.onclick = function () { editing = row; void load(); };
        var toggleBtn = tr.querySelector("[data-toggle]");
        if (toggleBtn) toggleBtn.onclick = async function () {
          var r3 = await client.rpc("admin_set_campaign_coupon_active", { p_id: row.id, p_active: !row.is_active });
          if (r3.error) return toast("تعذر التنفيذ: " + friendlyError(r3.error), "error");
          toast(row.is_active ? "عُطّل الكوبون" : "فُعّل الكوبون"); void load();
        };
        var delBtn = tr.querySelector("[data-delete]");
        if (delBtn) delBtn.onclick = async function () {
          if (!global.confirm("حذف كوبون " + row.code + " نهائياً؟ الكوبون المستخدم لا يُحذف، يُعطّل فقط.")) return;
          var r4 = await client.rpc("admin_delete_campaign_coupon", { p_id: row.id });
          if (r4.error) return toast("تعذر الحذف: " + friendlyError(r4.error), "error");
          toast("حُذف الكوبون"); void load();
        };
      });
    }
    await load();
    return { ok: true };
  }

  async function renderAnnouncements(body, client, toast, isAdmin) {
    body.innerHTML = '<p class="text-xs text-[#735447]">جاري تحميل الإعلانات الداخلية...</p>';

    async function load() {
      var r = await client.rpc("admin_list_announcements");
      if (r.error) {
        body.innerHTML = '<p class="text-rose-700 text-xs">تعذر التحميل: ' + esc(friendlyError(r.error)) + "</p>";
        return;
      }
      var rows = Array.isArray(r.data) ? r.data : [];
      var form = isAdmin
        ? '<form data-ann-form class="p-4 rounded-2xl bg-white border border-[#E8DACA] space-y-3">' +
          '<h3 class="text-sm font-extrabold text-[#4A332A]">إعلان داخلي جديد</h3>' +
          field("العنوان", '<input name="title"' + inputCls + ' maxlength="160" required />') +
          field("النص", '<textarea name="body" rows="4" maxlength="2000" required' + inputCls + "></textarea>") +
          field("الجمهور", '<select name="audience"' + inputCls + ">" +
            AUDIENCES.map(function (a) { return '<option value="' + a + '">' + AUDIENCE_AR[a] + "</option>"; }).join("") + "</select>") +
          '<p class="text-[11px] text-[#735447]">يصل كإشعار خاص داخل حساب كل مستلمة فقط — لا يُنشر علناً ولا تظهر أسماء المستلمات. ' +
          "لا تذكري أسماء مقدمات قسم النساء في النص (خصوصية النساء). لا واتساب ولا SMS.</p>" +
          '<div class="flex gap-2"><button type="submit" data-send="1" class="px-4 py-2 rounded-xl bg-[#4A332A] text-white font-bold">إرسال الآن داخل المنصة</button>' +
          '<button type="submit" data-send="0" class="px-4 py-2 rounded-xl bg-[#EFE0C3] font-bold">حفظ مسودة</button></div></form>'
        : '<p class="p-3 rounded-2xl bg-[#FFF8E7] border border-[#C89D54]/40 font-bold">عرض فقط: إنشاء الإعلانات وإرسالها للإدارة الرئيسية.</p>';

      body.innerHTML = '<div class="space-y-3 text-xs">' + form +
        (rows.length
          ? '<div class="space-y-2">' + rows.map(function (x) {
              return '<article class="p-4 rounded-2xl bg-white border border-[#E8DACA] space-y-1" data-ann="' + esc(x.id) + '">' +
                '<div class="flex flex-wrap items-center justify-between gap-2"><strong class="text-sm text-[#4A332A]">' + esc(x.title) + "</strong>" +
                '<span class="px-2 py-1 rounded-full font-bold ' + (x.status === "sent" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900") + '">' +
                (x.status === "sent" ? "أُرسل إلى " + esc(String(x.recipient_count)) + " حساب" : "مسودة") + "</span></div>" +
                '<p class="whitespace-pre-wrap break-words">' + esc(x.body) + "</p>" +
                '<p class="text-[#735447]">الجمهور: ' + esc(AUDIENCE_AR[x.audience] || x.audience) +
                " · أُنشئ " + esc(x.created_at ? new Date(x.created_at).toLocaleString("ar") : "-") +
                (x.sent_at ? " · أُرسل " + esc(new Date(x.sent_at).toLocaleString("ar")) : "") +
                " · بواسطة " + esc(x.created_by_name || "الإدارة") + "</p>" +
                (isAdmin && x.status === "draft"
                  ? '<button type="button" data-send-draft class="px-3 py-1.5 rounded-xl bg-[#4A332A] text-white font-bold">إرسال المسودة الآن</button>' : "") +
                "</article>";
            }).join("") + "</div>"
          : '<p class="text-[#735447]">لا إعلانات داخلية بعد.</p>') +
        "</div>";

      var formEl = body.querySelector("[data-ann-form]");
      if (formEl) {
        var sendNow = true;
        formEl.querySelectorAll("[data-send]").forEach(function (b) {
          b.onclick = function () { sendNow = b.dataset.send === "1"; };
        });
        formEl.onsubmit = async function (ev) {
          ev.preventDefault();
          var fd = new FormData(formEl);
          var input = { title: String(fd.get("title") || ""), body: String(fd.get("body") || ""),
                        audience: String(fd.get("audience") || "") };
          var bad = validateAnnouncementInput(input);
          if (bad) return toast(bad, "error");
          if (sendNow && !global.confirm("إرسال الإعلان داخل المنصة إلى «" + AUDIENCE_AR[input.audience] + "» الآن؟ لا يمكن التراجع بعد الإرسال.")) return;
          var r2 = await client.rpc("admin_create_announcement", {
            p_title: input.title, p_body: input.body,
            p_audience: input.audience, p_send: sendNow
          });
          if (r2.error) return toast("تعذر التنفيذ: " + friendlyError(r2.error), "error");
          toast(sendNow
            ? "أُرسل الإعلان داخل المنصة إلى " + String((r2.data && r2.data.recipient_count) || 0) + " حساب"
            : "حُفظت المسودة");
          void load();
        };
      }
      body.querySelectorAll("[data-ann]").forEach(function (card) {
        var btn = card.querySelector("[data-send-draft]");
        if (!btn) return;
        btn.onclick = async function () {
          if (!global.confirm("إرسال هذه المسودة الآن داخل المنصة؟")) return;
          var r3 = await client.rpc("admin_send_announcement", { p_id: card.dataset.ann });
          if (r3.error) return toast("تعذر الإرسال: " + friendlyError(r3.error), "error");
          toast("أُرسل الإعلان إلى " + String((r3.data && r3.data.recipient_count) || 0) + " حساب");
          void load();
        };
      });
    }
    await load();
    return { ok: true };
  }

  var api = {
    esc: esc, AUDIENCES: AUDIENCES, AUDIENCE_AR: AUDIENCE_AR,
    COUPON_STATE_AR: COUPON_STATE_AR, REASON_AR: REASON_AR,
    discountAmount: discountAmount, couponState: couponState,
    validateCouponInput: validateCouponInput,
    validateAnnouncementInput: validateAnnouncementInput,
    friendlyError: friendlyError, isMissingRpc: isMissingRpc,
    renderCoupons: renderCoupons, renderAnnouncements: renderAnnouncements
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.LamsaAdminMarketing = api;
})(typeof window !== "undefined" ? window : globalThis);
