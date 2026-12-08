/* جسر الجمهور المستهدف: يحفظ اختيار الزائر ويضيف الشرائح والفلترة دون تغيير بيانات قديمة. */
(function () {
  "use strict";

  var KEY = "st_audience";
  var VALUES = ["all", "women", "men"];
  var LABELS = { all: "الكل", women: "نسائي", men: "رجالي" };
  var CAT_MEN = ["ثوب وعمة ومركوب", "حلاقة ولحية", "عطور وعود رجالي", "تجهيز العريس", "ساعات وإكسسوارات", "عناية رجالية بالبشرة", "ملابس رجالية"];
  var drawing = false;

  function getAudience() {
    try {
      var value = localStorage.getItem(KEY);
      return VALUES.includes(value) ? value : "all";
    } catch (e) { return "all"; }
  }

  function setAudience(value) {
    value = VALUES.includes(value) ? value : "all";
    try { localStorage.setItem(KEY, value); } catch (e) {}
    return value;
  }

  function matches(item, selected) {
    selected = selected || getAudience();
    var value = item && (item.audience === "women" || item.audience === "men") ? item.audience : "all";
    return selected === "all" || value === "all" || value === selected;
  }

  function badge(item) {
    var value = item && item.audience;
    return value === "men" ? '<span class="audience-badge px-2 py-0.5 rounded-full bg-[#EFE0C3] text-[#4A332A] text-[10px] font-bold">للرجال</span>' : value === "women" ? '<span class="audience-badge px-2 py-0.5 rounded-full bg-[#F3E0E7] text-[#6D1A36] text-[10px] font-bold">للنساء</span>' : "";
  }

  function chips(host) {
    if (!host) return;
    var selected = getAudience();
    host.innerHTML = VALUES.map(function (value) {
      return '<button type="button" data-audience="' + value + '" class="px-3 py-1.5 rounded-full text-xs font-bold border ' + (value === selected ? "bg-[#4A332A] text-white border-[#4A332A]" : "bg-white text-[#4A332A] border-[#E8DACA]") + '">' + LABELS[value] + "</button>";
    }).join("");
    host.querySelectorAll("[data-audience]").forEach(function (button) {
      button.onclick = function () {
        setAudience(button.dataset.audience);
        chips(host);
        var route = (typeof appState !== "undefined" && appState) ? appState.route : "";
        if (route === "shop") {
          if (typeof drawShop === "function") drawShop();
        } else if (typeof renderMain === "function") {
          renderMain();
        }
        setTimeout(refresh, 0);
      };
    });
  }

  function ensureHost(id, before) {
    var host = document.getElementById(id);
    if (host) return host;
    if (!before || !before.parentNode) return null;
    host = document.createElement("div");
    host.id = id;
    host.className = "audience-chips flex flex-wrap items-center gap-2 mb-2";
    before.parentNode.insertBefore(host, before);
    return host;
  }

  function filterHomeCards() {
    document.querySelectorAll("[data-home-audience]").forEach(function (card) {
      card.classList.toggle("hidden", !matches({ audience: card.dataset.homeAudience }));
    });
  }

  function refresh() {
    var shop = document.getElementById("shopCatChips");
    if (shop) chips(ensureHost("shopAudienceChips", shop));
    var home = document.getElementById("homeShopSec") || document.getElementById("homeMarket");
    if (home) chips(ensureHost("homeAudienceChips", home));
    var explore = document.querySelector('input#fltQ')?.closest("section");
    if (explore) chips(ensureHost("exploreAudienceChips", explore));
    filterHomeCards();
  }

  function wrapShop() {
    if (typeof drawShop !== "function" || drawing) return;
    var original = drawShop;
    drawShop = function () {
      if (drawing) return original.apply(this, arguments);
      drawing = true;
      var oldData = shopData;
      var oldCats = SHOP_CATS.slice();
      try {
        shopData = oldData.filter(function (item) { return matches(item); });
        if (getAudience() === "men") {
          SHOP_CATS.splice(0, SHOP_CATS.length, ...CAT_MEN, ...oldCats.filter(function (cat) { return cat !== "" && !CAT_MEN.includes(cat); }));
        }
        original.apply(this, arguments);
      } finally {
        shopData = oldData;
        SHOP_CATS.splice(0, SHOP_CATS.length, ...oldCats);
        drawing = false;
      }
      refresh();
    };
  }

  function wrapHome() {
    if (typeof drawHomeShop !== "function") return;
    var original = drawHomeShop;
    drawHomeShop = async function () {
      var result = await original.apply(this, arguments);
      filterHomeCards();
      refresh();
      return result;
    };
  }

  window.stAudience = getAudience;
  window.audienceMatches = matches;
  window.audienceBadgeHtml = badge;
  window.audienceRefresh = refresh;
  wrapShop();
  wrapHome();
  var app = document.getElementById("appMain");
  if (app && window.MutationObserver) {
    new MutationObserver(function () { refresh(); }).observe(app, { childList: true, subtree: false });
  }
  setTimeout(refresh, 0);
})();
