/* قسم المطاعم — مرحلة أولى: بنية جاهزة دون بيانات وهمية.
   البيانات الحقيقية تأتي لاحقًا من قاعدة البيانات بعد تسجيل المطاعم واعتمادها؛
   حتى ذلك الحين القائمة فارغة وتظهر حالة الإطلاق التجريبي ودعوة التسجيل. */
(function (global) {
  "use strict";

  var OFFICIAL_WHATSAPP = "966550028319";
  var SITE = "https://www.sudanesetouch.com";

  /* شكل سجل المطعم الجاهز للربط لاحقًا:
     { slug, name, tagline, city, district, country, description, cover_url, logo_url,
       brand_color:"#6D1A36", photos:[],
       menu:[{category, items:[{name, description, price, currency, image_url}]}],
       whatsapp, map_url, instagram_url, address, hours, delivery, reservation,
       story, reviews:[{quote, source, url}], faqs:[[سؤال, إجابة]] }
     صفحة المطعم موقع كامل بهوية المطعم داخل سودانيز تاتش؛ يسهل تكييف شكلها
     مع مثال رؤي بتغيير الهوية/الألوان والترتيب دون إعادة بناء البنية. */
  var RESTAURANTS = [];

  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function waLink(number, text) {
    return "https://wa.me/" + String(number || OFFICIAL_WHATSAPP).replace(/\D/g, "") +
      "?text=" + encodeURIComponent(text);
  }

  function registerLink() {
    return waLink(OFFICIAL_WHATSAPP,
      "السلام عليكم، عندي مطعم وأرغب في تسجيله في قسم المطاعم بسودانيز تاتش ضمن تجربة الإطلاق.");
  }

  function restaurantUrl(r) {
    return SITE + "/restaurants/" + encodeURIComponent(r.slug);
  }

  function qrUrl(r) {
    return "https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=8&data=" +
      encodeURIComponent(restaurantUrl(r));
  }

  function cities(list) {
    var out = [];
    (list || []).forEach(function (r) {
      if (r.city && out.indexOf(r.city) < 0) out.push(r.city);
    });
    return out;
  }

  function filterRestaurants(list, query, city) {
    var q = String(query || "").trim();
    return (list || []).filter(function (r) {
      if (city && r.city !== city) return false;
      if (!q) return true;
      return (r.name + " " + (r.city || "") + " " + (r.district || "") + " " +
        (r.description || "")).indexOf(q) >= 0;
    });
  }

  function cardHtml(r) {
    return '<article class="sec-card">' +
      (r.cover_url ? '<img class="sec-card-img" src="' + esc(r.cover_url) + '" alt="' + esc(r.name) + '" loading="lazy">' : '<div class="sec-card-img sec-card-placeholder" aria-hidden="true">🍽️</div>') +
      '<div class="sec-card-body"><h3>' + esc(r.name) + "</h3>" +
      '<p class="sec-meta">📍 ' + esc([r.city, r.district].filter(Boolean).join(" · ")) + "</p>" +
      (r.description ? '<p class="sec-desc">' + esc(r.description) + "</p>" : "") +
      '<div class="sec-actions"><a class="sec-btn" href="/restaurants/' + encodeURIComponent(r.slug) + '">المنيو والحجز</a>' +
      (r.map_url ? '<a class="sec-btn sec-btn-ghost" href="' + esc(r.map_url) + '" target="_blank" rel="noopener noreferrer">الموقع</a>' : "") +
      "</div></div></article>";
  }

  function emptyHtml() {
    return '<div class="sec-empty">' +
      '<div class="sec-empty-icon" aria-hidden="true">🍽️</div>' +
      "<h2>أول المطاعم قريبًا</h2>" +
      "<p>نجهّز قسم المطاعم بتجربة إطلاق مع <strong>خمسة مطاعم</strong> قبل رمضان: " +
      "لكل مطعم صفحة خاصة فيها المنيو بصور الأكل والشراب والأسعار، وحجز طاولة، ودليفري، " +
      "والموقع على الخريطة، وباركود QR على الطاولات يفتح صفحة المطعم مباشرة.</p>" +
      '<div class="sec-actions sec-actions-center">' +
      '<a class="sec-btn" href="' + registerLink() + '" target="_blank" rel="noopener noreferrer">سجّل مطعمك في التجربة</a>' +
      '<a class="sec-btn sec-btn-ghost" href="/contact">تواصل معنا</a></div></div>';
  }

  function listHtml(list) {
    list = list || RESTAURANTS;
    var cs = cities(list);
    var out = '<div class="sec-tools">' +
      '<input id="restSearch" type="search" placeholder="ابحث عن مطعم أو حي" aria-label="بحث المطاعم">' +
      '<select id="restCity" aria-label="فلترة بالمدينة"><option value="">كل المدن</option>' +
      cs.map(function (c) { return '<option value="' + esc(c) + '">' + esc(c) + "</option>"; }).join("") +
      "</select></div>";
    out += '<div id="restGrid" class="sec-grid">' +
      (list.length ? list.map(cardHtml).join("") : emptyHtml()) + "</div>";
    return out;
  }

  function menuHtml(r) {
    if (!r.menu || !r.menu.length) {
      return '<p class="sec-desc">المنيو يُنشر هنا بصور الأصناف وأسعارها فور اعتماد المطعم.</p>';
    }
    return r.menu.map(function (group) {
      return '<h3 id="menu-' + esc(group.category) + '">' + esc(group.category) + '</h3><div class="sec-menu">' +
        (group.items || []).map(function (item) {
          return '<div class="sec-menu-item">' +
            (item.image_url ? '<img src="' + esc(item.image_url) + '" alt="' + esc(item.name) + '" loading="lazy">' : '<div class="sec-menu-placeholder" aria-hidden="true">🍲</div>') +
            '<div class="sec-menu-text"><strong>' + esc(item.name) + "</strong>" +
            (item.description ? "<p>" + esc(item.description) + "</p>" : "") + "</div>" +
            '<span class="sec-price">' + esc(item.price) + " " + esc(item.currency || "") + "</span></div>";
        }).join("") + "</div>";
    }).join("");
  }

  function safeColor(c) {
    return /^#[0-9a-fA-F]{6}$/.test(String(c || "")) ? c : "#6D1A36";
  }

  /* صفحة مطعم كاملة بهويته كأنها موقعه براه، داخل سودانيز تاتش:
     العميل يمسح باركود الطاولة فيدخلها، يتصفح المنيو كاملًا داخلها،
     ولما يطلع منها يجد السوق والمنتجات والخدمات. */
  function detailHtml(r) {
    if (!r) {
      return '<div class="sec-empty"><div class="sec-empty-icon" aria-hidden="true">🍽️</div>' +
        "<h2>هذا المطعم غير موجود بعد</h2>" +
        "<p>قسم المطاعم في مرحلة الإطلاق التجريبي، وأول خمسة مطاعم تظهر صفحاتها هنا قبل رمضان.</p>" +
        '<div class="sec-actions sec-actions-center"><a class="sec-btn" href="/restaurants">قسم المطاعم</a>' +
        '<a class="sec-btn sec-btn-ghost" href="' + registerLink() + '" target="_blank" rel="noopener noreferrer">سجّل مطعمك</a></div></div>';
    }
    var number = r.whatsapp || OFFICIAL_WHATSAPP;
    var color = safeColor(r.brand_color);
    var cats = (r.menu || []).map(function (g) { return g.category; });
    return '<article class="sec-detail sec-restaurant-site" style="--rest-brand:' + color + '">' +
      '<header class="sec-rest-hero">' +
      (r.cover_url ? '<img class="sec-cover" src="' + esc(r.cover_url) + '" alt="' + esc(r.name) + '">' : "") +
      '<div class="sec-rest-head">' +
      (r.logo_url ? '<img class="sec-rest-logo" src="' + esc(r.logo_url) + '" alt="شعار ' + esc(r.name) + '">' : '<div class="sec-rest-logo sec-card-placeholder" aria-hidden="true">🍽️</div>') +
      "<div><h1>" + esc(r.name) + "</h1>" +
      (r.tagline ? '<p class="sec-rest-tagline">' + esc(r.tagline) + "</p>" : "") +
      '<p class="sec-meta">📍 ' + esc([r.country, r.city, r.district, r.address].filter(Boolean).join(" · ")) +
      (r.hours ? " · 🕐 " + esc(r.hours) : "") + "</p></div></div>" +
      (r.description ? '<p class="sec-desc">' + esc(r.description) + "</p>" : "") +
      '<div class="sec-actions">' +
      '<a class="sec-btn sec-btn-brand" href="' + waLink(number, "السلام عليكم، أرغب في حجز طاولة في مطعم " + r.name + " عبر سودانيز تاتش.") + '" target="_blank" rel="noopener noreferrer">حجز طاولة واتساب</a>' +
      '<a class="sec-btn sec-btn-brand" href="' + waLink(number, "السلام عليكم، أرغب في طلب دليفري من مطعم " + r.name + " عبر سودانيز تاتش.") + '" target="_blank" rel="noopener noreferrer">طلب دليفري واتساب</a>' +
      '<a class="sec-btn sec-btn-brand" href="' + waLink(number, "السلام عليكم، أرغب في طلب سفري من مطعم " + r.name + " عبر سودانيز تاتش. الأصناف والكميات: … وقت الاستلام المفضل: … ملاحظاتي: …") + '" target="_blank" rel="noopener noreferrer">طلب سفري واتساب</a>' +
      (r.map_url ? '<a class="sec-btn sec-btn-ghost" href="' + esc(r.map_url) + '" target="_blank" rel="noopener noreferrer">الاتجاهات</a>' : "") +
      (r.instagram_url ? '<a class="sec-btn sec-btn-ghost" href="' + esc(r.instagram_url) + '" target="_blank" rel="noopener noreferrer">إنستجرام</a>' : "") +
      "</div></header>" +
      (cats.length ? '<nav class="sec-menu-nav" aria-label="أقسام المنيو">' + cats.map(function (c) {
        return '<a href="#menu-' + esc(c) + '">' + esc(c) + "</a>";
      }).join("") + "</nav>" : "") +
      "<h2>المنيو كاملًا</h2>" + menuHtml(r) +
      (r.photos && r.photos.length ? "<h2>صور المطعم</h2><div class=\"sec-photos\">" +
        r.photos.map(function (u) { return '<img src="' + esc(u) + '" alt="صورة من ' + esc(r.name) + '" loading="lazy">'; }).join("") + "</div>" : "") +
      '<section class="sec-steps" aria-label="خطوات الطلب">' +
      '<div class="sec-step"><span>01</span><strong>تصفح المنيو</strong><p>اختيارك على راحتك قبل ما توصل.</p></div>' +
      '<div class="sec-step"><span>02</span><strong>رتّب وقت الاستلام</strong><p>وقت مفضل مبدئي، والمطعم يؤكد الوقت والتفاصيل قبل التجهيز.</p></div>' +
      '<div class="sec-step"><span>03</span><strong>أضف ملاحظاتك</strong><p>طعم على مزاجك، وابعث طلبك واتساب في رسالة واحدة.</p></div></section>' +
      (r.story ? "<h2>عن " + esc(r.name) + "</h2><p class=\"sec-desc\">" + esc(r.story) + "</p>" : "") +
      (r.reviews && r.reviews.length ? "<h2>آراء منشورة</h2>" + r.reviews.map(function (v) {
        return '<blockquote class="sec-review">«' + esc(v.quote) + "»" +
          (v.source ? '<footer>' + (v.url ? '<a href="' + esc(v.url) + '" target="_blank" rel="noopener noreferrer">' + esc(v.source) + "</a>" : esc(v.source)) + "</footer>" : "") +
          "</blockquote>";
      }).join("") : "") +
      (r.faqs && r.faqs.length ? "<h2>أسئلة سريعة</h2>" + r.faqs.map(function (f) {
        return '<details class="sec-faq"><summary>' + esc(f[0]) + "</summary><p>" + esc(f[1]) + "</p></details>";
      }).join("") : "") +
      '<div class="sec-qr"><img src="' + qrUrl(r) + '" alt="باركود صفحة ' + esc(r.name) + '" width="160" height="160">' +
      "<p>باركود الطاولة: امسحه لفتح صفحة المطعم والمنيو في سودانيز تاتش</p>" +
      '<p class="sec-meta" dir="ltr">' + esc(restaurantUrl(r)) + "</p></div>" +
      '<aside class="sec-exit"><h2>خلصت من المطعم؟ اكتشف سودانيز تاتش</h2>' +
      "<p>السودان واحد يجمعنا وين ما كنا، ولمتنا واحدة. سوق وخدمات وعروض وبازارات ولايفات تجارنا.</p>" +
      '<div class="sec-actions sec-actions-center">' +
      '<a class="sec-btn" href="/store">السوق والمنتجات</a>' +
      '<a class="sec-btn sec-btn-ghost" href="/experts">الخدمات</a>' +
      '<a class="sec-btn sec-btn-ghost" href="/offers">العروض والبازارات</a>' +
      '<a class="sec-btn sec-btn-ghost" href="/live">🔴 لايف الآن</a>' +
      '<a class="sec-btn sec-btn-ghost" href="/restaurants">مطاعم أخرى</a>' +
      "</div></aside></article>";
  }

  function stripHtml() {
    var body = RESTAURANTS.length
      ? RESTAURANTS.slice(0, 4).map(cardHtml).join("")
      : '<div class="sec-strip-empty">تجربة الإطلاق مع خمسة مطاعم قبل رمضان — صفحات بمنيو وحجز ودليفري وباركود على الطاولات.</div>';
    return '<div class="sec-strip-head"><h2>🍽️ مطاعم قريبة منك</h2>' +
      '<a href="/restaurants">قسم المطاعم ←</a></div><div class="sec-grid">' + body + "</div>";
  }

  function initList() {
    var root = document.querySelector("[data-restaurants-root]");
    if (!root) return;
    root.innerHTML = listHtml(RESTAURANTS);
    var search = document.getElementById("restSearch");
    var city = document.getElementById("restCity");
    var grid = document.getElementById("restGrid");
    function apply() {
      var rows = filterRestaurants(RESTAURANTS, search.value, city.value);
      grid.innerHTML = rows.length ? rows.map(cardHtml).join("") :
        '<div class="sec-empty"><h2>لا مطاعم مطابقة</h2><p>جرّب مدينة أو كلمة بحث مختلفة.</p></div>';
    }
    if (search && city && grid) {
      search.addEventListener("input", apply);
      city.addEventListener("change", apply);
    }
  }

  function initDetail() {
    var root = document.querySelector("[data-restaurant-root]");
    if (!root) return;
    var slug = new URLSearchParams(global.location.search).get("slug") ||
      decodeURIComponent(global.location.pathname.replace(/^\/restaurants\/?/, ""));
    var r = RESTAURANTS.filter(function (x) { return x.slug === slug; })[0] || null;
    root.innerHTML = detailHtml(r);
    if (r) document.title = r.name + " | مطاعم سودانيز تاتش";
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () { initList(); initDetail(); });
    } else { initList(); initDetail(); }
  }

  var api = {
    restaurants: RESTAURANTS, listHtml: listHtml, detailHtml: detailHtml,
    cardHtml: cardHtml, stripHtml: stripHtml, filterRestaurants: filterRestaurants,
    registerLink: registerLink, restaurantUrl: restaurantUrl
  };
  global.ST_RESTAURANTS = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
}(typeof window !== "undefined" ? window : globalThis));
