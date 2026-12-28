/* G161: public store directory cards. Product search and filters remain untouched. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.StoreDirectoryCore = api;
})(typeof window !== "undefined" ? window : null, function () {
  "use strict";
  function normalize(value) {
    return String(value == null ? "" : value)
      .toLocaleLowerCase()
      .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
      .replace(/[أإآ]/g, "ا")
      .replace(/ة/g, "ه")
      .replace(/ى/g, "ي")
      .replace(/[\u200E\u200F\u202A-\u202E]/g, "")
      .trim();
  }
  function storeName(store) {
    return String((store && (store.business_name || store.display_name)) || "متجر").trim();
  }
  function firstInitial(store) {
    const chars = Array.from(storeName(store));
    return chars[0] || "م";
  }
  const CURRENCY = { SA: "SAR", EG: "EGP", AE: "AED", SD: "SDG", KW: "KWD", QA: "QAR", BH: "BHD", OM: "OMR", JO: "JOD", LY: "LYD", US: "USD", CA: "CAD", GB: "GBP", FR: "EUR", DE: "EUR", NL: "EUR", TR: "TRY" };
  function countryCode(store) {
    const code = String((store && store.country_code) || "").trim().toUpperCase();
    return /^[A-Z]{2}$/.test(code) ? code : "";
  }
  function countryFlag(code) {
    return /^[A-Z]{2}$/.test(code || "") ? String.fromCodePoint.apply(null, code.split("").map(function (ch) { return 127397 + ch.charCodeAt(0); })) : "🌍";
  }
  function countryName(store) {
    return String((store && store.country_name) || "").trim() || countryCode(store);
  }
  function countryCounts(stores) {
    const map = {};
    (Array.isArray(stores) ? stores : []).forEach(function (store) {
      const code = countryCode(store); if (!code) return;
      if (!map[code]) map[code] = { code: code, name: countryName(store), flag: countryFlag(code), count: 0 };
      map[code].count += 1;
    });
    return Object.values(map).sort(function (a, b) { return b.count - a.count || a.name.localeCompare(b.name, "ar"); });
  }
  function filterStores(stores, query, country) {
    const list = Array.isArray(stores) ? stores : [];
    const tokens = normalize(query).split(/\s+/).filter(Boolean);
    return list.filter(function (store) {
      if (country && countryCode(store) !== country) return false;
      if (!tokens.length) return true;
      const haystack = normalize([store && store.business_name, store && store.display_name, store && store.city, countryName(store)].filter(Boolean).join(" "));
      return tokens.every(function (token) { return haystack.includes(token); });
    });
  }
  function ratingText(status, row) {
    if (status === "loading") return "جاري تحميل التقييم";
    if (status !== "loaded") return "التقييم غير متاح حالياً";
    const count = Number(row && row.count) || 0;
    if (count <= 0) return "جديد";
    const average = Number(row && row.avg);
    if (!Number.isFinite(average)) return "التقييم غير متاح حالياً";
    return "★ " + average.toFixed(1) + " (" + count + ")";
  }
  function imageCandidates(store) {
    if (!store) return [];
    const id = String(store.id || "");
    // SEORA's stored logo and cover are both the same phone screenshot.
    // Avoid showing either crop in a tiny card; use the designed initial fallback.
    if (id === "79522f45-1502-45ac-8a4f-5b3d51c2a9b6") return [];
    // Basma's public cover is the clean banner; prefer it over the logo image.
    const preferred = id === "f8593980-d23e-4989-aaf0-fe4a28e5a77d"
      ? [store.cover_url, store.avatar_url]
      : [store.avatar_url, store.cover_url];
    return preferred.filter(function (url, index, list) {
      return typeof url === "string" && url.trim() && list.indexOf(url) === index;
    });
  }
  return { normalize, storeName, firstInitial, filterStores, ratingText, imageCandidates, countryCode, countryFlag, countryName, countryCounts, CURRENCY };
});

(function () {
  "use strict";
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const core = window.StoreDirectoryCore;
  if (!core) return;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function applyRatingState(head, status, summary) {
    const rows = summary && typeof summary === "object" ? summary : {};
    head.querySelectorAll("[data-std-rating]").forEach(function (node) {
      const id = node.getAttribute("data-std-rating");
      const row = rows[id];
      node.textContent = core.ratingText(status, row);
      node.setAttribute("data-rating-state", status);
    });
  }

  function makeCard(store) {
    const card = element("button", "std-store-card", "");
    card.type = "button";
    card.setAttribute("aria-label", "فتح متجر " + core.storeName(store));
    card.setAttribute("data-std-store-id", String(store.id));
    const media = element("span", "std-store-media");
    const fallback = element("span", "std-store-fallback", core.firstInitial(store));
    fallback.setAttribute("aria-hidden", "true");
    const imageCandidates = core.imageCandidates(store);
    if (imageCandidates.length) {
      const image = element("img");
      let imageIndex = 0;
      image.alt = "";
      image.loading = "lazy";
      image.decoding = "async";
      image.addEventListener("error", function () {
        imageIndex += 1;
        if (imageIndex < imageCandidates.length) {
          image.src = imageCandidates[imageIndex];
          return;
        }
        image.remove();
        if (!media.contains(fallback)) media.appendChild(fallback);
      });
      image.src = imageCandidates[imageIndex];
      media.appendChild(image);
    } else {
      media.appendChild(fallback);
    }

    const content = element("span", "std-store-content");
    content.appendChild(element("span", "std-store-title", core.storeName(store)));
    const code = core.countryCode(store);
    const place = [code ? core.countryFlag(code) + " " + core.countryName(store) : "", store.city || ""].filter(Boolean).join(" · ");
    content.appendChild(element("span", "std-store-city", place ? "📍 " + place : ""));
    if (code && core.CURRENCY[code]) content.appendChild(element("span", "std-store-currency", "عملة المتجر: " + core.CURRENCY[code]));
    const rating = element("span", "std-store-rating", core.ratingText(
      window.__storeDirectoryRatingStatus || "loading",
      (window.__storeDirectoryRatingSummary || {})[String(store.id)]
    ));
    rating.setAttribute("data-std-rating", String(store.id));
    rating.setAttribute("data-rating-state", window.__storeDirectoryRatingStatus || "loading");
    content.appendChild(rating);
    content.appendChild(element("span", "std-store-open", "فتح المتجر  ←"));
    card.appendChild(media);
    card.appendChild(content);
    card.addEventListener("click", function () {
      if (typeof window.__storeDirectoryNavigate === "function") {
        window.__storeDirectoryNavigate(String(store.id));
      }
    });
    return card;
  }

  function renderDirectory(head, stores) {
    head.replaceChildren();
    const section = element("section", "std-directory");
    section.setAttribute("aria-label", "دليل المتاجر");
    const hero = element("header", "std-directory-hero");
    hero.appendChild(element("p", "std-directory-kicker", "سوق سودانيز تاتش"));
    hero.appendChild(element("h1", "", "دليل المتاجر"));
    hero.appendChild(element("p", "", "اختاري متجر وتصفّحي منتجاته"));
    section.appendChild(hero);

    const searchWrap = element("div", "std-directory-search-wrap");
    searchWrap.appendChild(element("span", "std-directory-search-icon", "⌕"));
    const search = element("input", "std-directory-search");
    search.type = "search";
    search.placeholder = "ابحث باسم المتجر";
    search.setAttribute("aria-label", "ابحث باسم المتجر");
    search.autocomplete = "off";
    searchWrap.appendChild(search);
    section.appendChild(searchWrap);

    let selectedCountry = "";
    try {
      const q = new URLSearchParams(window.location.search).get("country") || "";
      selectedCountry = (q || localStorage.getItem("st_shop_country") || "").toUpperCase();
      if (!/^[A-Z]{2}$/.test(selectedCountry)) selectedCountry = "";
    } catch (e) { selectedCountry = ""; }
    const chips = element("div", "std-country-chips");
    chips.setAttribute("role", "group");
    chips.setAttribute("aria-label", "تصفية المتاجر حسب الدولة");
    section.appendChild(chips);

    const listHead = element("div", "std-directory-list-head");
    listHead.appendChild(element("h2", "", "كل المتاجر"));
    const total = element("span", "std-directory-total", String(stores.length));
    total.setAttribute("aria-label", "عدد المتاجر المعتمدة");
    listHead.appendChild(total);
    section.appendChild(listHead);

    const results = element("p", "std-directory-results", "");
    results.setAttribute("aria-live", "polite");
    section.appendChild(results);

    const grid = element("div", "std-directory-grid");
    const cards = stores.map(function (store) {
      const card = makeCard(store);
      grid.appendChild(card);
      return { id: String(store.id), node: card, store: store };
    });
    section.appendChild(grid);
    const empty = element("div", "std-directory-empty", "");
    empty.hidden = true;
    section.appendChild(empty);
    head.appendChild(section);

    function renderChips() {
      chips.replaceChildren();
      const all = element("button", "std-country-chip", "🌍 كل الدول (" + stores.length + ")");
      all.type = "button"; all.setAttribute("aria-pressed", String(!selectedCountry));
      all.addEventListener("click", function () { chooseCountry(""); });
      chips.appendChild(all);
      core.countryCounts(stores).forEach(function (c) {
        const chip = element("button", "std-country-chip", c.flag + " " + c.name + " (" + c.count + ")");
        chip.type = "button"; chip.setAttribute("aria-pressed", String(selectedCountry === c.code));
        chip.addEventListener("click", function () { chooseCountry(c.code); });
        chips.appendChild(chip);
      });
    }
    function apply() {
      const filtered = core.filterStores(stores, search.value, selectedCountry);
      const visibleIds = new Set(filtered.map(function (store) { return String(store.id); }));
      cards.forEach(function (item) { item.node.hidden = !visibleIds.has(item.id); });
      const label = selectedCountry ? core.countryCounts(stores).find(function (c) { return c.code === selectedCountry; }) : null;
      results.textContent = "عرض " + filtered.length + " من " + stores.length + " متجر" + (label ? " في " + label.flag + " " + label.name : " في كل الدول");
      empty.textContent = label
        ? "لا توجد متاجر من " + label.flag + " " + label.name + " تطابق اختيارك حالياً. جرّبي «كل الدول»."
        : "لا توجد متاجر تطابق عبارة البحث. جرّبي اسماً آخر.";
      empty.hidden = filtered.length !== 0;
      renderChips();
    }
    function chooseCountry(code) {
      selectedCountry = code || "";
      try {
        if (selectedCountry) localStorage.setItem("st_shop_country", selectedCountry);
        else localStorage.removeItem("st_shop_country");
        const u = new URL(window.location.href);
        if (selectedCountry) u.searchParams.set("country", selectedCountry); else u.searchParams.delete("country");
        history.replaceState(history.state, "", u.pathname + u.search + u.hash);
      } catch (e) {}
      try { window.dispatchEvent(new CustomEvent("st:country-filter", { detail: { code: selectedCountry } })); } catch (e) {}
      apply();
    }
    window.addEventListener("st:country-filter", function (event) {
      const code = (event.detail && event.detail.code) || "";
      if (code !== selectedCountry) { selectedCountry = code; apply(); }
    });
    search.addEventListener("input", apply);
    apply();

    applyRatingState(head, window.__storeDirectoryRatingStatus || "loading",
      window.__storeDirectoryRatingSummary || {});
  }

  function showMessage(head, className, message) {
    if (head.querySelector(".std-directory")) return;
    const current = head.firstElementChild;
    if (current && current.classList.contains(className) && current.textContent === message) return;
    head.replaceChildren(element("div", className, message));
  }

  function enhance() {
    const head = document.getElementById("shopStoreHead");
    if (!head) return;
    if (head.querySelector("[data-shop-all]") || head.querySelector(".shop-head-contact")) return;
    const stores = window.__storeDirectoryMerchants;
    if (!Array.isArray(stores)) {
      showMessage(head, "std-directory-loading", "جاري تحميل المتاجر...");
      return;
    }
    if (window.__storeDirectoryMerchantError) {
      showMessage(head, "std-directory-empty", "تعذر تحميل قائمة المتاجر حالياً. حاولي مرة أخرى.");
      return;
    }
    if (!stores.length) {
      showMessage(head, "std-directory-empty", "لا توجد متاجر معتمدة حالياً.");
      return;
    }
    if (head.querySelector(".std-directory")) return;
    renderDirectory(head, stores);
  }

  window.addEventListener("store-directory:merchants", enhance);
  window.addEventListener("store-directory:ratings", function (event) {
    const head = document.getElementById("shopStoreHead");
    if (!head || !head.querySelector(".std-directory")) return;
    const detail = event && event.detail ? event.detail : {};
    applyRatingState(head, detail.status || "error", detail.summary || {});
  });

  function start() {
    const observer = new MutationObserver(enhance);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    enhance();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();