/* سودانيز تاتش — التجارة: السلة، إتمام الطلب، الطلبات، الفواتير، إعدادات التاجر، وإدارة المنصة.
   يعتمد على دوال index.html العامة (supabaseClient, currentUser, openModal, closeModal,
   showToast, esc, showLoginModal, waNumber, logStoreEvent) وعلى RPCs التجارة في قاعدة البيانات.
   لا توجد أي حقول بطاقات هنا: الدفع الإلكتروني معطّل حتى اكتمال التسجيل وربط البوابة. */
(function () {
  "use strict";

  var GUEST_KEY = "st_cart_v1";
  var SITE_URL = "https://www.sudanesetouch.com/";
  var ACTIVATING = "هذه الميزة قيد التفعيل حالياً، وستعمل قريباً. يبقى التواصل مع البائع عبر واتساب متاحاً كالمعتاد.";

  var COUNTRIES = [
    ["SA", "السعودية"], ["EG", "مصر"], ["SD", "السودان"], ["AE", "الإمارات"],
    ["QA", "قطر"], ["OM", "عُمان"], ["GB", "بريطانيا"], ["OTHER", "أخرى"]
  ];

  var STATUS_LABELS = {
    recorded: "مسجل", pending_confirmation: "بانتظار تأكيد البائع", pending: "قيد المعالجة",
    confirmed: "مؤكد", completed: "مكتمل ✅", cancelled: "ملغى", rejected: "مرفوض",
    refunded: "مسترد", returned: "مرتجع", processing: "قيد التجهيز"
  };
  var PAYMENT_LABELS = {
    cod: "الدفع عند الاستلام", whatsapp: "إتمام عبر واتساب",
    bank_transfer: "تحويل بنكي + رفع إيصال", gateway: "الدفع الإلكتروني"
  };
  var PAYMENT_STATUS_LABELS = {
    unpaid: "غير مدفوع", pending: "بانتظار الدفع", pending_verification: "بانتظار التحقق من الإيصال",
    paid: "مدفوع ✅", verified: "تم التحقق من الدفع ✅", rejected: "رُفض الإيصال",
    cod_pending: "يُدفع عند الاستلام", refunded: "مسترد", failed: "فشل الدفع"
  };
  var FULFILLMENT_LABELS = {
    pending: "بانتظار التجهيز", preparing: "قيد التجهيز", shipped: "تم الشحن 🚚",
    out_for_delivery: "خرج للتوصيل", delivered: "تم التسليم ✅", returned: "مرتجع",
    cancelled: "ملغى", pickup_ready: "جاهز للاستلام", picked_up: "تم الاستلام ✅"
  };
  var DELIVERY_LABELS = { delivery: "توصيل", pickup: "استلام من المتجر" };
  var LEDGER_LABELS = {
    sale: "مبيعات", commission: "عمولات", refund: "استردادات", shipping: "شحن",
    cod_fee: "رسوم دفع عند الاستلام", payout: "مدفوعات للتجار", adjustment: "تسويات"
  };

  /* ---------- أدوات عامة ---------- */

  function client() { try { return supabaseClient; } catch (e) { return null; } }
  function user() { try { return currentUser() || null; } catch (e) { return null; } }
  function isLoggedIn() { var u = user(); return !!(u && u.auth_user_id && client()); }
  function E(value) {
    var s = value == null ? "" : String(value);
    try { return esc(s); } catch (e) {
      return s.replace(/[&<>"']/g, function (c) {
        return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
      });
    }
  }
  function toast(msg, type) { try { showToast(msg, type); } catch (e) {} }
  function modal(html) { openModal('<div dir="rtl" class="text-right">' + html + "</div>"); }
  function byId(id) { return document.getElementById(id); }

  var numFmt = new Intl.NumberFormat("ar-SA-u-nu-latn", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  function num(value) {
    var n = Number(value);
    return Number.isFinite(n) ? numFmt.format(n) : "—";
  }
  function money(value, currency) {
    return '<bdi dir="ltr">' + E(num(value) + (currency ? " " + currency : "")) + "</bdi>";
  }
  function dateText(value) {
    if (!value || !Number.isFinite(Date.parse(value))) return "";
    return new Date(value).toLocaleString("ar-SA-u-nu-latn", { dateStyle: "medium", timeStyle: "short" });
  }
  function label(map, value) { return map[value] || value || "—"; }
  function safeImg(url) {
    var s = String(url || "").trim();
    return /^(https?:\/\/|\/)/.test(s) ? s : "";
  }
  function addressText(addr) {
    if (!addr) return "";
    if (typeof addr === "string") return addr;
    return [addr.full_name, addr.phone, addr.country_name || addr.country_code, addr.city,
      addr.district, addr.address_line, addr.national_address]
      .filter(function (x) { return x != null && String(x).trim(); }).join("، ");
  }
  function countryName(code) {
    for (var i = 0; i < COUNTRIES.length; i++) if (COUNTRIES[i][0] === code) return COUNTRIES[i][1];
    return code || "";
  }
  function countryOptions(selected) {
    var known = COUNTRIES.some(function (c) { return c[0] === selected; });
    var opts = COUNTRIES.map(function (c) {
      return '<option value="' + E(c[0]) + '"' + (c[0] === selected ? " selected" : "") + ">" + E(c[1]) + "</option>";
    }).join("");
    if (selected && !known) opts = '<option value="' + E(selected) + '" selected>' + E(selected) + "</option>" + opts;
    return opts;
  }

  var FIELD = "block w-full mt-1 rounded-xl border border-[#E8DACA] bg-white px-3 py-2 text-sm";
  var BTN = "btn-primary rounded-xl px-4 py-2.5 font-bold text-sm disabled:opacity-50";
  var BTN2 = "rounded-xl px-4 py-2.5 font-bold text-sm bg-[#EFE0C3] text-[#4A332A] disabled:opacity-50";
  var CARD = "p-3 rounded-2xl bg-white border border-[#E8DACA] text-sm space-y-2";

  function activatingHtml() {
    return '<div class="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-sm font-bold text-amber-900">⏳ ' +
      E(ACTIVATING) + "</div>";
  }
  function errorHtml(msg) {
    return '<div class="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-sm font-bold text-rose-800">' + E(msg) + "</div>";
  }
  function loadingHtml(text) {
    return '<p class="text-sm text-[#735447] py-6 text-center">' + E(text || "جارٍ التحميل…") + "</p>";
  }

  /* ---------- RPC ---------- */

  function isMissingRpc(err) {
    if (!err) return false;
    if (err.code === "PGRST202" || err.code === "42883") return true;
    var m = String(err.message || "");
    return /could not find the function|schema cache|function .* does not exist/i.test(m);
  }
  async function rpc(name, args) {
    var sb = client();
    if (!sb) { var e0 = new Error("الخدمة غير متاحة حالياً"); e0.code = "PGRST202"; throw e0; }
    var r = await sb.rpc(name, args || {});
    if (r.error) throw r.error;
    return r.data;
  }
  function rpcErrorText(err, fallback) {
    if (isMissingRpc(err)) return ACTIVATING;
    var m = String((err && err.message) || "");
    if (m.indexOf("contact_reveal_rate_limited") !== -1) return "وصلتِ لحد التواصل مع متاجر جديدة مؤقتاً لحماية أرقام التجار — جرّبي بعد ساعة، وطلبك المسجل محفوظ ويمكنك متابعته من «طلباتي»";
    if (m.indexOf("account_disabled") !== -1) return "هذا الحساب موقوف حالياً — تواصلي مع الدعم";
    return (fallback || "حدث خطأ") + (err && err.message ? ": " + err.message : "");
  }

  /* ---------- سلة الضيف (localStorage) ---------- */

  function guestCart() {
    try {
      var raw = JSON.parse(localStorage.getItem(GUEST_KEY) || "[]");
      if (!Array.isArray(raw)) return [];
      return raw.filter(function (r) { return r && r.product_id; }).map(function (r) {
        return {
          product_id: String(r.product_id), name: String(r.name || "منتج"),
          price: Number(r.price) || 0, currency: String(r.currency || ""),
          merchant_id: r.merchant_id ? String(r.merchant_id) : "",
          store_name: String(r.store_name || ""), image_url: String(r.image_url || ""),
          quantity: Math.max(1, Math.min(99, Math.trunc(Number(r.quantity) || 1)))
        };
      });
    } catch (e) { return []; }
  }
  function saveGuestCart(rows) {
    try { localStorage.setItem(GUEST_KEY, JSON.stringify(rows)); } catch (e) {}
  }
  function guestCount() {
    return guestCart().reduce(function (s, r) { return s + r.quantity; }, 0);
  }
  function guestRowsWithTotals() {
    var rows = guestCart().map(function (r) {
      return Object.assign({}, r, { line_total: r.price * r.quantity, stock_quantity: null });
    });
    var byCur = {};
    rows.forEach(function (r) {
      var c = r.currency || "";
      byCur[c] = byCur[c] || { currency: c, total: 0, items: 0 };
      byCur[c].total += r.line_total; byCur[c].items += r.quantity;
    });
    return { rows: rows, totals_by_currency: Object.values(byCur) };
  }

  /* ---------- شارة السلة ---------- */

  var badgeSeq = 0;
  var lastUserId = null;
  var mergedForUserId = null;

  function ensureBadge() {
    var btn = byId("cartBtn");
    if (!btn) return null;
    var badge = btn.querySelector("[data-commerce-badge]");
    if (!badge) {
      if (!btn.style.position) btn.style.position = "relative";
      badge = document.createElement("span");
      badge.setAttribute("data-commerce-badge", "1");
      badge.setAttribute("aria-label", "عدد منتجات السلة");
      badge.style.cssText = "position:absolute;top:-6px;left:-6px;min-width:19px;height:19px;padding:0 4px;" +
        "border-radius:999px;background:#6D1A36;color:#fff;font-size:11px;font-weight:800;" +
        "display:none;align-items:center;justify-content:center;line-height:1;pointer-events:none;z-index:2";
      btn.appendChild(badge);
    }
    return badge;
  }
  function paintBadge(count) {
    var badge = ensureBadge();
    if (!badge) return;
    badge.textContent = count > 99 ? "99+" : String(count);
    badge.style.display = count > 0 ? "flex" : "none";
  }
  async function refreshBadge() {
    var seq = ++badgeSeq;
    if (!isLoggedIn()) { paintBadge(guestCount()); return; }
    try {
      var data = await rpc("cart_get");
      if (seq !== badgeSeq) return;
      var rows = (data && data.rows) || [];
      var serverCount = rows.reduce(function (s, r) { return s + (Number(r.quantity) || 0); }, 0);
      paintBadge(serverCount + (mergedForUserId === user().auth_user_id ? 0 : guestCount()));
    } catch (e) {
      if (seq === badgeSeq) paintBadge(guestCount());
    }
  }

  /* ---------- الإضافة للسلة ---------- */

  function normalizeProduct(p) {
    if (!p || !(p.product_id || p.id || p.pid)) return null;
    return {
      product_id: String(p.product_id || p.id || p.pid),
      name: String(p.name || "منتج"),
      price: Number(p.price) || 0,
      currency: String(p.currency || ""),
      merchant_id: String(p.merchant_id || p.mid || ""),
      store_name: String(p.store_name || p.store || ""),
      image_url: String(p.image_url || p.image || ""),
      quantity: Math.max(1, Math.min(99, Math.trunc(Number(p.quantity) || 1)))
    };
  }
  function productFromDataset(d) {
    if (!d) return null;
    var addCartId = d.addCart && ["true", "1", "yes"].indexOf(String(d.addCart).toLowerCase()) === -1 ? d.addCart : null;
    return normalizeProduct({
      product_id: d.pid || d.productId || d.id || addCartId,
      name: d.name, price: d.price, currency: d.currency,
      merchant_id: d.mid || d.merchantId, store_name: d.store || d.storeName,
      image_url: d.image || d.imageUrl, quantity: d.quantity
    });
  }
  function addToGuest(product) {
    var rows = guestCart();
    var found = rows.find(function (r) { return r.product_id === product.product_id; });
    if (found) found.quantity = Math.min(99, found.quantity + product.quantity);
    else rows.push(product);
    saveGuestCart(rows);
    paintBadge(guestCount());
  }
  async function addToCart(rawProduct) {
    var product = normalizeProduct(rawProduct);
    if (!product) { toast("تعذر تحديد المنتج", "error"); return false; }
    if (isLoggedIn()) {
      try {
        await rpc("cart_add", { p_product: product.product_id, p_quantity: product.quantity });
        toast("أُضيف «" + product.name + "» إلى السلة 🛒");
        void refreshBadge();
        return true;
      } catch (err) {
        if (isMissingRpc(err)) {
          addToGuest(product);
          toast(ACTIVATING, "warn");
          return true;
        }
        toast(rpcErrorText(err, "تعذرت الإضافة للسلة"), "error");
        return false;
      }
    }
    addToGuest(product);
    toast("أُضيف «" + product.name + "» إلى السلة 🛒");
    return true;
  }

  /* دمج سلة الضيف في سلة الخادم عند أول فتح للسلة بعد تسجيل الدخول */
  async function mergeGuestCart() {
    if (!isLoggedIn()) return;
    var uid = user().auth_user_id;
    if (mergedForUserId === uid) return;
    var rows = guestCart();
    if (!rows.length) { mergedForUserId = uid; return; }
    var failed = [];
    for (var i = 0; i < rows.length; i++) {
      try {
        await rpc("cart_add", { p_product: rows[i].product_id, p_quantity: rows[i].quantity });
      } catch (err) {
        if (isMissingRpc(err)) { failed = rows.slice(i); break; }
        failed.push(rows[i]);
      }
    }
    saveGuestCart(failed);
    if (!failed.length) mergedForUserId = uid;
  }

  /* ---------- نافذة السلة ---------- */

  var cartState = { rows: [], totals_by_currency: [] };
  var cartBusy = false;

  async function loadCart() {
    if (isLoggedIn()) {
      await mergeGuestCart();
      var data = await rpc("cart_get");
      cartState = {
        rows: ((data && data.rows) || []).map(function (r) {
          return {
            product_id: String(r.product_id), name: r.name || "منتج", price: Number(r.price) || 0,
            currency: r.currency || "", quantity: Number(r.quantity) || 1,
            merchant_id: r.merchant_id ? String(r.merchant_id) : "", store_name: r.store_name || "",
            image_url: r.image_url || "", stock_quantity: r.stock_quantity,
            line_total: r.line_total != null ? Number(r.line_total) : (Number(r.price) || 0) * (Number(r.quantity) || 1)
          };
        }),
        totals_by_currency: (data && data.totals_by_currency) || []
      };
    } else {
      cartState = guestRowsWithTotals();
    }
    return cartState;
  }

  function groupByStore(rows) {
    var groups = [], index = {};
    rows.forEach(function (r) {
      var key = (r.merchant_id || "") + "|" + (r.store_name || "");
      if (!index[key]) {
        index[key] = { merchant_id: r.merchant_id, store_name: r.store_name || "متجر", rows: [] };
        groups.push(index[key]);
      }
      index[key].rows.push(r);
    });
    return groups;
  }

  function cartRowHtml(r) {
    var img = safeImg(r.image_url);
    var stockWarn = r.stock_quantity != null && Number(r.stock_quantity) < r.quantity
      ? '<div class="text-xs font-bold text-rose-700">⚠️ المتاح حالياً: ' + E(num(r.stock_quantity)) + "</div>" : "";
    return '<div class="flex gap-3 items-center py-2 border-b border-[#F3EAE0] last:border-0">' +
      (img ? '<img src="' + E(img) + '" alt="" class="w-14 h-14 rounded-xl object-cover shrink-0" loading="lazy" />'
           : '<div class="w-14 h-14 rounded-xl bg-[#EFE0C3] flex items-center justify-center text-xl shrink-0">🛍️</div>') +
      '<div class="flex-1 min-w-0"><div class="font-bold text-[#4A332A] truncate">' + E(r.name) + "</div>" +
      '<div class="text-xs text-[#735447]">' + money(r.price, r.currency) + " للقطعة</div>" + stockWarn + "</div>" +
      '<div class="flex items-center gap-1 shrink-0">' +
      '<button type="button" data-cart-act="dec" data-pid="' + E(r.product_id) + '" class="w-8 h-8 rounded-lg bg-[#F3EAE0] font-extrabold" aria-label="إنقاص الكمية">−</button>' +
      '<span class="w-8 text-center font-extrabold">' + E(num(r.quantity)) + "</span>" +
      '<button type="button" data-cart-act="inc" data-pid="' + E(r.product_id) + '" class="w-8 h-8 rounded-lg bg-[#F3EAE0] font-extrabold" aria-label="زيادة الكمية">+</button>' +
      "</div>" +
      '<div class="w-24 text-left shrink-0"><div class="font-extrabold text-[#6D1A36]">' + money(r.line_total, r.currency) + "</div>" +
      '<button type="button" data-cart-act="remove" data-pid="' + E(r.product_id) + '" class="text-xs font-bold text-rose-700 underline">إزالة</button></div>' +
      "</div>";
  }

  function renderCart(noteHtml) {
    var rows = cartState.rows;
    var head = '<h2 class="text-lg font-extrabold text-[#4A332A] mb-3">🛒 سلة التسوق</h2>' + (noteHtml || "");
    if (!rows.length) {
      modal(head +
        '<div class="text-center py-8 space-y-2"><div class="text-5xl">🧺</div>' +
        '<p class="font-bold text-[#4A332A]">سلتك فارغة</p>' +
        '<p class="text-sm text-[#735447]">أضيفي منتجات من المتاجر، أو تواصلي مع البائع عبر واتساب مباشرة من صفحة أي منتج.</p></div>' +
        (isLoggedIn() ? '<button type="button" id="commerceCartOrders" class="' + BTN2 + ' w-full">🧾 طلباتي</button>' : ""));
      bindCartFooter();
      return;
    }
    var groupsHtml = groupByStore(rows).map(function (g) {
      return '<section class="' + CARD + '"><h3 class="font-extrabold text-[#4A332A]">🏪 ' + E(g.store_name) + "</h3>" +
        g.rows.map(cartRowHtml).join("") + "</section>";
    }).join("");
    var totalsHtml = (cartState.totals_by_currency || []).map(function (t) {
      return '<div class="flex justify-between font-extrabold text-[#4A332A]"><span>الإجمالي (' + E(t.currency || "") + ")</span><span>" +
        money(t.total, t.currency) + "</span></div>";
    }).join("");
    modal(head +
      '<div class="space-y-3">' + groupsHtml +
      '<div class="p-3 rounded-2xl bg-[#FBF7F2] border border-[#E8DACA] space-y-1">' + totalsHtml +
      '<p class="text-xs text-[#735447]">الشحن ورسوم الدفع عند الاستلام (إن وجدت) تظهر في خطوة إتمام الطلب حسب عنوانك وطريقة الدفع.</p></div>' +
      '<p class="text-xs text-[#735447]">💬 يبقى التواصل عبر واتساب متاحاً لكل منتج من صفحته، والسلة خيار إضافي لإتمام طلبك من أكثر من متجر.</p>' +
      (isLoggedIn() ? "" : '<p class="text-xs font-bold text-amber-800">سجّلي الدخول لإتمام الطلب — ستبقى منتجات سلتك محفوظة وتُدمج في حسابك.</p>') +
      '<button type="button" id="commerceCheckoutBtn" class="' + BTN + ' w-full py-3 text-base">إتمام الطلب ←</button>' +
      '<div class="flex gap-2">' +
      '<button type="button" id="commerceCartClear" class="' + BTN2 + ' flex-1">تفريغ السلة</button>' +
      (isLoggedIn() ? '<button type="button" id="commerceCartOrders" class="' + BTN2 + ' flex-1">🧾 طلباتي</button>' : "") +
      "</div></div>");
    bindCartFooter();
    document.querySelectorAll("[data-cart-act]").forEach(function (b) {
      b.onclick = function () { void changeCartQty(b.dataset.pid, b.dataset.cartAct); };
    });
  }

  function bindCartFooter() {
    var checkoutBtn = byId("commerceCheckoutBtn");
    if (checkoutBtn) checkoutBtn.onclick = function () {
      if (!isLoggedIn()) {
        toast("سجّلي الدخول لإتمام الطلب", "warn");
        try { showLoginModal(); } catch (e) {}
        return;
      }
      void openCheckout();
    };
    var clearBtn = byId("commerceCartClear");
    if (clearBtn) clearBtn.onclick = function () { void clearCart(); };
    var ordersBtn = byId("commerceCartOrders");
    if (ordersBtn) ordersBtn.onclick = function () { void openMyOrders(); };
  }

  async function changeCartQty(productId, act) {
    if (cartBusy) return;
    var row = cartState.rows.find(function (r) { return r.product_id === String(productId); });
    if (!row) return;
    var next = act === "remove" ? 0 : act === "inc" ? Math.min(99, row.quantity + 1) : row.quantity - 1;
    cartBusy = true;
    try {
      if (isLoggedIn()) {
        await rpc("cart_set", { p_product: row.product_id, p_quantity: next });
        await loadCart();
      } else {
        var rows = guestCart().map(function (r) {
          return r.product_id === row.product_id ? Object.assign({}, r, { quantity: next }) : r;
        }).filter(function (r) { return r.quantity > 0; });
        saveGuestCart(rows);
        cartState = guestRowsWithTotals();
      }
      renderCart();
      void refreshBadge();
    } catch (err) {
      toast(rpcErrorText(err, "تعذر تحديث السلة"), "error");
      if (isMissingRpc(err)) renderCart(activatingHtml());
    } finally { cartBusy = false; }
  }

  async function clearCart() {
    if (cartBusy || !window.confirm("تفريغ السلة بالكامل؟")) return;
    cartBusy = true;
    try {
      if (isLoggedIn()) { await rpc("cart_clear"); await loadCart(); }
      else { saveGuestCart([]); cartState = guestRowsWithTotals(); }
      renderCart();
      void refreshBadge();
    } catch (err) {
      toast(rpcErrorText(err, "تعذر تفريغ السلة"), "error");
    } finally { cartBusy = false; }
  }

  async function openCart() {
    modal('<h2 class="text-lg font-extrabold text-[#4A332A] mb-3">🛒 سلة التسوق</h2>' + loadingHtml("جارٍ تحميل سلتك…"));
    try {
      await loadCart();
      renderCart();
      void refreshBadge();
    } catch (err) {
      if (isMissingRpc(err)) {
        cartState = guestRowsWithTotals();
        renderCart(activatingHtml());
      } else {
        modal('<h2 class="text-lg font-extrabold text-[#4A332A] mb-3">🛒 سلة التسوق</h2>' +
          errorHtml(rpcErrorText(err, "تعذر تحميل السلة")));
      }
    }
  }

  /* ---------- رفع إيصال التحويل البنكي ---------- */

  function receiptUploadHtml(orderId) {
    return '<div class="flex flex-wrap items-center gap-2">' +
      '<input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" data-receipt-file="' + E(orderId) + '" class="text-xs max-w-full" />' +
      '<button type="button" data-receipt-btn="' + E(orderId) + '" class="' + BTN2 + ' !py-2 text-xs">📎 رفع إيصال التحويل</button>' +
      '<span data-receipt-note="' + E(orderId) + '" class="text-xs font-bold"></span></div>';
  }

  async function uploadReceipt(orderId, file) {
    var sb = client(), u = user();
    if (!sb || !u || !u.auth_user_id) throw new Error("سجّلي الدخول أولاً");
    if (!file) throw new Error("اختاري ملف الإيصال أولاً");
    if (file.size > 10 * 1024 * 1024) throw new Error("حجم الإيصال أكبر من 10 ميغابايت");
    if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(file.type || "")) {
      throw new Error("الإيصال يجب أن يكون صورة (JPG/PNG/WEBP) أو PDF");
    }
    var ext = file.type === "application/pdf" ? "pdf"
      : file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    var path = u.auth_user_id + "/" + orderId + "-" + Date.now() + "." + ext;
    var up = await sb.storage.from("receipts").upload(path, file, { contentType: file.type, upsert: false });
    if (up.error) throw up.error;
    await rpc("submit_bank_receipt", { p_order: orderId, p_receipt_path: path });
    return path;
  }

  function bindReceiptUploads(root, onDone) {
    (root || document).querySelectorAll("[data-receipt-btn]").forEach(function (btn) {
      btn.onclick = async function () {
        var orderId = btn.dataset.receiptBtn;
        var input = (root || document).querySelector('[data-receipt-file="' + CSS.escape(orderId) + '"]');
        var note = (root || document).querySelector('[data-receipt-note="' + CSS.escape(orderId) + '"]');
        btn.disabled = true;
        try {
          await uploadReceipt(orderId, input && input.files && input.files[0]);
          if (note) note.textContent = "✅ تم رفع الإيصال، بانتظار تحقق البائع";
          toast("تم رفع إيصال التحويل ✅");
          if (onDone) onDone(orderId);
        } catch (err) {
          btn.disabled = false;
          var msg = rpcErrorText(err, "تعذر رفع الإيصال");
          if (note) note.textContent = msg;
          toast(msg, "error");
        }
      };
    });
  }

  /* ---------- إتمام الطلب ---------- */

  var pendingCheckout = null; /* {key, signature} — يُحتفظ به عند إعادة المحاولة بنفس البيانات */
  var co = null; /* حالة شاشة إتمام الطلب الحالية */

  function checkoutItems() {
    return cartState.rows.map(function (r) { return { product_id: r.product_id, quantity: r.quantity }; });
  }

  async function openCheckout() {
    if (!isLoggedIn()) {
      toast("سجّلي الدخول لإتمام الطلب", "warn");
      try { showLoginModal(); } catch (e) {}
      return;
    }
    modal('<h2 class="text-lg font-extrabold text-[#4A332A] mb-3">🧾 إتمام الطلب</h2>' + loadingHtml());
    try {
      await loadCart();
      if (!cartState.rows.length) { renderCart(); return; }
      var addrData = await rpc("my_addresses");
      var addresses = (addrData && addrData.rows) || [];
      var def = addresses.find(function (a) { return a.is_default; }) || addresses[0];
      co = {
        addresses: addresses,
        addressId: def ? String(def.id) : "",
        delivery: "delivery",
        payment: "cod",
        notes: "",
        quote: null,
        showAddressForm: !addresses.length
      };
      renderCheckout();
      void refreshQuote();
    } catch (err) {
      modal('<h2 class="text-lg font-extrabold text-[#4A332A] mb-3">🧾 إتمام الطلب</h2>' +
        (isMissingRpc(err) ? activatingHtml() : errorHtml(rpcErrorText(err, "تعذر بدء إتمام الطلب"))) +
        '<button type="button" id="commerceBackCart" class="' + BTN2 + ' w-full mt-3">رجوع للسلة</button>');
      var back = byId("commerceBackCart");
      if (back) back.onclick = function () { void openCart(); };
    }
  }

  function addressFormHtml() {
    return '<form id="commerceAddressForm" class="p-3 rounded-2xl bg-[#FBF7F2] border border-[#E8DACA] space-y-2">' +
      '<h3 class="font-extrabold text-[#4A332A] text-sm">➕ عنوان جديد</h3>' +
      '<div class="grid grid-cols-2 gap-2">' +
      '<label class="text-xs font-bold">اسم العنوان<input name="label" maxlength="60" placeholder="المنزل / العمل" class="' + FIELD + '" /></label>' +
      '<label class="text-xs font-bold">الاسم الكامل<input name="full_name" required maxlength="120" class="' + FIELD + '" /></label>' +
      '<label class="text-xs font-bold">الجوال<input name="phone" required maxlength="30" dir="ltr" class="' + FIELD + '" /></label>' +
      '<label class="text-xs font-bold">الدولة<select name="country_code" class="' + FIELD + '">' + countryOptions("SA") + "</select></label>" +
      '<label class="text-xs font-bold">المدينة<input name="city" required maxlength="80" class="' + FIELD + '" /></label>' +
      '<label class="text-xs font-bold">الحي<input name="district" maxlength="80" class="' + FIELD + '" /></label>' +
      "</div>" +
      '<label class="block text-xs font-bold">العنوان بالتفصيل<input name="address_line" required maxlength="250" placeholder="الشارع، المبنى، الشقة…" class="' + FIELD + '" /></label>' +
      '<label class="block text-xs font-bold">العنوان الوطني (اختياري)<input name="national_address" maxlength="60" dir="ltr" class="' + FIELD + '" /></label>' +
      '<label class="flex items-center gap-2 text-xs font-bold"><input type="checkbox" name="is_default" class="w-4 h-4" /> اجعليه العنوان الافتراضي</label>' +
      '<button type="submit" class="' + BTN + ' w-full">حفظ العنوان</button></form>';
  }

  function paymentOption(value, title, desc, disabled) {
    var checked = co.payment === value ? " checked" : "";
    return '<label class="flex gap-2 items-start p-3 rounded-2xl border ' +
      (disabled ? "bg-gray-50 border-gray-200 opacity-60" : "bg-white border-[#E8DACA] cursor-pointer") + '">' +
      '<input type="radio" name="commercePayment" value="' + E(value) + '"' + checked + (disabled ? " disabled" : "") + ' class="mt-1 w-4 h-4" />' +
      '<span><span class="block font-extrabold text-sm text-[#4A332A]">' + E(title) + "</span>" +
      '<span class="block text-xs text-[#735447]">' + E(desc) + "</span></span></label>";
  }

  function renderCheckout() {
    var addrOptions = co.addresses.map(function (a) {
      var text = (a.label ? a.label + " — " : "") + [a.city, a.district, a.address_line].filter(Boolean).join("، ") +
        (a.is_default ? " (الافتراضي)" : "");
      return '<option value="' + E(a.id) + '"' + (String(a.id) === co.addressId ? " selected" : "") + ">" + E(text) + "</option>";
    }).join("");
    modal(
      '<h2 class="text-lg font-extrabold text-[#4A332A] mb-3">🧾 إتمام الطلب</h2>' +
      '<div class="space-y-4">' +
      '<section class="space-y-2"><h3 class="font-extrabold text-[#4A332A] text-sm">📍 عنوان التوصيل</h3>' +
      (co.addresses.length
        ? '<div class="flex gap-2"><select id="commerceAddressSelect" class="' + FIELD + ' !mt-0 flex-1">' + addrOptions + "</select>" +
          '<button type="button" id="commerceAddressDelete" class="' + BTN2 + ' shrink-0" title="حذف العنوان المحدد">🗑️</button></div>'
        : '<p class="text-sm text-[#735447]">لا توجد عناوين محفوظة بعد — أضيفي عنوانك الأول.</p>') +
      '<button type="button" id="commerceAddressToggle" class="text-xs font-bold text-[#6D1A36] underline">' +
      (co.showAddressForm ? "إخفاء نموذج العنوان" : "➕ إضافة عنوان جديد") + "</button>" +
      (co.showAddressForm ? addressFormHtml() : "") +
      "</section>" +
      '<section class="space-y-2"><h3 class="font-extrabold text-[#4A332A] text-sm">🚚 طريقة الاستلام</h3>' +
      '<div class="grid grid-cols-2 gap-2">' +
      '<label class="flex gap-2 items-center p-3 rounded-2xl bg-white border border-[#E8DACA] cursor-pointer"><input type="radio" name="commerceDelivery" value="delivery"' +
      (co.delivery === "delivery" ? " checked" : "") + ' class="w-4 h-4" /><span class="font-bold text-sm">توصيل</span></label>' +
      '<label class="flex gap-2 items-center p-3 rounded-2xl bg-white border border-[#E8DACA] cursor-pointer"><input type="radio" name="commerceDelivery" value="pickup"' +
      (co.delivery === "pickup" ? " checked" : "") + ' class="w-4 h-4" /><span class="font-bold text-sm">استلام من المتجر</span></label>' +
      "</div></section>" +
      '<section class="space-y-2"><h3 class="font-extrabold text-[#4A332A] text-sm">💳 طريقة الدفع</h3>' +
      paymentOption("cod", "الدفع عند الاستلام", "ادفعي نقداً عند وصول طلبك (قد تُضاف رسوم خدمة).") +
      paymentOption("whatsapp", "إتمام عبر واتساب", "يُسجَّل طلبك هنا ثم تتفقين مع البائع عبر واتساب على الدفع والتسليم.") +
      paymentOption("bank_transfer", "تحويل بنكي + رفع إيصال", "حوّلي لحساب المتجر وارفعي صورة الإيصال ليتحقق البائع.") +
      paymentOption("gateway", "الدفع الإلكتروني — قريباً", "سيُفعَّل بعد اكتمال التسجيل الرسمي وربط بوابة الدفع.", true) +
      "</section>" +
      '<label class="block text-sm font-bold text-[#4A332A]">ملاحظات للبائع (اختياري)' +
      '<textarea id="commerceNotes" rows="2" maxlength="500" class="' + FIELD + '" placeholder="مثال: اللون أو المقاس المطلوب">' + E(co.notes || "") + "</textarea></label>" +
      '<section id="commerceQuoteBox" class="space-y-2">' + loadingHtml("جارٍ حساب الإجمالي…") + "</section>" +
      '<p id="commerceCheckoutError" role="alert" class="hidden p-3 rounded-2xl bg-rose-50 border border-rose-200 text-sm font-bold text-rose-800"></p>' +
      '<button type="button" id="commerceSubmitOrder" class="' + BTN + ' w-full py-3 text-base">تأكيد الطلب</button>' +
      '<button type="button" id="commerceBackCart" class="' + BTN2 + ' w-full">رجوع للسلة</button>' +
      "</div>");
    bindCheckout();
  }

  function captureNotes() {
    var n = byId("commerceNotes");
    if (n && co) co.notes = n.value;
  }

  function bindCheckout() {
    var sel = byId("commerceAddressSelect");
    if (sel) sel.onchange = function () { co.addressId = sel.value; void refreshQuote(); };
    var del = byId("commerceAddressDelete");
    if (del) del.onclick = async function () {
      if (!co.addressId || !window.confirm("حذف هذا العنوان؟")) return;
      del.disabled = true;
      try {
        await rpc("delete_address", { p_id: co.addressId });
        co.addresses = co.addresses.filter(function (a) { return String(a.id) !== co.addressId; });
        co.addressId = co.addresses.length ? String(co.addresses[0].id) : "";
        co.showAddressForm = !co.addresses.length;
        captureNotes(); renderCheckout(); void refreshQuote();
      } catch (err) { del.disabled = false; toast(rpcErrorText(err, "تعذر حذف العنوان"), "error"); }
    };
    var toggle = byId("commerceAddressToggle");
    if (toggle) toggle.onclick = function () { co.showAddressForm = !co.showAddressForm; captureNotes(); renderCheckout(); void refreshQuote(); };
    var form = byId("commerceAddressForm");
    if (form) form.onsubmit = async function (e) {
      e.preventDefault();
      var fd = new FormData(form);
      var code = String(fd.get("country_code") || "SA");
      var payload = {
        label: String(fd.get("label") || "").trim() || null,
        full_name: String(fd.get("full_name") || "").trim(),
        phone: String(fd.get("phone") || "").trim(),
        country_code: code, country_name: countryName(code),
        city: String(fd.get("city") || "").trim(),
        district: String(fd.get("district") || "").trim() || null,
        address_line: String(fd.get("address_line") || "").trim(),
        national_address: String(fd.get("national_address") || "").trim() || null,
        is_default: !!fd.get("is_default")
      };
      var btn = form.querySelector("button[type=submit]");
      btn.disabled = true;
      try {
        var saved = await rpc("save_address", { p: payload });
        var addrData = await rpc("my_addresses");
        co.addresses = (addrData && addrData.rows) || [];
        co.addressId = saved && saved.id ? String(saved.id)
          : (co.addresses.length ? String(co.addresses[co.addresses.length - 1].id) : "");
        co.showAddressForm = false;
        toast("تم حفظ العنوان ✅");
        captureNotes(); renderCheckout(); void refreshQuote();
      } catch (err) {
        btn.disabled = false;
        toast(rpcErrorText(err, "تعذر حفظ العنوان"), "error");
      }
    };
    document.querySelectorAll('input[name="commerceDelivery"]').forEach(function (r) {
      r.onchange = function () { co.delivery = r.value; void refreshQuote(); };
    });
    document.querySelectorAll('input[name="commercePayment"]').forEach(function (r) {
      r.onchange = function () { co.payment = r.value; renderQuote(); };
    });
    var submit = byId("commerceSubmitOrder");
    if (submit) submit.onclick = function () { void submitCheckout(); };
    var back = byId("commerceBackCart");
    if (back) back.onclick = function () { void openCart(); };
  }

  async function refreshQuote() {
    var box = byId("commerceQuoteBox");
    if (!box || !co) return;
    if (co.delivery === "delivery" && !co.addressId) {
      co.quote = null;
      box.innerHTML = '<p class="text-sm font-bold text-amber-800 p-3 rounded-2xl bg-amber-50 border border-amber-200">أضيفي عنوان توصيل لحساب الشحن والإجمالي.</p>';
      return;
    }
    box.innerHTML = loadingHtml("جارٍ حساب الإجمالي…");
    try {
      co.quote = await rpc("checkout_quote", {
        p_items: checkoutItems(),
        p_address_id: co.addressId || null,
        p_delivery_method: co.delivery
      });
      renderQuote();
    } catch (err) {
      co.quote = null;
      box.innerHTML = isMissingRpc(err) ? activatingHtml() : errorHtml(rpcErrorText(err, "تعذر حساب الإجمالي"));
    }
  }

  function quoteGroupTotal(g) {
    var cod = co && co.payment === "cod" ? (Number(g.cod_fee_amount) || 0) : 0;
    if (g.subtotal != null) return (Number(g.subtotal) || 0) + (Number(g.shipping_amount) || 0) + cod;
    return (Number(g.total) || 0) - (co && co.payment !== "cod" ? (Number(g.cod_fee_amount) || 0) : 0);
  }

  function renderQuote() {
    var box = byId("commerceQuoteBox");
    if (!box || !co || !co.quote) return;
    var groups = co.quote.groups || [];
    if (!groups.length) { box.innerHTML = errorHtml("لا توجد منتجات قابلة للطلب في السلة."); return; }
    var totals = {};
    var groupsHtml = groups.map(function (g) {
      var total = quoteGroupTotal(g);
      totals[g.currency || ""] = (totals[g.currency || ""] || 0) + total;
      var items = (g.items || []).map(function (i) {
        return '<div class="flex justify-between text-xs text-[#735447]"><span>' + E(i.name) + " × " + E(num(i.quantity)) +
          "</span><span>" + money(i.line_total, g.currency) + "</span></div>";
      }).join("");
      return '<section class="' + CARD + '"><h4 class="font-extrabold text-[#4A332A]">🏪 ' + E(g.store_name || "متجر") + "</h4>" + items +
        '<div class="flex justify-between"><span>المجموع الفرعي</span><span>' + money(g.subtotal, g.currency) + "</span></div>" +
        '<div class="flex justify-between"><span>' + (co.delivery === "pickup" ? "الاستلام من المتجر" : "الشحن") + "</span><span>" +
        (Number(g.shipping_amount) ? money(g.shipping_amount, g.currency) : "مجاني") + "</span></div>" +
        (co.payment === "cod" && Number(g.cod_fee_amount)
          ? '<div class="flex justify-between"><span>رسوم الدفع عند الاستلام</span><span>' + money(g.cod_fee_amount, g.currency) + "</span></div>" : "") +
        '<div class="flex justify-between font-extrabold text-[#6D1A36] border-t border-[#F3EAE0] pt-1"><span>إجمالي هذا المتجر</span><span>' +
        money(total, g.currency) + "</span></div></section>";
    }).join("");
    var totalsHtml = Object.keys(totals).map(function (c) {
      return '<div class="flex justify-between font-extrabold text-base text-[#4A332A]"><span>الإجمالي الكلي (' + E(c) + ")</span><span>" +
        money(totals[c], c) + "</span></div>";
    }).join("");
    box.innerHTML = '<h3 class="font-extrabold text-[#4A332A] text-sm">🧮 ملخص الطلب</h3>' + groupsHtml +
      '<div class="p-3 rounded-2xl bg-[#EFE0C3]/60 border border-[#C89D54]/50 space-y-1">' + totalsHtml + "</div>";
  }

  async function submitCheckout() {
    var submit = byId("commerceSubmitOrder");
    var errBox = byId("commerceCheckoutError");
    if (!submit || submit.disabled || !co) return;
    function fail(msg) {
      if (errBox) { errBox.textContent = msg; errBox.classList.remove("hidden"); }
      toast(msg, "error");
    }
    if (co.delivery === "delivery" && !co.addressId) return fail("أضيفي عنوان توصيل أولاً.");
    if (!co.quote) return fail("انتظري حساب الإجمالي أولاً، أو راجعي عنوانك.");
    var notes = (byId("commerceNotes") ? byId("commerceNotes").value : "").trim();
    var items = checkoutItems();
    var signature = JSON.stringify({
      items: items.slice().sort(function (a, b) { return String(a.product_id).localeCompare(String(b.product_id)); }),
      address: co.addressId || null, delivery: co.delivery, payment: co.payment, notes: notes
    });
    if (pendingCheckout && pendingCheckout.signature !== signature) {
      return fail("في محاولة سابقة ما تأكد تسجيلها. أعيدي إرسال نفس البيانات أولاً حتى لا يتكرر الطلب.");
    }
    if (!pendingCheckout) {
      if (!window.crypto || !crypto.randomUUID) return fail("إتمام الطلب يحتاج اتصالاً آمناً.");
      pendingCheckout = { signature: signature, key: crypto.randomUUID() };
    }
    if (errBox) errBox.classList.add("hidden");
    submit.disabled = true;
    submit.textContent = "جارٍ تسجيل الطلب…";
    var quoteGroups = (co.quote && co.quote.groups) || [];
    try {
      var data = await rpc("checkout_create", {
        p_key: pendingCheckout.key,
        p_items: items,
        p_address_id: co.addressId || null,
        p_payment_method: co.payment,
        p_delivery_method: co.delivery,
        p_notes: notes || null
      });
      var orders = (data && data.orders) || [];
      if (!orders.length) throw new Error("لم يصل تأكيد الطلب من الخادم");
      pendingCheckout = null;
      saveGuestCart([]);
      cartState = { rows: [], totals_by_currency: [] };
      paintBadge(0);
      void refreshBadge();
      renderCheckoutSuccess(orders, quoteGroups, co.payment);
      co = null;
    } catch (err) {
      submit.disabled = false;
      submit.textContent = "إعادة محاولة تأكيد الطلب";
      if (isMissingRpc(err)) { pendingCheckout = null; return fail(ACTIVATING); }
      if (err && ["22023", "42501"].indexOf(err.code) !== -1) {
        pendingCheckout = null;
        return fail("لم يتم تسجيل الطلب: " + (err.message || "راجعي بياناتك وحاولي مجدداً."));
      }
      fail("لم نتأكد من تسجيل الطلب. اضغطي إعادة المحاولة بنفس البيانات، ولن يتكرر الطلب.");
    }
  }

  /* ---------- شاشة نجاح الطلب ---------- */

  var lastSuccess = { orders: [], groups: [], payment: "" };

  function renderCheckoutSuccess(orders, groups, payment) {
    lastSuccess = { orders: orders, groups: groups, payment: payment };
    var ordersHtml = orders.map(function (o, idx) {
      var bankHtml = "";
      if (payment === "bank_transfer") {
        bankHtml = (o.bank_name || o.bank_iban)
          ? '<div class="p-3 rounded-xl bg-[#FBF7F2] border border-[#E8DACA] space-y-1">' +
            '<div class="font-extrabold">🏦 بيانات التحويل البنكي</div>' +
            (o.bank_name ? "<div>البنك: " + E(o.bank_name) + "</div>" : "") +
            (o.bank_account_name ? "<div>اسم الحساب: " + E(o.bank_account_name) + "</div>" : "") +
            (o.bank_iban ? '<div>الآيبان: <bdi dir="ltr" class="font-bold select-all">' + E(o.bank_iban) + "</bdi></div>" : "") +
            '<p class="text-xs text-[#735447]">حوّلي المبلغ ثم ارفعي صورة الإيصال هنا ليتحقق البائع ويبدأ التجهيز.</p>' +
            receiptUploadHtml(o.id) + "</div>"
          : '<p class="text-xs font-bold text-amber-800">لم يضف هذا المتجر بياناته البنكية بعد — تواصلي معه عبر واتساب لإتمام التحويل.</p>' +
            receiptUploadHtml(o.id);
      }
      return '<section class="' + CARD + '">' +
        '<div class="flex justify-between gap-2"><strong class="text-[#4A332A]">طلب #' + E(o.sale_number) + "</strong>" +
        '<span class="font-bold text-[#6D1A36]">' + money(o.total_amount, o.currency) + "</span></div>" +
        '<div class="text-xs text-[#735447]">🏪 ' + E(o.store_name || "") + " · " + E(label(PAYMENT_LABELS, o.payment_method || payment)) +
        " · " + E(label(PAYMENT_STATUS_LABELS, o.payment_status)) + " · " + E(label(FULFILLMENT_LABELS, o.fulfillment_status)) + "</div>" +
        '<div class="text-xs text-[#735447]">المجموع الفرعي ' + money(o.subtotal, o.currency) +
        " · الشحن " + money(o.shipping_amount, o.currency) +
        (Number(o.cod_fee_amount) ? " · رسوم الاستلام " + money(o.cod_fee_amount, o.currency) : "") + "</div>" +
        bankHtml +
        '<button type="button" data-wa-order="' + idx + '" class="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm">💬 إرسال تفاصيل الطلب للبائع عبر واتساب</button>' +
        "</section>";
    }).join("");
    modal(
      '<div class="text-center space-y-1 mb-3"><div class="text-5xl">🎉</div>' +
      '<h2 class="text-lg font-extrabold text-[#4A332A]">تم تسجيل طلبك بنجاح</h2>' +
      '<p class="text-sm text-[#735447]">' + (orders.length > 1
        ? "قسّمنا طلبك على " + num(orders.length) + " متاجر، ولكل متجر طلب مستقل برقمه الخاص."
        : "سيصلك تأكيد من البائع، ويمكنك متابعة حالة الطلب من «طلباتي».") + "</p></div>" +
      '<div class="space-y-3">' + ordersHtml +
      '<button type="button" id="commerceSuccessOrders" class="' + BTN + ' w-full">🧾 طلباتي</button>' +
      '<button type="button" id="commerceSuccessClose" class="' + BTN2 + ' w-full">متابعة التسوق</button></div>');
    document.querySelectorAll("[data-wa-order]").forEach(function (b) {
      b.onclick = function () { void whatsappOrder(lastSuccess.orders[Number(b.dataset.waOrder)]); };
    });
    bindReceiptUploads(document, null);
    var ordersBtn = byId("commerceSuccessOrders");
    if (ordersBtn) ordersBtn.onclick = function () { void openMyOrders(); };
    var closeBtn = byId("commerceSuccessClose");
    if (closeBtn) closeBtn.onclick = function () { try { closeModal(); } catch (e) {} };
  }

  async function whatsappOrder(order) {
    if (!order) return;
    try {
      var contact = await rpc("get_merchant_contact", { p_merchant_id: order.merchant_id });
      var phone = "", city = "";
      if (typeof contact === "string") phone = contact.trim();
      else if (contact && typeof contact === "object") {
        phone = String(contact.phone || contact.whatsapp || "").trim();
        city = String(contact.city || "");
      }
      if (!phone) { toast("لم يضف البائع رقم واتساب بعد — طلبك مسجل وسيتواصل معك من المنصة", "warn"); return; }
      var group = lastSuccess.groups.find(function (g) { return String(g.merchant_id) === String(order.merchant_id); });
      var lines = ["Sudanese Touch", "سودانيز تاتش", "",
        "السلام عليكم " + (order.store_name || "بائعنا") + "،",
        "سجّلت طلب شراء عبر سودانيز تاتش برقم #" + order.sale_number + ":"];
      ((group && group.items) || []).forEach(function (i) {
        lines.push("• " + i.name + " × " + i.quantity + " = " + num(i.line_total) + " " + (order.currency || ""));
      });
      lines.push("الإجمالي: " + num(order.total_amount) + " " + (order.currency || ""));
      lines.push("طريقة الدفع: " + label(PAYMENT_LABELS, order.payment_method || lastSuccess.payment));
      lines.push("أرجو تأكيد الطلب، شكراً لك.", "", SITE_URL);
      var digits = "";
      try { digits = waNumber(phone, city); } catch (e) { digits = phone.replace(/[^0-9]/g, ""); }
      if (!digits) { toast("رقم واتساب البائع غير صالح", "error"); return; }
      try { logStoreEvent(order.merchant_id, null, "whatsapp"); } catch (e) {}
      window.open("https://wa.me/" + digits + "?text=" + encodeURIComponent(lines.join("\n")), "_blank", "noopener");
    } catch (err) {
      toast(rpcErrorText(err, "تعذر جلب رقم واتساب البائع"), "error");
    }
  }

  /* ---------- طلباتي ---------- */

  var myOrdersState = { rows: [], total: 0, offset: 0 };
  var ORDERS_PAGE = 20;

  function orderItemsHtml(o) {
    return (o.items || []).map(function (i) {
      return '<div class="flex justify-between text-xs text-[#735447]"><span>' + E(i.description || i.name || "منتج") +
        " × " + E(num(i.quantity)) + "</span><span>" + money(i.line_total, o.currency) + "</span></div>";
    }).join("");
  }
  function orderTotalsHtml(o) {
    return '<div class="text-xs text-[#735447]">المجموع الفرعي ' + money(o.subtotal_amount != null ? o.subtotal_amount : o.subtotal, o.currency) +
      " · الشحن " + money(o.shipping_amount, o.currency) +
      (Number(o.cod_fee_amount) ? " · رسوم الاستلام " + money(o.cod_fee_amount, o.currency) : "") + "</div>" +
      '<div class="font-extrabold text-[#6D1A36]">الإجمالي: ' + money(o.total_amount, o.currency) + "</div>";
  }
  function shipmentHtml(o) {
    var s = o.shipment;
    if (!s) return "";
    return '<div class="text-xs font-bold text-[#4A332A]">🚚 الشحن: ' + E(label(FULFILLMENT_LABELS, s.status)) +
      (s.carrier ? " · " + E(s.carrier) : "") +
      (s.tracking_number ? ' · رقم التتبع: <bdi dir="ltr" class="select-all">' + E(s.tracking_number) + "</bdi>" : "") + "</div>";
  }

  function myOrderCardHtml(o) {
    var canConfirm = ["shipped", "out_for_delivery"].indexOf(o.fulfillment_status) !== -1;
    var canReceipt = o.payment_method === "bank_transfer" &&
      ["pending", "unpaid"].indexOf(o.payment_status) !== -1;
    return '<section class="' + CARD + '">' +
      '<div class="flex justify-between gap-2"><strong class="text-[#4A332A]">طلب #' + E(o.sale_number) + "</strong>" +
      '<span class="font-bold">' + E(label(STATUS_LABELS, o.status)) + "</span></div>" +
      '<div class="text-xs text-[#735447]">🏪 ' + E(o.store_name || "") +
      (o.sale_at ? " · " + E(dateText(o.sale_at)) : "") +
      " · " + E(label(DELIVERY_LABELS, o.delivery_method)) + "</div>" +
      '<div class="text-xs font-bold text-[#4A332A]">' + E(label(PAYMENT_LABELS, o.payment_method)) +
      " — " + E(label(PAYMENT_STATUS_LABELS, o.payment_status)) +
      " · التجهيز/الشحن: " + E(label(FULFILLMENT_LABELS, o.fulfillment_status)) + "</div>" +
      orderItemsHtml(o) + orderTotalsHtml(o) + shipmentHtml(o) +
      (o.invoice_number ? '<div class="text-xs text-[#735447]">🧾 فاتورة رقم ' + E(o.invoice_number) + "</div>" : "") +
      (canReceipt ? receiptUploadHtml(o.id) : "") +
      '<div class="flex flex-wrap gap-2">' +
      '<button type="button" data-invoice-order="' + E(o.id) + '" class="' + BTN2 + ' !py-2 text-xs">🧾 الفاتورة</button>' +
      (window.LamsaReturns && window.LamsaReturns.canRequestReturn(o) ? '<button type="button" data-return-order="' + E(o.id) + '" class="' + BTN2 + ' !py-2 text-xs">↩️ طلب إرجاع</button>' : '') +
      (canConfirm ? '<button type="button" data-confirm-delivery="' + E(o.id) + '" class="' + BTN + ' !py-2 text-xs">✅ تأكيد استلام الطلب</button>' : "") +
      "</div></section>";
  }

  function renderMyOrders() {
    var rows = myOrdersState.rows;
    modal('<h2 class="text-lg font-extrabold text-[#4A332A] mb-3">🧾 طلباتي</h2>' +
      (rows.length
        ? '<div class="space-y-3">' + rows.map(myOrderCardHtml).join("") +
          (myOrdersState.offset + rows.length < myOrdersState.total
            ? '<button type="button" id="commerceOrdersMore" class="' + BTN2 + ' w-full">عرض المزيد</button>' : "") +
          "</div>"
        : '<p class="text-sm text-[#735447] text-center py-6">لا توجد طلبات بعد. أضيفي منتجات للسلة وأتمّي أول طلب 🛒</p>'));
    bindReceiptUploads(document, function () { void openMyOrders(true); });
    document.querySelectorAll("[data-invoice-order]").forEach(function (b) {
      b.onclick = function () { void openInvoice(b.dataset.invoiceOrder, function () { renderMyOrders(); }); };
    });
    document.querySelectorAll("[data-confirm-delivery]").forEach(function (b) {
      b.onclick = async function () {
        if (!window.confirm("تأكيد أنك استلمتِ هذا الطلب؟")) return;
        b.disabled = true;
        try {
          await rpc("customer_confirm_delivery", { p_order: b.dataset.confirmDelivery });
          toast("تم تأكيد الاستلام، شكراً لك ✅");
          void openMyOrders(true);
        } catch (err) {
          b.disabled = false;
          toast(rpcErrorText(err, "تعذر تأكيد الاستلام"), "error");
        }
      };
    });
    document.querySelectorAll("[data-return-order]").forEach(function (b) {
      b.onclick = function () {
        var row = (myOrdersState.rows || []).filter(function (x) { return String(x.id) === String(b.dataset.returnOrder); })[0] || { id: b.dataset.returnOrder };
        if (window.LamsaReturns) window.LamsaReturns.openRequest(row, client(), function () { void openMyOrders(true); });
      };
    });
    var more = byId("commerceOrdersMore");
    if (more) more.onclick = function () { void loadMyOrdersPage(true); };
  }

  async function loadMyOrdersPage(append) {
    var data = await rpc("my_commerce_orders", {
      p_limit: ORDERS_PAGE,
      p_offset: append ? myOrdersState.offset + myOrdersState.rows.length : 0
    });
    var rows = (data && data.rows) || [];
    myOrdersState = {
      rows: append ? myOrdersState.rows.concat(rows) : rows,
      total: Number(data && data.total_count) || rows.length,
      offset: append ? myOrdersState.offset : 0
    };
    renderMyOrders();
  }

  async function openMyOrders(keepModal) {
    if (!isLoggedIn()) {
      toast("سجّلي الدخول لعرض طلباتك", "warn");
      try { showLoginModal(); } catch (e) {}
      return;
    }
    if (!keepModal) modal('<h2 class="text-lg font-extrabold text-[#4A332A] mb-3">🧾 طلباتي</h2>' + loadingHtml());
    try {
      await loadMyOrdersPage(false);
    } catch (err) {
      modal('<h2 class="text-lg font-extrabold text-[#4A332A] mb-3">🧾 طلباتي</h2>' +
        (isMissingRpc(err) ? activatingHtml() : errorHtml(rpcErrorText(err, "تعذر تحميل طلباتك"))));
    }
  }

  /* ---------- الفاتورة ---------- */

  function invoiceHtml(inv, creditNote) {
    var snap = inv.snapshot || {};
    var items = snap.items || inv.items || [];
    var cell = "border:1px solid #E8DACA;padding:6px 8px;text-align:right";
    var rows = items.map(function (i) {
      return "<tr><td style=\"" + cell + "\">" + E(i.description || i.name || "منتج") + "</td>" +
        '<td style="' + cell + '">' + E(num(i.quantity)) + "</td>" +
        '<td style="' + cell + '">' + E(num(i.unit_price)) + "</td>" +
        '<td style="' + cell + '">' + E(num(i.line_total)) + "</td></tr>";
    }).join("");
    function totalRow(title, value, bold) {
      if (value == null || Number(value) === 0 && !bold) return "";
      return '<div style="display:flex;justify-content:space-between;' + (bold ? "font-weight:800;font-size:16px;color:#6D1A36" : "") +
        '"><span>' + E(title) + "</span><span>" + E(num(value) + " " + (inv.currency || "")) + "</span></div>";
    }
    return '<section id="commerceInvoicePrint" dir="rtl" style="font-family:sans-serif;color:#4A332A;background:#fff;padding:16px;border:1px solid #E8DACA;border-radius:16px">' +
      '<div style="text-align:center;margin-bottom:12px">' +
      '<img src="/assets/logo.jpg" alt="" style="width:56px;height:56px;border-radius:50%;object-fit:cover" />' +
      '<div style="font-weight:800;font-size:18px">سودانيز تاتش — Sudanese Touch</div>' +
      '<div style="font-size:13px;color:#735447">فاتورة رقم ' + E(inv.invoice_number) +
      (inv.issued_at ? " · " + E(dateText(inv.issued_at)) : "") + "</div></div>" +
      '<div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:13px;margin-bottom:12px">' +
      "<div><strong>البائع:</strong> " + E(snap.store_name || "") +
      (snap.store_country ? "<br/>" + E(snap.store_country) : "") +
      (snap.store_tax_number ? '<br/>الرقم الضريبي: <bdi dir="ltr">' + E(snap.store_tax_number) + "</bdi>" : "") + "</div>" +
      "<div><strong>العميلة:</strong> " + E(snap.customer_name || "") +
      (snap.customer_phone ? '<br/><bdi dir="ltr">' + E(snap.customer_phone) + "</bdi>" : "") +
      (snap.address ? "<br/>" + E(addressText(snap.address)) : "") + "</div></div>" +
      '<table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:12px">' +
      '<thead><tr><th style="' + cell + ';background:#FBF7F2">المنتج</th><th style="' + cell + ';background:#FBF7F2">الكمية</th>' +
      '<th style="' + cell + ';background:#FBF7F2">سعر الوحدة</th><th style="' + cell + ';background:#FBF7F2">الإجمالي</th></tr></thead>' +
      "<tbody>" + rows + "</tbody></table>" +
      '<div style="font-size:13px;space-y:2">' +
      totalRow("المجموع الفرعي", inv.subtotal, false) +
      totalRow("الشحن", inv.shipping_amount, false) +
      totalRow("رسوم الدفع عند الاستلام", inv.cod_fee_amount, false) +
      (Number(inv.discount_amount) ? totalRow("الخصم", -Math.abs(Number(inv.discount_amount)), false) : "") +
      (Number(inv.tax_amount)
        ? totalRow("الضريبة" + (inv.tax_rate != null ? " (" + num(Number(inv.tax_rate) <= 1 ? Number(inv.tax_rate) * 100 : inv.tax_rate) + "٪)" : ""), inv.tax_amount, false)
        : "") +
      totalRow("الإجمالي", inv.total_amount, true) +
      "</div>" +
      (creditNote
        ? '<div style="margin-top:12px;padding:10px;border:1px solid #fecdd3;background:#fff1f2;border-radius:12px;font-size:13px">' +
          "🧾 إشعار دائن رقم " + E(creditNote.invoice_number) + " بقيمة " +
          E(num(creditNote.total_amount) + " " + (inv.currency || "")) +
          (creditNote.issued_at ? " · " + E(dateText(creditNote.issued_at)) : "") + "</div>"
        : "") +
      '<div style="text-align:center;font-size:12px;color:#735447;margin-top:14px">' + E(SITE_URL) + "</div>" +
      "</section>";
  }

  function printInvoice(html) {
    var win = window.open("", "_blank");
    if (!win) { toast("اسمحي بالنوافذ المنبثقة لطباعة الفاتورة", "warn"); return; }
    win.document.write("<!DOCTYPE html><html lang=\"ar\" dir=\"rtl\"><head><meta charset=\"utf-8\" />" +
      "<title>فاتورة سودانيز تاتش</title><style>body{margin:24px}@media print{body{margin:0}}</style></head><body>" +
      html + "</body></html>");
    win.document.close();
    win.focus();
    setTimeout(function () { try { win.print(); } catch (e) {} }, 350);
  }

  async function openInvoice(orderId, onBack) {
    modal('<h2 class="text-lg font-extrabold text-[#4A332A] mb-3">🧾 الفاتورة</h2>' + loadingHtml());
    try {
      var data = await rpc("get_order_invoice", { p_order: orderId });
      var inv = data && data.invoice;
      if (!inv) {
        modal('<h2 class="text-lg font-extrabold text-[#4A332A] mb-3">🧾 الفاتورة</h2>' +
          '<p class="text-sm text-[#735447] py-4 text-center">لا توجد فاتورة صادرة لهذا الطلب بعد.</p>' +
          (onBack ? '<button type="button" id="commerceInvoiceBack" class="' + BTN2 + ' w-full">رجوع</button>' : ""));
      } else {
        var html = invoiceHtml(inv, data.credit_note || null);
        modal('<h2 class="text-lg font-extrabold text-[#4A332A] mb-3">🧾 الفاتورة</h2>' + html +
          '<div class="flex gap-2 mt-3">' +
          '<button type="button" id="commerceInvoicePrintBtn" class="' + BTN + ' flex-1">🖨️ طباعة / حفظ PDF</button>' +
          (onBack ? '<button type="button" id="commerceInvoiceBack" class="' + BTN2 + ' flex-1">رجوع</button>' : "") +
          "</div>");
        var printBtn = byId("commerceInvoicePrintBtn");
        if (printBtn) printBtn.onclick = function () { printInvoice(html); };
      }
      var back = byId("commerceInvoiceBack");
      if (back && onBack) back.onclick = onBack;
    } catch (err) {
      modal('<h2 class="text-lg font-extrabold text-[#4A332A] mb-3">🧾 الفاتورة</h2>' +
        (isMissingRpc(err) ? activatingHtml() : errorHtml(rpcErrorText(err, "تعذر تحميل الفاتورة"))) +
        (onBack ? '<button type="button" id="commerceInvoiceBack" class="' + BTN2 + ' w-full mt-3">رجوع</button>' : ""));
      var back2 = byId("commerceInvoiceBack");
      if (back2 && onBack) back2.onclick = onBack;
    }
  }

  /* ---------- لوحة التاجر ---------- */

  function zonesToText(zones) {
    if (!zones) return "";
    if (typeof zones === "string") return zones;
    if (Array.isArray(zones)) {
      return zones.map(function (z) {
        return typeof z === "string" ? z : (z && (z.name || z.zone || z.city)) || "";
      }).filter(Boolean).join("، ");
    }
    return "";
  }
  function zonesFromText(text) {
    return String(text || "").split(/[,،\n]/).map(function (s) { return s.trim(); }).filter(Boolean);
  }
  function numberOrNull(value) {
    var s = String(value == null ? "" : value).trim();
    if (!s) return null;
    var n = Number(s);
    return Number.isFinite(n) ? n : null;
  }
  // وحدة العمولة موحّدة: نقاط مئوية (5 تعني 5٪) — نفس وحدة الخادم
  // (commission = subtotal * rate / 100). لا تخمين للوحدة هنا أبداً.
  function commissionText(rate) {
    if (rate == null || rate === "") return "غير محددة";
    var n = Number(rate);
    if (!Number.isFinite(n)) return String(rate);
    return num(n) + "٪";
  }

  function merchantSettingsFormHtml(s) {
    s = s || {};
    function field(name, title, value, attrs) {
      return '<label class="block text-xs font-bold text-[#4A332A]">' + E(title) +
        '<input name="' + name + '" value="' + E(value == null ? "" : value) + '" ' + (attrs || "") + ' class="' + FIELD + '" /></label>';
    }
    return '<form data-commerce-settings class="space-y-3">' +
      '<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">' +
      '<label class="block text-xs font-bold text-[#4A332A]">دولة المتجر<select name="country_code" class="' + FIELD + '">' +
      countryOptions(s.country_code || "SA") + "</select></label>" +
      field("country_name", "اسم الدولة", s.country_name || countryName(s.country_code || "SA"), 'maxlength="80"') +
      field("tax_number", "الرقم الضريبي", s.tax_number, 'maxlength="60" dir="ltr"') +
      field("commercial_registration", "السجل التجاري", s.commercial_registration, 'maxlength="60" dir="ltr"') +
      field("bank_name", "اسم البنك", s.bank_name, 'maxlength="120"') +
      field("bank_account_name", "اسم صاحب الحساب", s.bank_account_name, 'maxlength="120"') +
      field("bank_iban", "الآيبان (IBAN)", s.bank_iban, 'maxlength="40" dir="ltr" placeholder="SA…"') +
      field("shipping_flat_fee", "رسوم الشحن الثابتة", s.shipping_flat_fee, 'type="number" min="0" step="0.01"') +
      field("shipping_free_over", "شحن مجاني للطلبات فوق", s.shipping_free_over, 'type="number" min="0" step="0.01"') +
      field("cod_fee", "رسوم الدفع عند الاستلام", s.cod_fee, 'type="number" min="0" step="0.01"') +
      field("preparation_days", "مدة التجهيز (أيام)", s.preparation_days, 'type="number" min="0" max="60" step="1"') +
      "</div>" +
      '<label class="block text-xs font-bold text-[#4A332A]">مناطق الشحن (افصلي بينها بفاصلة)' +
      '<input name="shipping_zones" value="' + E(zonesToText(s.shipping_zones)) + '" maxlength="500" placeholder="الرياض، جدة، الدمام" class="' + FIELD + '" /></label>' +
      '<div class="flex flex-wrap gap-4">' +
      '<label class="flex items-center gap-2 text-sm font-bold"><input type="checkbox" name="cod_enabled" class="w-4 h-4"' +
      (s.cod_enabled ? " checked" : "") + " /> تفعيل الدفع عند الاستلام</label>" +
      '<label class="flex items-center gap-2 text-sm font-bold"><input type="checkbox" name="pickup_enabled" class="w-4 h-4"' +
      (s.pickup_enabled ? " checked" : "") + " /> تفعيل الاستلام من المتجر</label></div>" +
      '<label class="block text-xs font-bold text-[#4A332A]">سياسة الإرجاع والاستبدال' +
      '<textarea name="return_policy" rows="3" maxlength="1000" class="' + FIELD + '">' + E(s.return_policy || "") + "</textarea></label>" +
      '<p class="text-xs text-[#735447]">عمولة المنصة على طلباتك: <strong>' + E(commissionText(s.commission_rate)) +
      "</strong> (تُحدَّد من إدارة المنصة وتظهر في كل طلب مع صافي مستحقاتك).</p>" +
      '<p data-settings-note role="status" class="text-sm font-bold"></p>' +
      '<button type="submit" class="' + BTN + ' w-full">حفظ إعدادات التجارة</button></form>';
  }

  function merchantOrderCardHtml(o) {
    var canVerify = o.payment_method === "bank_transfer" &&
      ["pending", "pending_verification", "unpaid"].indexOf(o.payment_status) !== -1;
    var actions = [
      ["preparing", "🛠️ بدء التجهيز"], ["shipped", "🚚 تم الشحن"],
      ["out_for_delivery", "🛵 خرج للتوصيل"], ["delivered", "✅ تم التسليم"], ["returned", "↩️ مرتجع"]
    ].map(function (a) {
      var current = o.fulfillment_status === a[0] || (o.shipment && o.shipment.status === a[0]);
      return '<button type="button" data-shipment-action="' + a[0] + '" data-order-id="' + E(o.id) + '"' +
        (current ? " disabled" : "") + ' class="' + (current ? BTN : BTN2) + ' !py-2 text-xs">' + E(a[1]) + "</button>";
    }).join("");
    return '<section class="' + CARD + '" data-morder="' + E(o.id) + '">' +
      '<div class="flex justify-between gap-2"><strong class="text-[#4A332A]">طلب #' + E(o.sale_number) + "</strong>" +
      '<span class="font-bold">' + E(label(STATUS_LABELS, o.status)) + "</span></div>" +
      '<div class="text-xs text-[#735447]">' + (o.sale_at ? E(dateText(o.sale_at)) + " · " : "") +
      E(label(DELIVERY_LABELS, o.delivery_method)) + "</div>" +
      '<div class="text-xs font-bold text-[#4A332A]">👤 ' + E(o.customer_name || "عميلة") +
      (o.customer_phone ? ' · <a class="underline" dir="ltr" href="tel:' + E(o.customer_phone) + '">' + E(o.customer_phone) + "</a>" : "") + "</div>" +
      (o.shipping_address ? '<div class="text-xs text-[#735447]">📍 ' + E(addressText(o.shipping_address)) + "</div>" : "") +
      '<div class="text-xs font-bold text-[#4A332A]">' + E(label(PAYMENT_LABELS, o.payment_method)) +
      " — " + E(label(PAYMENT_STATUS_LABELS, o.payment_status)) +
      " · التجهيز/الشحن: " + E(label(FULFILLMENT_LABELS, o.fulfillment_status)) + "</div>" +
      orderItemsHtml(o) + orderTotalsHtml(o) +
      '<div class="text-xs text-[#735447]">عمولة المنصة: ' + money(o.commission_amount, o.currency) +
      ' · <strong class="text-[#4A332A]">صافي مستحقاتك: ' + money(o.merchant_net_amount, o.currency) + "</strong></div>" +
      shipmentHtml(o) +
      (canVerify
        ? '<div class="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2">' +
          '<div class="text-xs font-extrabold text-amber-900">🏦 تحويل بنكي بانتظار التحقق — راجعي حسابك ثم اعتمدي أو ارفضي:</div>' +
          '<div class="flex gap-2">' +
          '<button type="button" data-verify-payment="1" data-order-id="' + E(o.id) + '" class="' + BTN + ' !py-2 text-xs flex-1">✅ اعتماد الدفع</button>' +
          '<button type="button" data-verify-payment="0" data-order-id="' + E(o.id) + '" class="rounded-xl px-4 py-2 font-bold text-xs bg-rose-100 text-rose-800 flex-1">رفض الإيصال</button>' +
          "</div></div>"
        : "") +
      '<div class="grid grid-cols-2 gap-2">' +
      '<label class="text-xs font-bold">شركة الشحن<input data-carrier value="' + E((o.shipment && o.shipment.carrier) || "") +
      '" maxlength="80" class="' + FIELD + '" placeholder="مثال: أرامكس" /></label>' +
      '<label class="text-xs font-bold">رقم التتبع<input data-tracking value="' + E((o.shipment && o.shipment.tracking_number) || "") +
      '" maxlength="80" dir="ltr" class="' + FIELD + '" /></label></div>' +
      '<div class="flex flex-wrap gap-2">' + actions +
      '<button type="button" data-merchant-invoice="' + E(o.id) + '" class="' + BTN2 + ' !py-2 text-xs">' +
      (o.invoice_number ? "🧾 الفاتورة " + E(o.invoice_number) : "🧾 إصدار فاتورة") + "</button></div>" +
      "</section>";
  }

  function mountMerchantCommerce(el) {
    if (!el) return;
    el.setAttribute("dir", "rtl");
    el.innerHTML =
      '<section class="space-y-3 mb-6"><h2 class="text-lg font-extrabold text-[#4A332A]">⚙️ إعدادات التجارة والشحن والدفع</h2>' +
      '<div data-commerce-settings-box>' + loadingHtml() + "</div></section>" +
      '<section class="space-y-3"><div class="flex items-center justify-between gap-2">' +
      '<h2 class="text-lg font-extrabold text-[#4A332A]">📦 طلبات متجري</h2>' +
      '<button type="button" data-commerce-orders-refresh class="' + BTN2 + ' !py-2 text-xs">تحديث</button></div>' +
      '<div data-commerce-orders-box class="space-y-3">' + loadingHtml() + "</div></section>";

    var settingsBox = el.querySelector("[data-commerce-settings-box]");
    var ordersBox = el.querySelector("[data-commerce-orders-box]");

    async function loadSettings() {
      try {
        var s = await rpc("merchant_commerce_settings");
        if (!el.isConnected) return;
        settingsBox.innerHTML = merchantSettingsFormHtml(s || {});
        var form = settingsBox.querySelector("[data-commerce-settings]");
        form.onsubmit = async function (e) {
          e.preventDefault();
          var fd = new FormData(form);
          var code = String(fd.get("country_code") || "SA");
          var payload = {
            country_code: code,
            country_name: String(fd.get("country_name") || "").trim() || countryName(code),
            tax_number: String(fd.get("tax_number") || "").trim() || null,
            commercial_registration: String(fd.get("commercial_registration") || "").trim() || null,
            bank_name: String(fd.get("bank_name") || "").trim() || null,
            bank_iban: String(fd.get("bank_iban") || "").trim().replace(/\s+/g, "") || null,
            bank_account_name: String(fd.get("bank_account_name") || "").trim() || null,
            shipping_flat_fee: numberOrNull(fd.get("shipping_flat_fee")),
            shipping_free_over: numberOrNull(fd.get("shipping_free_over")),
            shipping_zones: zonesFromText(fd.get("shipping_zones")),
            cod_enabled: !!fd.get("cod_enabled"),
            cod_fee: numberOrNull(fd.get("cod_fee")),
            pickup_enabled: !!fd.get("pickup_enabled"),
            preparation_days: numberOrNull(fd.get("preparation_days")),
            return_policy: String(fd.get("return_policy") || "").trim() || null
          };
          var note = form.querySelector("[data-settings-note]");
          var btn = form.querySelector("button[type=submit]");
          btn.disabled = true;
          try {
            await rpc("update_merchant_commerce_settings", { p: payload });
            note.textContent = "✅ تم حفظ إعدادات التجارة";
            toast("تم حفظ إعدادات التجارة ✅");
          } catch (err) {
            note.textContent = rpcErrorText(err, "تعذر الحفظ");
            toast(note.textContent, "error");
          } finally { btn.disabled = false; }
        };
      } catch (err) {
        if (el.isConnected) settingsBox.innerHTML = isMissingRpc(err) ? activatingHtml() : errorHtml(rpcErrorText(err, "تعذر تحميل الإعدادات"));
      }
    }

    async function loadOrders() {
      ordersBox.innerHTML = loadingHtml();
      try {
        var data = await rpc("merchant_commerce_orders", { p_limit: 50, p_offset: 0 });
        if (!el.isConnected) return;
        var rows = (data && data.rows) || [];
        ordersBox.innerHTML =
          '<p class="text-xs text-[#735447]">إجمالي الطلبات: ' + E(num((data && data.total_count) || rows.length)) +
          (rows.length >= 50 ? " (يُعرض أحدث 50 طلباً)" : "") + "</p>" +
          (rows.length ? rows.map(merchantOrderCardHtml).join("")
            : '<p class="text-sm text-[#735447] text-center py-6">لا توجد طلبات بعد — ستظهر هنا طلبات السلة وإتمام الطلب فور وصولها.</p>');
        bindMerchantOrders();
        if (window.LamsaReturns) window.LamsaReturns.mountMerchant(ordersBox, client(), toast);
      } catch (err) {
        if (el.isConnected) ordersBox.innerHTML = isMissingRpc(err) ? activatingHtml() : errorHtml(rpcErrorText(err, "تعذر تحميل الطلبات"));
      }
    }

    function bindMerchantOrders() {
      ordersBox.querySelectorAll("[data-shipment-action]").forEach(function (b) {
        b.onclick = async function () {
          var action = b.dataset.shipmentAction;
          var card = b.closest("[data-morder]");
          var carrier = card ? card.querySelector("[data-carrier]").value.trim() : "";
          var tracking = card ? card.querySelector("[data-tracking]").value.trim() : "";
          var reason = null;
          if (action === "returned") {
            reason = window.prompt("سبب الإرجاع (بدون بيانات شخصية):");
            if (reason == null) return;
            reason = reason.trim() || null;
          } else if (!window.confirm("تحديث حالة الطلب إلى «" + label(FULFILLMENT_LABELS, action) + "»؟")) return;
          b.disabled = true;
          try {
            await rpc("merchant_shipment_action", {
              p_order: b.dataset.orderId, p_action: action,
              p_carrier: carrier || null, p_tracking: tracking || null, p_reason: reason
            });
            toast("تم تحديث حالة الطلب ✅");
            void loadOrders();
          } catch (err) {
            b.disabled = false;
            toast(rpcErrorText(err, "تعذر تحديث حالة الطلب"), "error");
          }
        };
      });
      ordersBox.querySelectorAll("[data-verify-payment]").forEach(function (b) {
        b.onclick = async function () {
          var approve = b.dataset.verifyPayment === "1";
          if (!window.confirm(approve
            ? "اعتماد استلام التحويل البنكي لهذا الطلب؟"
            : "رفض إيصال التحويل؟ ستتمكن العميلة من رفع إيصال جديد.")) return;
          b.disabled = true;
          try {
            await rpc("merchant_verify_payment", { p_order: b.dataset.orderId, p_approve: approve });
            toast(approve ? "تم اعتماد الدفع ✅" : "تم رفض الإيصال");
            void loadOrders();
          } catch (err) {
            b.disabled = false;
            toast(rpcErrorText(err, "تعذر تحديث حالة الدفع"), "error");
          }
        };
      });
      ordersBox.querySelectorAll("[data-merchant-invoice]").forEach(function (b) {
        b.onclick = async function () {
          b.disabled = true;
          try {
            var existing = await rpc("get_order_invoice", { p_order: b.dataset.merchantInvoice });
            if (!existing || !existing.invoice) {
              await rpc("issue_order_invoice", { p_order: b.dataset.merchantInvoice });
              toast("تم إصدار الفاتورة 🧾");
              void loadOrders();
            }
            await openInvoice(b.dataset.merchantInvoice, null);
          } catch (err) {
            toast(rpcErrorText(err, "تعذر إصدار الفاتورة"), "error");
          } finally { b.disabled = false; }
        };
      });
    }

    var refresh = el.querySelector("[data-commerce-orders-refresh]");
    if (refresh) refresh.onclick = function () { void loadOrders(); };
    void loadSettings();
    void loadOrders();
  }

  /* ---------- لوحة الإدارة ---------- */

  function countsCardsHtml(title, counts, labels) {
    var entries = counts && typeof counts === "object" ? Object.entries(counts) : [];
    return '<section class="' + CARD + '"><h3 class="font-extrabold text-[#4A332A]">' + E(title) + "</h3>" +
      (entries.length
        ? '<div class="flex flex-wrap gap-2">' + entries.map(function (kv) {
            return '<span class="px-3 py-1.5 rounded-full bg-[#FBF7F2] border border-[#E8DACA] text-xs font-bold">' +
              E(label(labels, kv[0])) + ": " + E(num(kv[1])) + "</span>";
          }).join("") + "</div>"
        : '<p class="text-xs text-[#735447]">لا توجد بيانات بعد.</p>') + "</section>";
  }

  function mountAdminCommerce(el) {
    if (!el) return;
    el.setAttribute("dir", "rtl");
    el.innerHTML = '<div class="flex items-center justify-between gap-2 mb-3">' +
      '<h2 class="text-lg font-extrabold text-[#4A332A]">🛒 إدارة التجارة والمدفوعات</h2>' +
      '<button type="button" data-admin-commerce-refresh class="' + BTN2 + ' !py-2 text-xs">تحديث</button></div>' +
      '<div data-admin-commerce-box class="space-y-4">' + loadingHtml() + "</div>";
    var box = el.querySelector("[data-admin-commerce-box]");

    async function load() {
      box.innerHTML = loadingHtml();
      var data;
      try {
        data = await rpc("admin_commerce_overview");
      } catch (err) {
        if (el.isConnected) box.innerHTML = isMissingRpc(err) ? activatingHtml() : errorHtml(rpcErrorText(err, "تعذر تحميل نظرة التجارة"));
        return;
      }
      if (!el.isConnected) return;
      data = data || {};
      var late = Array.isArray(data.late_shipments) ? data.late_shipments.length : Number(data.late_shipments) || 0;
      var flags = data.price_flags || [];
      var ledger = data.ledger_totals || [];
      box.innerHTML =
        '<div class="grid grid-cols-2 sm:grid-cols-4 gap-3">' +
        '<div class="' + CARD + ' text-center"><div class="text-2xl font-extrabold text-[#6D1A36]">' + E(num(late)) + '</div><div class="text-xs font-bold">شحنات متأخرة</div></div>' +
        '<div class="' + CARD + ' text-center"><div class="text-2xl font-extrabold text-[#6D1A36]">' + E(commissionText(data.commission_rate)) + '</div><div class="text-xs font-bold">عمولة المنصة</div></div>' +
        '<div class="' + CARD + ' text-center"><div class="text-2xl font-extrabold text-[#6D1A36]">' + E(num(flags.length)) + '</div><div class="text-xs font-bold">تنبيهات أسعار</div></div>' +
        '<div class="' + CARD + ' text-center"><div class="text-base font-extrabold ' + (data.gateway_enabled ? "text-emerald-700" : "text-amber-700") + '">' +
        (data.gateway_enabled ? "مفعّلة ✅" : "معطّلة ⏳") + '</div><div class="text-xs font-bold">بوابة الدفع الإلكتروني</div></div>' +
        "</div>" +
        (data.gateway_enabled ? "" :
          '<div class="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-sm font-bold text-amber-900">' +
          "الدفع الإلكتروني معطّل حتى اكتمال التسجيل الرسمي وربط بوابة الدفع — تعمل حالياً طرق: الدفع عند الاستلام، واتساب، والتحويل البنكي بالإيصال.</div>") +
        countsCardsHtml("💳 الطلبات حسب حالة الدفع", data.payment_counts, PAYMENT_STATUS_LABELS) +
        countsCardsHtml("🚚 الطلبات حسب حالة الشحن", data.fulfillment_counts, FULFILLMENT_LABELS) +
        '<section class="' + CARD + '"><h3 class="font-extrabold text-[#4A332A]">📒 إجماليات دفتر الأستاذ</h3>' +
        (ledger.length
          ? '<div class="overflow-x-auto"><table class="w-full text-xs"><thead><tr class="text-right border-b border-[#E8DACA]">' +
            "<th class=\"py-1\">العملة</th><th>النوع</th><th>الإجمالي</th></tr></thead><tbody>" +
            ledger.map(function (r) {
              return '<tr class="border-b border-[#F3EAE0]"><td class="py-1 font-bold">' + E(r.currency) + "</td><td>" +
                E(label(LEDGER_LABELS, r.entry_type)) + "</td><td>" + money(r.total, r.currency) + "</td></tr>";
            }).join("") + "</tbody></table></div>"
          : '<p class="text-xs text-[#735447]">لا توجد قيود بعد.</p>') + "</section>" +
        '<section class="' + CARD + '"><h3 class="font-extrabold text-[#4A332A]">⚠️ تنبيهات الأسعار</h3>' +
        (flags.length
          ? '<div class="overflow-x-auto"><table class="w-full text-xs"><thead><tr class="text-right border-b border-[#E8DACA]">' +
            "<th class=\"py-1\">المنتج</th><th>المتجر</th><th>السعر</th><th>السبب</th></tr></thead><tbody>" +
            flags.map(function (f) {
              return '<tr class="border-b border-[#F3EAE0]"><td class="py-1 font-bold">' + E(f.name) + "</td><td>" + E(f.store_name || "") +
                "</td><td>" + money(f.price, f.currency) + "</td><td>" + E(f.reason || "") + "</td></tr>";
            }).join("") + "</tbody></table></div>"
          : '<p class="text-xs text-[#735447]">لا توجد أسعار مريبة حالياً ✅</p>') + "</section>" +
        '<section class="' + CARD + '"><h3 class="font-extrabold text-[#4A332A]">⚙️ نسبة عمولة المنصة</h3>' +
        '<form data-commission-form class="flex flex-wrap items-end gap-2">' +
        '<label class="text-xs font-bold flex-1 min-w-[160px]">النسبة ٪ (الحالية: ' + E(commissionText(data.commission_rate)) + ")" +
        '<input name="commission_rate" type="number" min="0" max="100" step="0.01" required value="' + E(data.commission_rate == null ? "" : data.commission_rate) +
        '" dir="ltr" class="' + FIELD + '" /></label>' +
        '<button type="submit" class="' + BTN + '">حفظ العمولة</button></form>' +
        '<p class="text-xs text-[#735447]">الوحدة نقاط مئوية: إدخال 5 يعني عمولة 5٪ (على طلب بقيمة 100 تكون العمولة 5). إدخال 0.05 يعني 0.05٪ فقط.</p>' +
        '<p data-commission-note role="status" class="text-sm font-bold"></p></section>';

      var form = box.querySelector("[data-commission-form]");
      if (form) form.onsubmit = async function (e) {
        e.preventDefault();
        var value = numberOrNull(new FormData(form).get("commission_rate"));
        var note = box.querySelector("[data-commission-note]");
        if (value == null || value < 0 || value > 100) { note.textContent = "أدخلي نسبة بين 0 و100 (5 تعني 5٪)."; return; }
        if (value > 0 && value <= 1 && !window.confirm("النسبة المدخلة " + value + "٪ (أقل من أو تساوي 1٪). إن كنت تقصدين " + (value * 100) + "٪ فألغِي وعدّلي القيمة. متابعة الحفظ؟")) return;
        var btn = form.querySelector("button[type=submit]");
        btn.disabled = true;
        try {
          await rpc("admin_set_platform_setting", { p_key: "commission_rate", p_value: value });
          note.textContent = "✅ تم حفظ نسبة العمولة: " + commissionText(value);
          toast("تم حفظ نسبة العمولة ✅");
          void load();
        } catch (err) {
          note.textContent = rpcErrorText(err, "تعذر حفظ العمولة");
          toast(note.textContent, "error");
        } finally { btn.disabled = false; }
      };
    }

    var refresh = el.querySelector("[data-admin-commerce-refresh]");
    if (refresh) refresh.onclick = function () { void load(); };
    void load();
  }

  /* ---------- الربط مع واجهة index.html ---------- */

  function injectProductCartButton() {
    var contact = byId("productContactBtn");
    if (!contact || contact.dataset.commerceCartInjected) return;
    var product = productFromDataset(contact.dataset);
    if (!product) return; /* لا بيانات منتج على الزر — نتخطى بهدوء */
    contact.dataset.commerceCartInjected = "1";
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "w-full py-2.5 rounded-xl font-bold text-sm bg-[#EFE0C3] text-[#4A332A] border border-[#C89D54]/60 mt-2";
    btn.textContent = "🛒 أضف للسلة";
    btn.onclick = function () { void addToCart(product); };
    contact.insertAdjacentElement("afterend", btn);
  }

  var domCheckQueued = false;
  function scheduleDomCheck() {
    if (domCheckQueued) return;
    domCheckQueued = true;
    requestAnimationFrame(function () {
      domCheckQueued = false;
      var btn = byId("cartBtn");
      if (btn && !btn.querySelector("[data-commerce-badge]")) {
        ensureBadge();
        void refreshBadge();
      }
      injectProductCartButton();
      var u = user();
      var uid = u && u.auth_user_id ? u.auth_user_id : null;
      if (uid !== lastUserId) {
        lastUserId = uid;
        void refreshBadge();
      }
    });
  }

  document.addEventListener("click", function (e) {
    var target = e.target && e.target.closest ? e.target : null;
    if (!target) return;
    var cartBtn = target.closest("#cartBtn");
    if (cartBtn) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      void openCart();
      return;
    }
    var addBtn = target.closest("[data-add-cart]");
    if (addBtn) {
      e.preventDefault();
      var product = productFromDataset(addBtn.dataset);
      if (product) void addToCart(product);
      else toast("تعذر تحديد المنتج", "error");
    }
  }, true);

  window.addEventListener("storage", function (e) {
    if (e.key === GUEST_KEY && !isLoggedIn()) paintBadge(guestCount());
  });

  if (document.body && typeof MutationObserver === "function") {
    new MutationObserver(scheduleDomCheck).observe(document.body, { childList: true, subtree: true });
  }
  scheduleDomCheck();
  void refreshBadge();

  window.LamsaCommerce = {
    openCart: openCart,
    openCheckout: openCheckout,
    openMyOrders: openMyOrders,
    openInvoice: openInvoice,
    addToCart: addToCart,
    refreshBadge: refreshBadge,
    mountMerchantCommerce: mountMerchantCommerce,
    mountAdminCommerce: mountAdminCommerce
  };
})();
