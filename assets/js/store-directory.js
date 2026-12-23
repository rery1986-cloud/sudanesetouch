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
  function filterStores(stores, query) {
    const list = Array.isArray(stores) ? stores : [];
    const tokens = normalize(query).split(/\s+/).filter(Boolean);
    if (!tokens.length) return list.slice();
    return list.filter(function (store) {
      const haystack = normalize([store && store.business_name, store && store.display_name].filter(Boolean).join(" "));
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
  return { normalize, storeName, firstInitial, filterStores, ratingText, imageCandidates };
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
    content.appendChild(element("span", "std-store-city", store.city ? "📍 " + store.city : ""));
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

    const listHead = element("div", "std-directory-list-head");
    listHead.appendChild(element("h2", "", "كل المتاجر"));
    const total = element("span", "std-directory-total", String(stores.length));
    total.setAttribute("aria-label", "عدد المتاجر المعتمدة");
    listHead.appendChild(total);
    section.appendChild(listHead);

    const results = element("p", "std-directory-results", "عرض " + stores.length + " من " + stores.length + " متجر");
    results.setAttribute("aria-live", "polite");
    section.appendChild(results);

    const grid = element("div", "std-directory-grid");
    const cards = stores.map(function (store) {
      const card = makeCard(store);
      grid.appendChild(card);
      return { id: String(store.id), node: card, store: store };
    });
    section.appendChild(grid);
    const empty = element("div", "std-directory-empty", "لا توجد متاجر تطابق عبارة البحث. جرّبي اسماً آخر.");
    empty.hidden = true;
    section.appendChild(empty);
    head.appendChild(section);

    search.addEventListener("input", function () {
      const filtered = core.filterStores(stores, search.value);
      const visibleIds = new Set(filtered.map(function (store) { return String(store.id); }));
      cards.forEach(function (item) { item.node.hidden = !visibleIds.has(item.id); });
      results.textContent = search.value.trim()
        ? "عرض " + filtered.length + " من " + stores.length + " متجر"
        : "عرض " + stores.length + " من " + stores.length + " متجر";
      empty.hidden = filtered.length !== 0;
    });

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