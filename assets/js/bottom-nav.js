/* G108: bottom mobile navigation only; delegates route changes to the existing header navigation. */
(function () {
  "use strict";

  var ITEMS = [
    { route: "home", icon: "⌂", label: "الرئيسية", href: "/" },
    { route: "shop", icon: "🛍", label: "المتجر", href: "/store" },
    { route: "explore", icon: "✦", label: "الخدمات", href: "/experts" },
    { route: "offers", icon: "◇", label: "العروض", href: "/offers" }
  ];

  function route() {
    try { return typeof appState !== "undefined" && appState.route ? appState.route : "home"; } catch (e) { return "home"; }
  }

  function modalIsOpen() {
    var modal = document.getElementById("modalRoot");
    return !!(modal && !modal.classList.contains("hidden"));
  }

  function accountIsAvailable() {
    try { return typeof currentUser === "function" && !!currentUser(); } catch (e) { return false; }
  }

  function renderState() {
    var nav = document.getElementById("bottomNav");
    if (!nav) return;
    var hidden = route() === "messages" || modalIsOpen();
    document.body.classList.toggle("bottom-nav-modal-open", modalIsOpen());
    document.body.classList.toggle("bottom-nav-messages", route() === "messages");
    nav.hidden = hidden;
    nav.setAttribute("aria-hidden", hidden ? "true" : "false");
    nav.querySelectorAll("[data-bottom-route]").forEach(function (item) {
      var active = item.getAttribute("data-bottom-route") === route();
      item.classList.toggle("bottom-nav-active", active);
      if (active) item.setAttribute("aria-current", "page");
      else item.removeAttribute("aria-current");
    });
    var account = nav.querySelector("[data-bottom-account]");
    if (account) account.classList.toggle("bottom-nav-active", route() === "dashboard");
  }

  function delegateToExistingNav(item) {
    var nav = item.getAttribute("data-nav");
    var selector = 'header a.nav-btn[data-nav="' + nav + '"]';
    var existing = document.querySelector(selector);
    if (existing && existing !== item) {
      existing.click();
      return true;
    }
    return false;
  }

  function onClick(event) {
    var item = event.target.closest("[data-bottom-nav-item]");
    if (!item) return;
    if (item.hasAttribute("data-bottom-account")) {
      event.preventDefault();
      if (accountIsAvailable()) {
        var dashboard = document.getElementById("mobileDashboardBtn") || document.getElementById("navDashboardBtn");
        if (dashboard) dashboard.click();
      } else if (typeof showLoginModal === "function") {
        showLoginModal();
      }
      renderState();
      return;
    }
    if (item.getAttribute("data-nav") === "shop" || item.getAttribute("data-nav") === "home" || item.getAttribute("data-nav") === "explore" || item.getAttribute("data-nav") === "offers") {
      event.preventDefault();
      delegateToExistingNav(item);
      renderState();
    }
  }

  function build() {
    if (document.getElementById("bottomNav")) return;
    var nav = document.createElement("nav");
    nav.id = "bottomNav";
    nav.className = "bottom-nav";
    nav.setAttribute("aria-label", "التنقل الرئيسي");
    nav.innerHTML = ITEMS.map(function (item) {
      return '<a class="bottom-nav-item" data-bottom-nav-item data-bottom-route="' + item.route + '" data-nav="' + item.route + '" href="' + item.href + '" aria-label="' + item.label + '"><span class="bottom-nav-icon" aria-hidden="true">' + item.icon + '</span><span>' + item.label + '</span></a>';
    }).join("") + '<a class="bottom-nav-item" data-bottom-nav-item data-bottom-account href="/dashboard" data-nav="dashboard" aria-label="حسابي"><span class="bottom-nav-icon" aria-hidden="true">●</span><span>حسابي</span></a>';
    nav.addEventListener("click", onClick);
    document.body.appendChild(nav);
    renderState();
  }

  function observe() {
    var appMain = document.getElementById("appMain");
    if (appMain && window.MutationObserver) new MutationObserver(renderState).observe(appMain, { childList: true, subtree: true });
    var modal = document.getElementById("modalRoot");
    if (modal && window.MutationObserver) new MutationObserver(renderState).observe(modal, { attributes: true, attributeFilter: ["class", "style"] });
    window.addEventListener("popstate", renderState);
    window.addEventListener("hashchange", renderState);
  }

  function init() {
    build();
    observe();
    renderState();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
  else init();
})();
