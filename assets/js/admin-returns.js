/* المرتجعات — وحدة مستقلة (قسم إداري + زر للعميل + لوحة للتاجر).
   كل القراءة والكتابة عبر دوال خادم تتحقق من الدور: لا وصول مباشر للجدول،
   ولا أرقام هواتف ولا بريد في أي شاشة. الاسترداد يُسجَّل يدوياً برقم مرجعي. */
(function (global) {
  "use strict";

  var ST = {
    requested: { ar: "جديدة", cls: "bg-rose-100 text-rose-800" },
    merchant_approved: { ar: "موافقة التاجر", cls: "bg-emerald-100 text-emerald-800" },
    merchant_rejected: { ar: "رفض التاجر", cls: "bg-stone-200 text-stone-700" },
    admin_approved: { ar: "موافقة الإدارة", cls: "bg-emerald-100 text-emerald-800" },
    admin_rejected: { ar: "رفض الإدارة", cls: "bg-stone-200 text-stone-700" },
    refunded: { ar: "مستردة", cls: "bg-blue-100 text-blue-900" },
    closed: { ar: "مغلقة", cls: "bg-stone-200 text-stone-700" },
    cancelled: { ar: "ملغاة", cls: "bg-stone-200 text-stone-700" }
  };
  var REASON = {
    size: "المقاس غير مناسب",
    damaged: "وصل مكسور أو تالف",
    wrong_item: "المنتج مختلف عن المطلوب",
    not_as_described: "مختلف عن الوصف",
    not_received: "لم يصل الطلب",
    other: "سبب آخر"
  };
  var ACTIONS = {
    requested: "طلب العميل الإرجاع",
    merchant_approved: "وافق التاجر",
    merchant_rejected: "رفض التاجر",
    admin_approved: "وافقت الإدارة",
    admin_rejected: "رفضت الإدارة",
    refund_recorded: "سُجّل الاسترداد",
    cancelled_by_customer: "ألغى العميل الطلب",
    escalated_to_admin: "حُوّل إلى الإدارة",
    auto_escalated: "تحويل تلقائي بعد سكوت التاجر"
  };
  var RETURN_DAYS = 7;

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
  function money(v, cur) { return (Number(v) || 0).toLocaleString("ar-EG") + " " + esc(cur || ""); }
  function isMissing(err) {
    var m = String((err && (err.message || err.code)) || "");
    return /PGRST202|does not exist|schema cache|42883/i.test(m);
  }
  function badge(status) {
    var s = ST[status] || { ar: status || "—", cls: "bg-stone-200 text-stone-700" };
    return '<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ' + s.cls + '">' + esc(s.ar) + "</span>";
  }
  function toastOf(t) { return typeof t === "function" ? t : function () {}; }

  /* ======================= قسم الإدارة ======================= */

  function render(body, client, toast, isAdmin) {
    var say = toastOf(toast);
    if (!isAdmin) {
      body.innerHTML = '<p class="p-4 rounded-2xl bg-[#FFF8E7] border border-[#C89D54]/40 text-xs font-bold">هذا القسم للإدارة الرئيسية فقط.</p>';
      return Promise.resolve({ ok: false });
    }
    var state = { rows: null, err: "", status: "", q: "", detail: null, busy: false };

    function load() {
      return Promise.resolve(client.rpc("admin_list_returns", { p_status: state.status || null, p_search: state.q || null, p_limit: 200 }))
        .then(function (r) {
          if (r && r.error) {
            state.err = isMissing(r.error)
              ? "هذا القسم يحتاج تطبيق تحديث قاعدة البيانات أولاً (جداول المرتجعات ودوالها)."
              : "تعذر تحميل المرتجعات: " + (r.error.message || "");
            state.rows = [];
          } else {
            state.err = "";
            state.rows = Array.isArray(r && r.data) ? r.data : [];
          }
          paint();
        }, function () { state.err = "تعذر تحميل المرتجعات."; state.rows = []; paint(); });
    }

    function kpis() {
      var rows = state.rows || [];
      var count = function (s) { return rows.filter(function (x) { return x.status === s; }).length; };
      var open = rows.filter(function (x) { return ["requested", "merchant_approved", "admin_approved"].indexOf(x.status) !== -1; }).length;
      var overdue = rows.filter(function (x) { return x.is_overdue; }).length;
      var refunded = rows.filter(function (x) { return x.status === "refunded"; }).length;
      var box = function (n, label) {
        return '<div class="p-2 rounded-2xl bg-white border border-[#E8DACA] text-center"><div class="text-lg font-extrabold text-[#4A332A]">' + n +
          '</div><div class="text-[10px] text-[#735447]">' + label + "</div></div>";
      };
      return '<div class="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">' +
        box(open, "مفتوحة") + box(count("requested"), "بانتظار التاجر") + box(overdue, "تأخرت عن ٣ أيام") + box(refunded, "مستردة") + "</div>";
    }

    function chips() {
      var list = [["", "الكل"], ["requested", "جديدة"], ["merchant_approved", "موافقة التاجر"], ["merchant_rejected", "رفض التاجر"],
        ["admin_approved", "موافقة الإدارة"], ["refunded", "مستردة"], ["cancelled", "ملغاة"]];
      return '<div class="flex flex-wrap gap-2 mb-3">' + list.map(function (x) {
        var on = (state.status || "") === x[0];
        return '<button type="button" data-rt-filter="' + x[0] + '" class="text-[11px] font-extrabold px-3 py-1.5 rounded-full border ' +
          (on ? "bg-[#4A332A] text-[#FBF7F2] border-[#4A332A]" : "bg-white text-[#735447] border-[#E8DACA]") + '">' + x[1] + "</button>";
      }).join("") + "</div>";
    }

    function listHtml() {
      if (state.rows === null) return '<p class="text-[11px] text-[#735447]">جاري التحميل…</p>';
      if (state.err) return '<p class="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-[11px] font-bold text-rose-800">' + esc(state.err) + "</p>";
      if (!state.rows.length) return '<p class="p-4 rounded-2xl bg-white border border-[#E8DACA] text-[11px] text-[#735447]">لا طلبات إرجاع مطابقة.</p>';
      return state.rows.map(function (x) {
        return '<article class="p-3 rounded-2xl bg-white border border-[#E8DACA] cursor-pointer mb-2" data-rt-open="' + esc(x.id) + '">' +
          '<div class="flex flex-wrap items-center justify-between gap-2">' +
          '<span class="text-xs font-extrabold text-[#4A332A]">#' + esc(x.sale_number) + " · " + esc(REASON[x.reason_code] || x.reason_code) + "</span>" +
          badge(x.status) + "</div>" +
          '<div class="text-[10px] text-[#735447] mt-1">🏪 ' + esc(x.store_name || "متجر") +
          (x.customer_name ? " · العميل: " + esc(x.customer_name) : "") + " · " + esc(dt(x.requested_at)) + "</div>" +
          (x.reason_note ? '<div class="text-[11px] text-[#4A332A] mt-1">' + esc(x.reason_note) + "</div>" : "") +
          '<div class="flex flex-wrap items-center gap-2 mt-2">' +
          '<span class="text-[12px] font-extrabold text-[#6D1A36]">' + money(x.amount, x.currency) + "</span>" +
          (x.is_overdue ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-900">تأخر رد التاجر</span>' : "") +
          (x.refund_reference ? '<span class="text-[10px] text-[#735447]">مرجع: ' + esc(x.refund_reference) + "</span>" : "") +
          "</div></article>";
      }).join("");
    }

    function detailHtml() {
      var d = state.detail;
      if (!d) return "";
      var r = d.return || {};
      var head = '<div class="flex flex-wrap items-center justify-between gap-2 mb-2">' +
        '<button type="button" data-rt-back class="px-3 py-1.5 rounded-xl bg-[#EFE0C3] text-[11px] font-bold">← كل المرتجعات</button>' +
        "<span class=\"text-xs font-extrabold text-[#4A332A]\">#" + esc(r.sale_number) + "</span></div>";
      var info = '<div class="p-3 rounded-2xl bg-white border border-[#E8DACA] text-[11px] space-y-1">' +
        row("التاجر", esc(r.store_name || "—")) + row("العميل", esc(r.customer_name || "—")) +
        row("المبلغ", money(r.amount, r.currency)) + row("تاريخ الشراء", esc(dt(r.sale_at))) +
        row("السبب", esc(REASON[r.reason_code] || r.reason_code || "—")) +
        (r.reason_note ? row("ملاحظة العميل", esc(r.reason_note)) : "") +
        row("الحالة", badge(r.status)) + "</div>";
      var photos = (r.photo_urls && r.photo_urls.length)
        ? '<div class="flex gap-2 mt-2">' + r.photo_urls.map(function (u) {
            return '<a href="' + esc(u) + '" target="_blank" rel="noopener" class="block w-16 h-16 rounded-xl overflow-hidden border border-[#E8DACA]"><img src="' + esc(u) + '" alt="صورة من العميل" class="w-full h-full object-cover" /></a>';
          }).join("") + "</div>"
        : "";
      var items = (d.items && d.items.length)
        ? '<div class="p-3 rounded-2xl bg-white border border-[#E8DACA] mt-2"><div class="text-[11px] font-extrabold text-[#4A332A] mb-1">منتجات الطلب</div>' +
          d.items.map(function (i) {
            return '<div class="flex justify-between text-[11px] py-1 border-t border-[#E8DACA]"><span>' + esc(i.description || "منتج") +
              " ×" + esc(i.quantity) + "</span><span>" + money(i.line_total, r.currency) + "</span></div>";
          }).join("") + "</div>" : "";
      var timeline = '<div class="p-3 rounded-2xl bg-white border border-[#E8DACA] mt-2"><div class="text-[11px] font-extrabold text-[#4A332A] mb-1">المسار</div>' +
        (d.events || []).map(function (e) {
          return '<div class="text-[11px] py-1 border-t border-[#E8DACA]"><b>' + esc(ACTIONS[e.action] || e.action) + "</b> · " + esc(dt(e.created_at)) +
            (e.note ? '<div class="text-[10px] text-[#735447]">' + esc(e.note) + "</div>" : "") + "</div>";
        }).join("") + "</div>";

      var acts = [];
      var closed = ["refunded", "closed", "cancelled", "admin_rejected"].indexOf(r.status) !== -1;
      if (!closed) {
        acts.push('<button type="button" data-rt-act="approve" class="px-3 py-1.5 rounded-xl bg-[#4A332A] text-[#FBF7F2] text-[11px] font-extrabold">موافقة الإدارة</button>');
        acts.push('<button type="button" data-rt-act="reject" class="px-3 py-1.5 rounded-xl bg-white border border-[#4A332A] text-[11px] font-extrabold">رفض بسبب</button>');
        if (r.status === "requested") acts.push('<button type="button" data-rt-act="escalate" class="px-3 py-1.5 rounded-xl bg-white border border-[#E8DACA] text-[11px] font-bold text-[#735447]">تحويل إليّ</button>');
      }
      if (["merchant_approved", "admin_approved"].indexOf(r.status) !== -1) {
        acts.push('<button type="button" data-rt-act="refund" class="px-3 py-1.5 rounded-xl bg-[#6D1A36] text-white text-[11px] font-extrabold">تسجيل «تم الاسترداد»</button>');
      }
      var refundBox = (r.refund_reference || r.refunded_at)
        ? '<div class="p-3 rounded-2xl bg-white border border-[#E8DACA] mt-2 text-[11px]">' + row("طريقة الاسترداد", esc(r.refund_method || "—")) +
          row("الرقم المرجعي", esc(r.refund_reference || "—")) + row("تاريخ التنفيذ", esc(dt(r.refunded_at))) + "</div>" : "";
      var note = '<p class="text-[10px] text-[#735447] bg-[#FFF8E7] border border-[#E8DACA] rounded-xl p-2 mt-2">لا تُحرَّك أموال من المنصة: تسجيل الاسترداد هنا يعني أنه تمّ فعلاً بين التاجر والعميل.</p>';

      return head + info + photos + items + timeline + refundBox +
        '<div class="flex flex-wrap gap-2 mt-2">' + acts.join("") + "</div>" + note;
    }

    function row(k, v) {
      return '<div class="flex justify-between gap-3 py-1 border-t border-[#E8DACA]"><span class="text-[#735447]">' + k + "</span><strong class=\"text-right\">" + v + "</strong></div>";
    }

    function paint() {
      var wrap = document.createElement("div");
      if (state.detail) wrap.innerHTML = detailHtml();
      else wrap.innerHTML = kpis() + chips() +
        '<input id="rtSearch" type="search" placeholder="ابحث برقم الطلب أو المتجر أو العميل" value="' + esc(state.q) + '" class="w-full mb-2 px-3 py-2 rounded-xl border border-[#E8DACA] bg-white text-xs" />' +
        '<div id="rtList">' + listHtml() + "</div>";
      body.replaceChildren(wrap);
      bind();
    }

    function openDetail(id) {
      return Promise.resolve(client.rpc("admin_return_detail", { p_id: id })).then(function (r) {
        if (r && r.error) { say("تعذر تحميل الطلب: " + (r.error.message || ""), "error"); return; }
        state.detail = r && r.data ? r.data : null;
        paint();
      });
    }

    function act(kind) {
      var r = state.detail && state.detail.return;
      if (!r || state.busy) return;
      var note = null, method = null, ref = null, fn = null, args = null;
      if (kind === "approve") {
        note = global.prompt("ملاحظة للعميل والتاجر (اختياري):", "");
        if (note === null) return;
        fn = "admin_decide_return"; args = { p_id: r.id, p_approve: true, p_note: note || null };
      } else if (kind === "reject") {
        note = global.prompt("سبب الرفض (مطلوب):", "");
        if (note === null) return;
        if (!String(note).trim()) return say("سبب الرفض مطلوب", "error");
        fn = "admin_decide_return"; args = { p_id: r.id, p_approve: false, p_note: note };
      } else if (kind === "escalate") {
        note = global.prompt("سبب التحويل إليك (اختياري):", "");
        if (note === null) return;
        fn = "admin_escalate_return"; args = { p_id: r.id, p_note: note || null };
      } else if (kind === "refund") {
        method = global.prompt("طريقة الاسترداد (تحويل بنكي / نقداً / محفظة):", "تحويل بنكي");
        if (method === null) return;
        if (!String(method).trim()) return say("طريقة الاسترداد مطلوبة", "error");
        ref = global.prompt("الرقم المرجعي للاسترداد (اختياري):", "");
        if (ref === null) return;
        if (!global.confirm("تسجيل أن الاسترداد تمّ فعلاً؟ لا يمكن التراجع عن هذه الخطوة.")) return;
        fn = "admin_record_refund"; args = { p_id: r.id, p_method: method, p_reference: ref || null, p_note: null };
      }
      state.busy = true;
      Promise.resolve(client.rpc(fn, args)).then(function (res) {
        state.busy = false;
        if (res && res.error) { say("تعذر التنفيذ: " + (res.error.message || ""), "error"); return; }
        say("تم التحديث ✅");
        return openDetail(r.id).then(load);
      }, function () { state.busy = false; say("تعذر التنفيذ", "error"); });
    }

    function bind() {
      body.querySelectorAll("[data-rt-filter]").forEach(function (b) {
        b.onclick = function () { state.status = b.dataset.rtFilter; load(); };
      });
      var search = body.querySelector("#rtSearch");
      if (search) {
        var t = null;
        search.oninput = function () {
          clearTimeout(t);
          t = setTimeout(function () { state.q = search.value.trim(); load(); }, 350);
        };
      }
      body.querySelectorAll("[data-rt-open]").forEach(function (b) {
        b.onclick = function () { void openDetail(b.dataset.rtOpen); };
      });
      var back = body.querySelector("[data-rt-back]");
      if (back) back.onclick = function () { state.detail = null; paint(); };
      body.querySelectorAll("[data-rt-act]").forEach(function (b) {
        b.onclick = function () { act(b.dataset.rtAct); };
      });
    }

    body.innerHTML = '<p class="text-[11px] text-[#735447]">جاري تحميل المرتجعات…</p>';
    return load().then(function () { return { ok: !state.err }; });
  }

  /* ======================= العميل ======================= */

  function canRequestReturn(o) {
    if (!o || !o.id) return false;
    if (["confirmed", "completed"].indexOf(String(o.status)) === -1) return false;
    if (!o.sale_at) return false;
    var at = new Date(o.sale_at).getTime();
    if (!isFinite(at)) return false;
    return (Date.now() - at) <= RETURN_DAYS * 24 * 3600 * 1000;
  }

  function openRequest(order, client, done) {
    var o = typeof order === "object" ? order : { id: order };
    var modal = global.openModal || function (h) { var d = document.createElement("div"); d.innerHTML = h; document.body.appendChild(d); };
    var opts = Object.keys(REASON).map(function (k) { return '<option value="' + k + '">' + REASON[k] + "</option>"; }).join("");
    modal('<h2 class="text-lg font-extrabold text-[#4A332A] mb-2">↩️ طلب إرجاع' + (o.sale_number ? " — #" + esc(o.sale_number) : "") + "</h2>" +
      '<div class="space-y-2 text-sm" dir="rtl">' +
      '<label class="block font-bold text-[#4A332A]">سبب الإرجاع<select id="rtReason" class="block w-full mt-1 rounded-xl border border-[#E8DACA] bg-white px-3 py-2">' + opts + "</select></label>" +
      '<label class="block font-bold text-[#4A332A]">ملاحظة (اختياري)<textarea id="rtNote" rows="3" maxlength="600" class="block w-full mt-1 rounded-xl border border-[#E8DACA] bg-white px-3 py-2"></textarea></label>' +
      '<label class="block font-bold text-[#4A332A]">صور (اختياري، حتى ٣)<input id="rtPhotos" type="file" accept="image/jpeg,image/png,image/webp" multiple class="block w-full mt-1 text-xs" /></label>' +
      '<p class="text-[10px] text-[#735447]">يُقبل الطلب خلال ' + RETURN_DAYS + " أيام من الشراء، ويصل للتاجر أولاً ثم للإدارة. لا تُرسَل أي أموال من المنصة.</p>" +
      '<button type="button" id="rtSubmit" class="w-full py-2.5 rounded-xl bg-[#4A332A] text-[#FBF7F2] font-extrabold">إرسال طلب الإرجاع</button>' +
      '<div id="rtMsg" class="text-[11px] text-rose-700"></div></div>');

    var btn = document.getElementById("rtSubmit");
    if (!btn) return;
    btn.onclick = function () {
      var reason = (document.getElementById("rtReason") || {}).value || "other";
      var note = ((document.getElementById("rtNote") || {}).value || "").trim();
      var files = Array.prototype.slice.call(((document.getElementById("rtPhotos") || {}).files) || []).slice(0, 3);
      var msg = document.getElementById("rtMsg");
      btn.disabled = true;
      if (msg) msg.textContent = "جاري الإرسال…";
      var EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
      if (files.some(function (f) { return !EXT[f.type]; })) {
        btn.disabled = false;
        if (msg) msg.textContent = "الصور المقبولة: JPG أو PNG أو WebP فقط.";
        return;
      }
      Promise.resolve(client.auth.getUser()).then(function (au) {
        var uid = au && au.data && au.data.user && au.data.user.id;
        if (files.length && !uid) throw new Error("no-session");
        var uploads = files.map(function (f, i) {
          /* سياسة تخزين media تشترط أن يبدأ المسار بمعرّف صاحب الحساب */
          var path = uid + "/returns/" + String(o.id) + "/" + Date.now() + "-" + i + "." + EXT[f.type];
          return client.storage.from("media").upload(path, f, { contentType: f.type, upsert: false })
            .then(function (u) {
              if (u && u.error) return null;
              return client.storage.from("media").getPublicUrl(path).data.publicUrl;
            }, function () { return null; });
        });
        return Promise.all(uploads);
      }).then(function (urls) {
        var photos = urls.filter(Boolean);
        if (photos.length !== files.length) {
          btn.disabled = false;
          if (msg) msg.textContent = "تعذر رفع الصور، حاول مرة أخرى أو أرسل الطلب بدون صور.";
          return null;
        }
        return client.rpc("return_request_create", { p_order: o.id, p_reason: reason, p_note: note || null, p_photos: photos });
      }).then(function (r) {
        if (!r) return;
        if (r.error) {
          btn.disabled = false;
          if (msg) msg.textContent = isMissing(r.error) ? "خدمة الإرجاع تحتاج تحديث قاعدة البيانات أولاً." : (r.error.message || "تعذر إرسال الطلب");
          return;
        }
        if (typeof global.closeModal === "function") global.closeModal();
        if (typeof global.showToast === "function") global.showToast("وصل طلب الإرجاع للتاجر ✅");
        if (typeof done === "function") done();
      }, function () { btn.disabled = false; if (msg) msg.textContent = "تعذر إرسال الطلب"; });
    };
  }

  /* ======================= التاجر ======================= */

  function mountMerchant(container, client, toast) {
    if (!container || container.querySelector("[data-rt-merchant]")) return Promise.resolve();
    var box = document.createElement("section");
    box.setAttribute("data-rt-merchant", "1");
    box.className = "mt-4";
    box.innerHTML = '<h3 class="text-sm font-extrabold text-[#4A332A] mb-2">↩️ المرتجعات</h3><div data-rt-mlist class="space-y-2"><p class="text-[11px] text-[#735447]">جاري التحميل…</p></div>';
    container.appendChild(box);
    var list = box.querySelector("[data-rt-mlist]");

    function load() {
      return Promise.resolve(client.rpc("merchant_list_returns", { p_status: null })).then(function (r) {
        if (r && r.error) {
          list.innerHTML = '<p class="p-3 rounded-2xl bg-[#FFF8E7] border border-[#E8DACA] text-[11px] text-[#735447]">' +
            (isMissing(r.error) ? "المرتجعات تحتاج تحديث قاعدة البيانات أولاً." : "تعذر تحميل المرتجعات: " + esc(r.error.message || "")) + "</p>";
          return;
        }
        var rows = Array.isArray(r && r.data) ? r.data : [];
        if (!rows.length) { list.innerHTML = '<p class="p-3 rounded-2xl bg-white border border-[#E8DACA] text-[11px] text-[#735447]">لا طلبات إرجاع.</p>'; return; }
        list.innerHTML = rows.map(function (x) {
          var canAct = x.status === "requested";
          return '<article class="p-3 rounded-2xl bg-white border border-[#E8DACA]">' +
            '<div class="flex flex-wrap items-center justify-between gap-2"><span class="text-xs font-extrabold text-[#4A332A]">#' + esc(x.sale_number) + " · " + esc(REASON[x.reason_code] || x.reason_code) + "</span>" + badge(x.status) + "</div>" +
            '<div class="text-[10px] text-[#735447] mt-1">' + esc(dt(x.requested_at)) + " · " + money(x.amount, x.currency) + "</div>" +
            (x.reason_note ? '<div class="text-[11px] text-[#4A332A] mt-1">' + esc(x.reason_note) + "</div>" : "") +
            (x.admin_note ? '<div class="text-[10px] text-[#735447] mt-1">ملاحظة الإدارة: ' + esc(x.admin_note) + "</div>" : "") +
            (canAct ? '<div class="flex flex-wrap gap-2 mt-2"><button type="button" data-rt-mact="approve" data-id="' + esc(x.id) + '" class="px-3 py-1.5 rounded-xl bg-[#4A332A] text-[#FBF7F2] text-[11px] font-extrabold">أوافق</button>' +
              '<button type="button" data-rt-mact="reject" data-id="' + esc(x.id) + '" class="px-3 py-1.5 rounded-xl bg-white border border-[#4A332A] text-[11px] font-extrabold">أرفض</button></div>' : "") +
            "</article>";
        }).join("");
        list.querySelectorAll("[data-rt-mact]").forEach(function (b) {
          b.onclick = function () {
            var approve = b.dataset.rtMact === "approve";
            var note = global.prompt(approve ? "ملاحظة للعميل (اختياري):" : "سبب الرفض (مطلوب):", "");
            if (note === null) return;
            if (!approve && !String(note).trim()) { if (typeof toast === "function") toast("سبب الرفض مطلوب", "error"); return; }
            b.disabled = true;
            Promise.resolve(client.rpc("merchant_decide_return", { p_id: b.dataset.id, p_approve: approve, p_note: note || null }))
              .then(function (res) {
                b.disabled = false;
                if (res && res.error) { if (typeof toast === "function") toast("تعذر التنفيذ: " + (res.error.message || ""), "error"); return; }
                if (typeof toast === "function") toast(approve ? "تمت الموافقة ✅" : "تم الرفض");
                void load();
              }, function () { b.disabled = false; });
          };
        });
      });
    }
    return load();
  }

  global.LamsaReturns = {
    render: render,
    canRequestReturn: canRequestReturn,
    openRequest: openRequest,
    mountMerchant: mountMerchant,
    reasons: REASON,
    statuses: ST,
    returnDays: RETURN_DAYS
  };
}(window));
