/* New Year 2027 full-screen entry and deferred merchant-intent handoff. */
(function () {
  "use strict";

  var C = {
    start: new Date(2026, 11, 25, 0, 0, 0).getTime(),
    end: new Date(2027, 0, 3, 0, 0, 0).getTime(),
    seenKey: "st_ny2027_fullscreen_seen",
    intentKey: "st_ny2027_fullscreen_intent",
    dbKey: "lamsa_platform_db_v1",
    css: "/assets/css/new-year-entry-fullscreen-20261225.css",
    logo: "/assets/logo.jpg",
    santa: "/assets/seasons/new-year-2027/santa.png",
    sleigh: "/assets/seasons/new-year-2027/sleigh-gifts.png"
  };

  function today() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function getIntent() {
    try {
      var value = sessionStorage.getItem(C.intentKey);
      return value === "offer" || value === "product" ? value : "";
    } catch (e) { return ""; }
  }
  function setIntent(value) { try { sessionStorage.setItem(C.intentKey, value); } catch (e) {} }
  function clearIntent() { try { sessionStorage.removeItem(C.intentKey); } catch (e) {} }
  function seenToday() { try { return localStorage.getItem(C.seenKey) === today(); } catch (e) { return false; } }
  function markSeen() { try { localStorage.setItem(C.seenKey, today()); } catch (e) {} }

  function isHomeRoute() {
    if (location.pathname !== "/") return false;
    var q = new URLSearchParams(location.search);
    if (["view", "code", "error", "error_description", "type", "auth", "login", "signup", "register"].some(function (key) { return q.has(key); })) return false;
    var h = location.hash || "";
    return !/(?:^|[&#?])(?:invite=|open_invite=|ref=|type=recovery|access_token=|refresh_token=)/i.test(h);
  }
  function hasSupabaseSession() {
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var key = localStorage.key(i) || "";
        if (key.indexOf("sb-") === 0 && key.indexOf("auth-token") > -1) return true;
      }
    } catch (e) {}
    return false;
  }
  function hasLocalAppUser() {
    try {
      var raw = localStorage.getItem(C.dbKey);
      if (!raw) return false;
      var db = JSON.parse(raw);
      return !!(db && db.currentUserId != null && Array.isArray(db.users) &&
        db.users.some(function (u) { return String(u.id) === String(db.currentUserId); }));
    } catch (e) { return false; }
  }
  function authFlowMarked() {
    try { return localStorage.getItem("st_google_flow") === "1"; } catch (e) { return false; }
  }
  function hasActiveUser() { return hasSupabaseSession() || hasLocalAppUser(); }

  // Hide the parsed page before first paint when the seasonal full-screen entry is eligible.
  var earlyEligible = isHomeRoute() && Date.now() >= C.start && Date.now() < C.end &&
    !seenToday() && !hasActiveUser() && !authFlowMarked() && !getIntent();
  if (earlyEligible) {
    document.documentElement.classList.add("st-ny-fullscreen-preparing");
    var earlyHideStyle = document.createElement("style");
    earlyHideStyle.textContent = ".st-ny-fullscreen-preparing body{visibility:hidden!important}";
    document.head.appendChild(earlyHideStyle);
  }

  var welcomeGate = null;
  function installWelcomeGate() {
    if (welcomeGate || !document.body) return;
    var pendingWelcome = null;
    var observer = new MutationObserver(function () {
      var welcome = document.getElementById("welcomeSplash");
      if (welcome) {
        pendingWelcome = welcome;
        welcome.remove();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    var existing = document.getElementById("welcomeSplash");
    if (existing) { pendingWelcome = existing; existing.remove(); }
    function stop(restore) {
      observer.disconnect();
      if (restore && pendingWelcome && !pendingWelcome.isConnected) document.body.appendChild(pendingWelcome);
      if (!restore && pendingWelcome && pendingWelcome.isConnected) pendingWelcome.remove();
      pendingWelcome = null;
      welcomeGate = null;
    }
    welcomeGate = { release: function () { stop(true); }, discard: function () { stop(false); } };
  }
  function releaseWelcome() { if (welcomeGate) welcomeGate.release(); }
  function discardWelcome() { if (welcomeGate) welcomeGate.discard(); }

  function modalVisible() {
    var root = document.getElementById("modalRoot");
    return !!(root && !root.classList.contains("hidden"));
  }
  function dashboardMerchantVisible() { return !!document.getElementById("merchantLogoutBtn"); }

  var handoffBusy = false;
  function routeAndConsumeIntent() {
    var intent = getIntent();
    if (!intent || handoffBusy) return false;
    if (location.pathname === "/dashboard" && dashboardMerchantVisible()) {
      var target = intent === "offer" ? "add-ad" : "add";
      var query = new URLSearchParams(location.search);
      if (query.get("view") !== target) {
        handoffBusy = true;
        location.replace("/dashboard?view=" + target);
        return true;
      }
      var adForm = document.getElementById("merchantAddAdForm");
      var adType = document.getElementById("mAdType");
      var productForm = document.getElementById("prodAddForm");
      if (intent === "offer" && adForm && adType) {
        adType.value = "general";
        adType.dispatchEvent(new Event("change", { bubbles: true }));
      } else if (intent === "product" && productForm) {
        var name = productForm.querySelector('input[name="name"]');
        if (name) name.focus({ preventScroll: true });
      } else {
        return false;
      }
      clearIntent();
      handoffBusy = false;
      discardWelcome();
      return true;
    }
    return false;
  }

  var flowObserver = null;
  var loginStartPending = false;
  function settleLoginFlow() {
    if (loginStartPending) return;
    if (routeAndConsumeIntent()) return;
    if (location.pathname !== "/" || dashboardMerchantVisible()) {
      if (location.pathname !== "/") discardWelcome();
      return;
    }
    if (modalVisible() || authFlowMarked() || hasSupabaseSession()) return;
    if (getIntent()) {
      // A canceled/closed login returns control to the normal first-visit welcome.
      releaseWelcome();
    }
  }
  function watchHandoff() {
    if (flowObserver || !document.body) return;
    flowObserver = new MutationObserver(function () { settleLoginFlow(); });
    flowObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    window.addEventListener("pageshow", settleLoginFlow);
    window.addEventListener("popstate", settleLoginFlow);
    window.addEventListener("hashchange", settleLoginFlow);
    settleLoginFlow();
  }

  function openNormalLogin() {
    var attempts = 0;
    function clickLogin() {
      var button = document.getElementById("openLoginBtn");
      if (button) { button.click(); loginStartPending = false; watchHandoff(); return; }
      var account = document.getElementById("guestAccountBtn");
      if (account && attempts === 0) account.click();
      attempts += 1;
      if (attempts < 30) window.setTimeout(clickLogin, 80);
      else { loginStartPending = false; releaseWelcome(); }
    }
    clickLogin();
  }

  function injectStyles(done) {
    if (document.querySelector("[data-ny-fullscreen-css]")) { done(); return; }
    var link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = C.css;
    link.dataset.nyFullscreenCss = "1";
    link.onload = done;
    link.onerror = function () {
      console.error("New Year full-screen entry stylesheet failed to load");
      document.body.style.visibility = "";
      document.documentElement.classList.remove("st-ny-fullscreen-preparing");
      releaseWelcome();
    };
    document.head.appendChild(link);
  }

  function mount() {
    if (!isHomeRoute() || seenToday() || hasActiveUser() || authFlowMarked() || getIntent()) {
      document.body.style.visibility = "";
      document.documentElement.classList.remove("st-ny-fullscreen-preparing");
      return;
    }
    var overlay = document.createElement("section");
    overlay.className = "st-ny-fullscreen";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "stNyFullscreenTitle");
    overlay.setAttribute("dir", "rtl");
    overlay.setAttribute("lang", "ar");
    overlay.innerHTML =
      '<button class="st-ny-fullscreen__close" type="button" aria-label="إغلاق">×</button>' +
      '<div class="st-ny-fullscreen__content">' +
        '<img class="st-ny-fullscreen__logo" src="' + C.logo + '" alt="سودانيز تاتش">' +
        '<p class="st-ny-fullscreen__eyebrow">موسم رأس السنة ٢٠٢٧</p>' +
        '<h1 class="st-ny-fullscreen__title" id="stNyFullscreenTitle" data-text="الحق عروض راس السنة">الحق عروض راس السنة</h1>' +
        '<div class="st-ny-fullscreen__art" aria-hidden="true">' +
          '<img src="' + C.santa + '" alt="">' +
          '<img class="st-ny-fullscreen__sleigh" src="' + C.sleigh + '" alt="">' +
        '</div>' +
        '<div class="st-ny-fullscreen__actions">' +
          '<button class="st-ny-fullscreen__button st-ny-fullscreen__button--gold" type="button" data-ny-intent="offer">نزّل عروضك</button>' +
          '<button class="st-ny-fullscreen__button st-ny-fullscreen__button--outline" type="button" data-ny-browse-offers>تصفح العروض</button>' +
        '</div>' +
        '<button class="st-ny-fullscreen__login" type="button" data-ny-login>تسجيل الدخول</button>' +
      '</div>';

    function closeOverlay(restoreWelcome) {
      markSeen();
      overlay.classList.add("st-ny-fullscreen__closing");
      window.setTimeout(function () {
        overlay.remove();
        document.body.style.overflow = "";
        document.body.style.visibility = "";
        if (restoreWelcome) releaseWelcome();
      }, 430);
    }
    overlay.querySelector(".st-ny-fullscreen__close").addEventListener("click", function () { closeOverlay(true); });
    overlay.addEventListener("click", function (event) {
      if (event.target === overlay) closeOverlay(true);
    });
    overlay.querySelectorAll("img").forEach(function (img) {
      img.addEventListener("error", function () { img.hidden = true; }, { once: true });
    });
    function begin(action) {
      var target = action === "product" ? "add" : "add-ad";
      loginStartPending = true;
      markSeen();
      setIntent(action);
      overlay.classList.add("st-ny-fullscreen__closing");
      window.setTimeout(function () {
        overlay.remove();
        document.body.style.overflow = "";
        document.body.style.visibility = "";
        if (hasActiveUser() && dashboardMerchantVisible()) {
          location.assign("/dashboard?view=" + target);
          return;
        }
        openNormalLogin();
      }, 430);
    }
    overlay.querySelectorAll("[data-ny-intent]").forEach(function (button) {
      button.addEventListener("click", function () { begin(button.dataset.nyIntent); });
    });
    overlay.querySelector("[data-ny-login]").addEventListener("click", function () { begin("offer"); });
    overlay.querySelector("[data-ny-browse-offers]").addEventListener("click", function () {
      markSeen();
      overlay.classList.add("st-ny-fullscreen__closing");
      window.setTimeout(function () {
        overlay.remove();
        document.body.style.overflow = "";
        document.body.style.visibility = "";
        discardWelcome();
        location.assign("/offers");
      }, 430);
    });
    document.body.style.overflow = "hidden";
    document.body.style.visibility = "";
    document.documentElement.classList.remove("st-ny-fullscreen-preparing");
    document.body.appendChild(overlay);
    overlay.querySelector(".st-ny-fullscreen__close").focus({ preventScroll: true });
    watchHandoff();
  }

  function init() {
    var pending = !!getIntent();
    if (pending) {
      // OAuth callbacks can return with ?code or tokens in the hash; keep the
      // legacy welcome splash deferred on those routes too while handoff is pending.
      installWelcomeGate();
      watchHandoff();
    }
    if (!isHomeRoute()) return;
    var now = Date.now();
    var inSeason = now >= C.start && now < C.end;
    var shouldShow = inSeason && !seenToday() && !hasActiveUser() && !authFlowMarked() && !pending;
    if (shouldShow) installWelcomeGate();
    if (!shouldShow) return;
    document.body.style.visibility = "hidden";
    injectStyles(mount);
  }

  if (document.readyState === "loading") {
    if (isHomeRoute() && Date.now() >= C.start && Date.now() < C.end && !seenToday() && !hasActiveUser() && !authFlowMarked() && !getIntent()) {
      if (document.body) document.body.style.visibility = "hidden";
    }
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else init();
})();