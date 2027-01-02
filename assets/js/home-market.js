/* G107: طبقة السوق المفتوح في الرئيسية؛ قراءة فقط من Supabase دون بيانات تجريبية. */
(function () {
  "use strict";

  var CULTURE_CATEGORIES = [
    "عطور وبخور",
    "الثوب السوداني",
    "باقات العروس والجرتق",
    "هاند ميد",
    "أكل وأسر منتجة"
  ];

  function client() {
    try { return supabaseClient; } catch (e) { return null; }
  }

  function escapeValue(value) {
    try { return esc(value == null ? "" : String(value)); } catch (e) {
      return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) {
        return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
      });
    }
  }

  function ratingRows(value) {
    var rows = [];
    if (Array.isArray(value)) rows = value;
    else if (value && typeof value === "object") {
      Object.keys(value).forEach(function (key) {
        var row = value[key];
        if (row && typeof row === "object") rows.push(Object.assign({ merchant_id: key }, row));
      });
    }
    return rows.map(function (row) {
      return {
        merchant_id: row.merchant_id || row.id || row.store_id,
        avg: Number(row.avg || row.average || row.average_rating || 0),
        count: Number(row.count || row.rating_count || row.total || 0)
      };
    }).filter(function (row) { return row.merchant_id && row.count > 0 && row.avg > 0; });
  }

  function validFeatured(merchant) {
    if (!merchant || !merchant.is_featured || !merchant.avatar_url) return false;
    if (!merchant.featured_until) return true;
    return String(merchant.featured_until) >= new Date().toISOString().slice(0, 10);
  }

  function imageHtml(url, alt, className) {
    return url ? '<img src="' + escapeValue(url) + '" alt="' + escapeValue(alt) + '" loading="lazy" class="' + className + '" />' : "";
  }

  function priceHtml(product) {
    return '<div class="hm-price">' + escapeValue(product.price) + ' ' + escapeValue(product.currency) + '</div>';
  }

  function section(title, body, extraClass) {
    return '<section class="hm-section ' + (extraClass || "") + '"><div class="hm-section-head"><h2>' + title + '</h2></div>' + body + '</section>';
  }

  function categoryStrip(products) {
    var names = [];
    products.forEach(function (product) {
      var category = String(product.category || "").trim();
      if (category && names.indexOf(category) < 0) names.push(category);
    });
    if (!names.length) return "";
    return section("أقسام المنتجات", '<div class="hm-scroll hm-category-scroll">' + names.map(function (name) {
      return '<a href="/store?cat=' + encodeURIComponent(name) + '" data-nav="shop" class="hm-category-chip"><span>' + escapeValue(name) + '</span><b>عرض المنتجات</b></a>';
    }).join("") + '</div>');
  }

  function productCard(product) {
    return '<a href="/store?product=' + encodeURIComponent(product.id) + '" class="hm-product-card">' +
      (product.image_url ? imageHtml(product.image_url, product.name, "hm-product-image") : '<div class="hm-product-placeholder">🛍️</div>') +
      '<div class="hm-card-content"><h3>' + escapeValue(product.name) + '</h3>' + priceHtml(product) + '</div></a>';
  }

  var HOME_GROUP_ORDER = ["عطور وبخور", "أزياء وعبايات", "الثوب السوداني", "مفروشات"];
  var HOME_PRODUCER_CATS = ["أكل وأسر منتجة", "أطعمة سودانية", "هاند ميد"];
  function homeCatOf(product) {
    return String((product && product.category) || "").trim() || "أخرى";
  }
  function latestProducts(products) {
    if (!products.length) return "";
    var used = {};
    var blocks = [];
    function addBlock(title, items) {
      if (!items.length) return;
      items.forEach(function (product) { used[String(product.id)] = 1; });
      blocks.push({ title: title, items: items });
    }
    HOME_GROUP_ORDER.forEach(function (category) {
      addBlock(category, products.filter(function (product) { return !used[String(product.id)] && homeCatOf(product) === category; }).slice(0, 4));
    });
    /* أي تصنيف آخر له منتجات منشورة يظهر له قسمه، مرتبًا بأحدث منتج فيه،
       فالمنتج الجديد يظهر فورًا مهما كان تصنيفه ولا يبقى القسم ثابتًا. */
    var dynamicCats = [];
    products.forEach(function (product) {
      var category = homeCatOf(product);
      if (HOME_GROUP_ORDER.indexOf(category) < 0 && HOME_PRODUCER_CATS.indexOf(category) < 0 && dynamicCats.indexOf(category) < 0) dynamicCats.push(category);
    });
    dynamicCats.slice(0, 8).forEach(function (category) {
      addBlock(category === "أخرى" ? "جديد المتاجر" : category,
        products.filter(function (product) { return !used[String(product.id)] && homeCatOf(product) === category; }).slice(0, 4));
    });
    addBlock("الأسر المنتجة", products.filter(function (product) { return !used[String(product.id)] && HOME_PRODUCER_CATS.indexOf(homeCatOf(product)) >= 0; }).slice(0, 4));
    var html = blocks.map(function (block) {
      return '<div class="hm-subhead" style="font-size:13px;font-weight:800;color:#4A332A;margin:12px 0 6px">' + escapeValue(block.title) + '</div>' +
        '<div class="hm-product-grid">' + block.items.map(productCard).join('') + '</div>';
    });
    return section("وصل حديثاً", html.join(""));
  }

  function featuredStores(merchants) {
    if (!merchants.length) return "";
    return section("متاجر مميزة", '<div class="hm-scroll hm-store-scroll">' + merchants.map(function (merchant) {
      var name = merchant.business_name || merchant.display_name || "البائع";
      return '<button type="button" data-home-market-store="' + escapeValue(merchant.id) + '" class="hm-store-card">' +
        imageHtml(merchant.avatar_url, name, "hm-store-image") +
        '<strong>' + escapeValue(name) + '</strong>' +
        (merchant.city ? '<span>📍 ' + escapeValue(merchant.city) + '</span>' : '') +
        '</button>';
    }).join("") + '</div>');
  }

  function cultureCards(products) {
    var cards = CULTURE_CATEGORIES.map(function (category) {
      var match = products.filter(function (product) { return product.category === category && product.image_url; })[0];
      return match ? { category: category, product: match } : null;
    }).filter(Boolean);
    if (cards.length < 2) return "";
    return section("اكتشف الثقافة السودانية", '<div class="hm-culture-grid">' + cards.slice(0, 6).map(function (card) {
      return '<a href="/store?cat=' + encodeURIComponent(card.category) + '" data-nav="shop" class="hm-culture-card">' +
        imageHtml(card.product.image_url, card.category, "hm-culture-image") +
        '<span>' + escapeValue(card.category) + '</span><b>اكتشف المنتجات ←</b></a>';
    }).join("") + '</div>');
  }

  function topRatedStores(merchants, ratings) {
    var byId = {};
    ratings.forEach(function (rating) { byId[String(rating.merchant_id)] = rating; });
    var list = merchants.map(function (merchant) {
      var rating = byId[String(merchant.id)];
      return rating ? { merchant: merchant, rating: rating } : null;
    }).filter(Boolean).sort(function (a, b) {
      return b.rating.avg - a.rating.avg || b.rating.count - a.rating.count;
    }).slice(0, 8);
    if (!list.length) return "";
    return section("الأعلى تقييماً", '<div class="hm-scroll hm-rated-scroll">' + list.map(function (item) {
      var name = item.merchant.business_name || item.merchant.display_name || "البائع";
      return '<button type="button" data-home-market-store="' + escapeValue(item.merchant.id) + '" class="hm-rated-card">' +
        (item.merchant.avatar_url ? imageHtml(item.merchant.avatar_url, name, "hm-rated-image") : '<span class="hm-rated-placeholder">★</span>') +
        '<strong>' + escapeValue(name) + '</strong><span class="hm-rating">★ ' + item.rating.avg.toFixed(1) + ' <small>(' + item.rating.count + ' تقييم)</small></span>' +
        (item.merchant.city ? '<span class="hm-muted">' + escapeValue(item.merchant.city) + '</span>' : '') +
        '</button>';
    }).join("") + '</div>');
  }

  function bindStores(root) {
    root.querySelectorAll("[data-home-market-store]").forEach(function (button) {
      button.onclick = function () {
        try {
          navigate("shop", { shopMerchant: button.dataset.homeMarketStore, productId: null });
          window.scrollTo({ top: 0, behavior: "smooth" });
        } catch (e) {}
      };
    });
  }

  async function init() {
    var root = document.getElementById("homeMarket");
    var sb = client();
    if (!root || !sb || root.dataset.loading === "1") return;
    root.dataset.loading = "1";
    try {
      var productResponse = await sb.from("products")
        .select("id, merchant_id, name, description, category, price, currency, image_url, created_at, status")
        .eq("status", "published")
        .order("created_at", { ascending: false })
        .limit(300);
      if (productResponse.error) return;
      var products = productResponse.data || [];
      var merchantIds = Array.from(new Set(products.map(function (product) { return product.merchant_id; }).filter(Boolean)));
      var merchantResponse = merchantIds.length ? await sb.from("merchants")
        .select("id, business_name, display_name, city, avatar_url, is_featured, featured_until, verification_status, is_available")
        .eq("is_available", true)
        .in("id", merchantIds) : { data: [], error: null };
      var merchants = merchantResponse.data || [];
      var merchantById = {};
      merchants.forEach(function (merchant) { merchantById[String(merchant.id)] = merchant; });
      if (!merchantResponse.error) products = products.filter(function (product) { return merchantById[String(product.merchant_id)]; });

      var featuredResponse = await sb.from("merchants")
        .select("id, business_name, display_name, city, avatar_url, is_featured, featured_until, verification_status")
        .eq("verification_status", "approved")
        .eq("is_available", true)
        .eq("is_featured", true)
        .not("avatar_url", "is", null)
        .limit(100);
      var featured = (featuredResponse.data || []).filter(validFeatured);

      var ratingResponse = merchantIds.length ? await sb.rpc("stores_rating_summary", { p_merchant_ids: merchantIds }) : { data: null, error: null };
      var ratings = ratingRows(ratingResponse.data);
      var approvedForRatings = merchants.filter(function (merchant) { return merchant.verification_status === "approved"; });
      var rated = topRatedStores(approvedForRatings, ratings);

      if (!root.isConnected) return;
      root.innerHTML = categoryStrip(products) + latestProducts(products) + featuredStores(featured) + cultureCards(products) + rated;
      bindStores(root);
    } catch (e) {
      if (root.isConnected) root.innerHTML = "";
    }
  }

  window.homeMarketInit = init;
}());
