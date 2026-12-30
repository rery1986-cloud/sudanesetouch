/* قسم البث المباشر (لايف) — مرحلة أولى: بنية جاهزة دون بيانات وهمية.
   التاجر يجدول لايفه ويجلب جمهوره من السوشال ميديا إلى سودانيز تاتش،
   والطلب يكمل واتساب. البث الداخلي الكامل مرحلة لاحقة؛ رابط البث الخارجي
   يُضمَّن في البنية عند توفره دون تفعيل وهمي.
   خصوصية النساء: لايف audience="women" لا يظهر أبدًا في القائمة العامة
   ولا في شريط الرئيسية، ويظهر فقط داخل قسم النساء لمن تختاره بنفسها. */
(function (global) {
  "use strict";

  var OFFICIAL_WHATSAPP = "966550028319";

  /* شكل سجل اللايف الجاهز للربط لاحقًا:
     { id, merchant_name, title, starts_at, ends_at, status:"scheduled|live|ended",
       audience:"public|women", cover_url, stream_url,
       products:[{name, price, currency, image_url, url}], whatsapp } */
  var LIVES = [];

  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function waLink(number, text) {
    return "https://wa.me/" + String(number || OFFICIAL_WHATSAPP).replace(/\D/g, "") +
      "?text=" + encodeURIComponent(text);
  }

  function scheduleLink() {
    return waLink(OFFICIAL_WHATSAPP,
      "السلام عليكم، أنا تاجر في سودانيز تاتش وأرغب في جدولة بث مباشر (لايف) لعرض منتجاتي.");
  }

  /* العامة فقط؛ لايفات النساء مستبعدة دائمًا من العرض العام */
  function publicLives(list) {
    return (list || []).filter(function (l) { return l.audience !== "women"; });
  }

  function splitLives(list, now) {
    var t = (now || new Date()).getTime();
    var rows = publicLives(list);
    return {
      now: rows.filter(function (l) {
        return l.status === "live" ||
          (new Date(l.starts_at).getTime() <= t && (!l.ends_at || new Date(l.ends_at).getTime() > t));
      }),
      upcoming: rows.filter(function (l) {
        return l.status !== "ended" && new Date(l.starts_at).getTime() > t;
      }).sort(function (a, b) { return new Date(a.starts_at) - new Date(b.starts_at); })
    };
  }

  function whenText(l) {
    try {
      return new Date(l.starts_at).toLocaleString("ar", {
        weekday: "long", day: "numeric", month: "long",
        hour: "numeric", minute: "2-digit"
      });
    } catch (e) { return String(l.starts_at || ""); }
  }

  function productsHtml(l) {
    if (!l.products || !l.products.length) return "";
    return '<div class="sec-live-products">' + l.products.map(function (p) {
      var inner = (p.image_url ? '<img src="' + esc(p.image_url) + '" alt="' + esc(p.name) + '" loading="lazy">' : '<span aria-hidden="true">🛍️</span>') +
        "<strong>" + esc(p.name) + "</strong>" +
        (p.price ? '<span class="sec-price">' + esc(p.price) + " " + esc(p.currency || "") + "</span>" : "");
      return p.url ? '<a class="sec-live-product" href="' + esc(p.url) + '">' + inner + "</a>"
        : '<div class="sec-live-product">' + inner + "</div>";
    }).join("") + "</div>";
  }

  function cardHtml(l, isLive) {
    var number = l.whatsapp || OFFICIAL_WHATSAPP;
    return '<article class="sec-card">' +
      (l.cover_url ? '<img class="sec-card-img" src="' + esc(l.cover_url) + '" alt="' + esc(l.title) + '" loading="lazy">' : '<div class="sec-card-img sec-card-placeholder" aria-hidden="true">🎥</div>') +
      '<div class="sec-card-body">' +
      (isLive ? '<span class="sec-live-badge">🔴 لايف الآن</span>' : '<span class="sec-soon-badge">قادم</span>') +
      "<h3>" + esc(l.title) + "</h3>" +
      '<p class="sec-meta">' + esc(l.merchant_name) + " · " + esc(whenText(l)) + "</p>" +
      productsHtml(l) +
      '<div class="sec-actions">' +
      (isLive && l.stream_url ? '<a class="sec-btn" href="' + esc(l.stream_url) + '" target="_blank" rel="noopener noreferrer">شاهد اللايف</a>' : "") +
      '<a class="sec-btn' + (isLive && l.stream_url ? " sec-btn-ghost" : "") + '" href="' +
        waLink(number, "السلام عليكم، شاهدت لايف «" + l.title + "» في سودانيز تاتش وأرغب في الطلب.") +
        '" target="_blank" rel="noopener noreferrer">اطلب واتساب</a>' +
      "</div></div></article>";
  }

  function emptyHtml() {
    return '<div class="sec-empty">' +
      '<div class="sec-empty-icon" aria-hidden="true">🎥</div>' +
      "<h2>أول اللايفات قريبًا</h2>" +
      "<p>هنا يبث تجار سودانيز تاتش مباشرة: التاجر يعرض بضاعته بنفسه، " +
      "ويجلب جمهوره من السوشال ميديا إلى لايفه عندنا، والمنتجات مثبتة تحت البث والطلب يكمل واتساب.</p>" +
      '<div class="sec-actions sec-actions-center">' +
      '<a class="sec-btn" href="' + scheduleLink() + '" target="_blank" rel="noopener noreferrer">جدول لايفك كتاجر</a>' +
      '<a class="sec-btn sec-btn-ghost" href="/store">تصفح المتجر</a></div></div>';
  }

  function listHtml(list, now) {
    var parts = splitLives(list || LIVES, now);
    if (!parts.now.length && !parts.upcoming.length) return emptyHtml();
    var out = "";
    if (parts.now.length) {
      out += '<h2 class="sec-h2">🔴 لايف الآن</h2><div class="sec-grid">' +
        parts.now.map(function (l) { return cardHtml(l, true); }).join("") + "</div>";
    }
    if (parts.upcoming.length) {
      out += '<h2 class="sec-h2">اللايفات القادمة</h2><div class="sec-grid">' +
        parts.upcoming.map(function (l) { return cardHtml(l, false); }).join("") + "</div>";
    }
    out += '<div class="sec-actions sec-actions-center" style="margin-top:24px">' +
      '<a class="sec-btn" href="' + scheduleLink() + '" target="_blank" rel="noopener noreferrer">جدول لايفك كتاجر</a></div>';
    return out;
  }

  function stripHtml(now) {
    var parts = splitLives(LIVES, now);
    var rows = parts.now.concat(parts.upcoming).slice(0, 4);
    var body = rows.length
      ? rows.map(function (l) { return cardHtml(l, parts.now.indexOf(l) >= 0); }).join("")
      : '<div class="sec-strip-empty">أول اللايفات قريبًا — تجارنا يبثون هنا ويعرضون بضاعتهم، والطلب يكمل واتساب.</div>';
    return '<div class="sec-strip-head"><h2>🔴 لايف الآن</h2>' +
      '<a href="/live">كل اللايفات ←</a></div><div class="sec-grid">' + body + "</div>";
  }

  function init() {
    var root = document.querySelector("[data-live-root]");
    if (root) root.innerHTML = listHtml(LIVES);
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
  }

  var api = {
    lives: LIVES, listHtml: listHtml, cardHtml: cardHtml, stripHtml: stripHtml,
    publicLives: publicLives, splitLives: splitLives, scheduleLink: scheduleLink
  };
  global.ST_LIVE = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
}(typeof window !== "undefined" ? window : globalThis));
