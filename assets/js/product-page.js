/* صفحة تفاصيل المنتج المستقلة: تربط بطاقات المتجر بصفحة قابلة للمشاركة وتعيد استخدام وظائف index.html الحالية. */
(function () {
  "use strict";

  var pendingProduct = null;
  var invalidHandled = "";
  var ratingCache = {};

  function state() {
    try { return appState; } catch (e) { return {}; }
  }

  function products() {
    try { return Array.isArray(shopData) ? shopData : []; } catch (e) { return []; }
  }

  function client() {
    try { return supabaseClient; } catch (e) { return null; }
  }

  function escValue(value) {
    try { return esc(value == null ? "" : String(value)); } catch (e) {
      return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; });
    }
  }

  function toast(message, kind) {
    if (typeof showToast === "function") showToast(message, kind);
  }

  function productIdFromUrl() {
    try { return new URLSearchParams(window.location.search).get("product") || ""; } catch (e) { return ""; }
  }

  function currentProductId() {
    var s = state();
    return String(s.productId || productIdFromUrl() || "");
  }

  function productUrl(id) {
    return "https://www.sudanesetouch.com/store?product=" + encodeURIComponent(id);
  }

  function routeToProduct(id) {
    if (!id || typeof navigate !== "function") return;
    navigate("shop", { productId: String(id), shopMerchant: null });
  }

  function routeToStore(merchantId) {
    if (typeof navigate !== "function") return;
    navigate("shop", { productId: null, shopMerchant: merchantId || null });
  }

  function bindCards(grid) {
    if (!grid) return;
    grid.querySelectorAll("[data-product-id]").forEach(function (button) {
      button.onclick = function () { routeToProduct(button.dataset.productId); };
    });
  }

  function renderRating(product, box) {
    var summary = product && (product.rating_summary || product.rating || product.ratings);
    if (!summary || !box || typeof rtLine !== "function") return;
    box.innerHTML = '<span class="text-xs text-[#735447]">⭐ تقييم المنتج: </span>' + rtLine(summary);
  }

  async function loadRating(product, box) {
    var sb = client();
    if (!product || !box || !sb || typeof rtLine !== "function") return;
    var key = String(product.id);
    if (ratingCache[key]) { renderRating({ rating_summary: ratingCache[key] }, box); return; }
    try {
      var response = await sb.rpc("products_rating_summary", { p_merchant_id: product.merchant_id });
      var summary = response && response.data && response.data[key];
      if (!summary) return;
      ratingCache[key] = summary;
      if (box.isConnected) renderRating({ rating_summary: summary }, box);
    } catch (e) {}
  }

  function productCard(product) {
    return '<button type="button" data-product-id="' + escValue(product.id) + '" class="text-right glass-card rounded-2xl overflow-hidden hover:-translate-y-0.5 transition">' +
      (product.image_url ? '<img src="' + escValue(product.image_url) + '" alt="' + escValue(product.name) + '" loading="lazy" class="w-full h-32 object-cover" />' : '<div class="w-full h-32 bg-gradient-to-br from-[#EFE0C3] to-[#D9B87C] flex items-center justify-center text-3xl">🛍️</div>') +
      '<div class="p-3"><div class="font-extrabold text-sm text-[#4A332A]">' + escValue(product.name) + '</div>' + (typeof window.audienceBadgeHtml === "function" ? window.audienceBadgeHtml(product) : "") + '<div class="text-xs text-[#6D1A36] font-bold mt-1">' + escValue(product.price) + ' ' + escValue(product.currency) + '</div></div></button>';
  }

  function renderProduct(product) {
    var main = document.getElementById("appMain");
    if (!main || !product) return;
    var sold = product.status === "sold";
    var others = products().filter(function (p) { return p.merchant_id === product.merchant_id && String(p.id) !== String(product.id); }).slice(0, 4);
    var ratingHtml = (product.rating_summary || product.rating || product.ratings) && typeof rtLine === "function" ? '<div id="productRating" class="mt-2">' + '<span class="text-xs text-[#735447]">⭐ تقييم المنتج: </span>' + rtLine(product.rating_summary || product.rating || product.ratings) + '</div>' : '<div id="productRating" class="mt-2"></div>';
    var image = '<div class="relative aspect-square w-full max-w-[420px] sm:max-w-[480px] max-h-[420px] sm:max-h-[480px] mx-auto overflow-hidden rounded-2xl bg-[#FBF7F2]">' +
      (product.image_url ? '<img src="' + escValue(product.image_url) + '" alt="" aria-hidden="true" class="absolute inset-0 w-full h-full object-cover scale-110 blur-2xl opacity-30" />' +
        '<img src="' + escValue(product.image_url) + '" alt="' + escValue(product.name) + '" class="relative z-10 w-full h-full object-contain" />' : '<div class="relative z-10 w-full h-full flex items-center justify-center text-6xl">🛍️</div>') +
      '</div>';
    main.innerHTML = '<section class="max-w-4xl mx-auto px-4 py-6 space-y-5">' +
      '<div class="flex flex-wrap items-center justify-between gap-2"><button type="button" id="productBackBtn" class="px-3 py-2 rounded-xl bg-white border border-[#E8DACA] text-sm font-bold text-[#4A332A]">← رجوع</button><button type="button" id="productShareBtn" class="px-3 py-2 rounded-xl bg-white border border-[#E8DACA] text-sm font-bold text-[#4A332A]">مشاركة</button></div>' +
      '<article class="glass-card rounded-2xl overflow-hidden sm:grid sm:grid-cols-2"><div class="p-3 sm:p-5 flex items-start">' + image + '</div><div class="p-4 sm:p-6 space-y-3 min-w-0">' +
      '<h1 class="text-2xl font-extrabold text-[#4A332A]">' + escValue(product.name) + '</h1>' + (typeof window.audienceBadgeHtml === "function" ? window.audienceBadgeHtml(product) : "") +
      '<div class="flex flex-wrap items-center gap-2"><span class="text-xl font-extrabold text-[#6D1A36]">' + escValue(product.price) + ' ' + escValue(product.currency) + '</span><span class="px-2 py-1 rounded-full text-xs font-bold ' + (sold ? 'bg-[#EFE0C3] text-[#735447]' : 'bg-emerald-100 text-emerald-800') + '">' + (sold ? 'تم البيع' : 'متاح') + '</span></div>' +
      ratingHtml + (sold ? '<div class="py-2 rounded-xl text-center text-sm font-bold bg-[#EFE0C3] text-[#735447]">هذا المنتج تم بيعه</div>' : '<button type="button" id="productContactBtn" class="btn-primary w-full py-2.5 rounded-xl font-bold text-sm">📞 تواصل مع البائع</button>') +
      '<div class="p-3 rounded-xl bg-white border border-[#E8DACA]"><button type="button" id="productMerchantBtn" class="font-extrabold text-[#4A332A] underline">' + escValue(product.merchantName || 'البائع') + '</button>' + (product.merchantCity ? '<div class="text-xs text-[#735447] mt-1">📍 ' + escValue(product.merchantCity) + '</div>' : '') + '</div>' +
      '<p class="text-sm leading-relaxed text-[#4A332A] whitespace-pre-wrap">' + escValue(product.description || 'لا يوجد وصف لهذا المنتج.') + '</p>' +
      '</div></article>' +
      (others.length ? '<section><h2 class="text-lg font-extrabold text-[#4A332A] mb-3">منتجات أخرى من نفس المتجر</h2><div class="grid grid-cols-2 sm:grid-cols-4 gap-3">' + others.map(productCard).join('') + '</div></section>' : '') +
      '</section>';
    document.title = product.name + " | سودانيز تاتش";
    var back = document.getElementById("productBackBtn");
    if (back) back.onclick = function () { if (typeof history !== "undefined" && history.length > 1) history.back(); else routeToStore(null); };
    var share = document.getElementById("productShareBtn");
    if (share) share.onclick = async function () {
      var url = productUrl(product.id);
      try {
        if (navigator.share) { await navigator.share({ title: product.name + " | سودانيز تاتش", text: product.name, url: url }); return; }
        await navigator.clipboard.writeText(url); toast("تم نسخ رابط المنتج");
      } catch (e) { if (e && e.name !== "AbortError") toast("تعذر مشاركة الرابط", "error"); }
    };
    var merchant = document.getElementById("productMerchantBtn");
    if (merchant) merchant.onclick = function () { routeToStore(product.merchant_id); };
    var contact = document.getElementById("productContactBtn");
    if (contact) contact.onclick = function () { if (typeof showMerchantContact === "function") showMerchantContact(product.merchant_id, product.merchantName || "البائع", { id: product.id, name: product.name, price: product.price, currency: product.currency }); };
    bindCards(main);
    void loadRating(product, document.getElementById("productRating"));
  }

  function showProductFromRoute() {
    var pathname = window.location.pathname.replace(/\/$/, "") || "/";
    if (pathname !== "/store") return false;
    var id = currentProductId();
    if (!id) return false;
    var product = products().find(function (p) { return String(p.id) === String(id) && ["published", "sold"].includes(p.status); });
    if (!product) {
      if (invalidHandled !== id && products().length) {
        invalidHandled = id;
        toast("المنتج غير متاح", "error");
        routeToStore(null);
      }
      return false;
    }
    pendingProduct = id;
    renderProduct(product);
    return true;
  }

  window.productPageQuery = function (s) {
    var params = new URLSearchParams(window.location.search);
    params.delete("product");
    var id = s && s.productId ? String(s.productId) : "";
    if (id) params.set("product", id);
    var query = params.toString();
    return query ? "?" + query : "";
  };
  window.productPageBindCards = bindCards;
  window.productPageRouteHook = showProductFromRoute;
  window.productPageDataReady = function () { showProductFromRoute(); };

  var grid = document.getElementById("shopGrid");
  if (grid) bindCards(grid);
  setTimeout(function () { showProductFromRoute(); }, 0);
})();
