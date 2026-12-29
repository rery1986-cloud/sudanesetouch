/* التسجيل والدخول: نافذة التسجيل عند دخول أي قسم، عودة إلى نفس الصفحة بعد الدخول،
   وتنبيه هادئ بعد التصفح على الصفحة الرئيسية.
   لا يفتح نفسه فوق نافذة أخرى، ولا يمنع التصفح في الصفحة الرئيسية. */
(function (global) {
  "use strict";

  /* ═══ سطر واحد: "mandatory" نافذة لا تُغلق، أو "dismissible" يمكن إغلاقها ═══ */
  var SECTION_MODE = "mandatory";

  var RETURN_KEY = "st_return_path";
  var SEEN_KEY = "st_signup_nudge_at";
  var SECTION_KEY = "st_section_gate_dismissed";
  var DB_KEY = "lamsa_platform_db_v1";
  var SHOW_AFTER_MS = 45000;   // التنبيه الهادئ بعد ٤٥ ثانية تصفح على الرئيسية
  var REPEAT_DAYS = 7;         // لا يعود قبل أسبوع بعد إغلاقه
  var OPEN_SECTIONS = { explore: 1, offers: 1, shop: 1, provider: 1, messages: 1 };

  var gateActive = false;
  var observer = null;
  var retryTimer = null;
  var retryCount = 0;

  function isLoggedIn() {
    try { if (global.__stAuth && typeof global.__stAuth.isLoggedIn === "function") return !!global.__stAuth.isLoggedIn(); } catch (e) {}
    try {
      var raw = global.localStorage.getItem(DB_KEY);
      if (!raw) return false;
      var db = JSON.parse(raw);
      var id = db && db.currentUserId;
      return id !== null && id !== undefined && id !== "" && id !== 0 && id !== "0";
    } catch (e) { return false; }
  }

  function modalOpen() {
    var m = document.getElementById("modalRoot");
    return !!(m && !m.classList.contains("hidden"));
  }

  function blockingOverlay() {
    var s = document.getElementById("welcomeSplash");
    if (s && s.offsetParent !== null) return true;
    var ny = document.querySelector(".st-ny-fullscreen");
    if (ny && ny.offsetParent !== null) return true;
    return false;
  }

  function sectionDismissed() {
    try { return global.sessionStorage.getItem(SECTION_KEY) === "1"; } catch (e) { return false; }
  }

  function markSectionDismissed() {
    try { global.sessionStorage.setItem(SECTION_KEY, "1"); } catch (e) {}
    gateActive = false;
  }

  /* في الوضع الإلزامي يُخفى زر الإغلاق عن نافذتي التسجيل والدخول فقط.
     نوافذ أخرى (الشروط، السياسات، التفاصيل) تبقى تُغلق عادي. */
  function decorate() {
    var cont = document.getElementById("modalContent");
    var close = document.getElementById("closeModalBtn");
    if (!cont || !close) return;
    var auth = cont.querySelector("#regForm") || cont.querySelector("#loginForm");
    if (!auth || !gateActive) { close.style.display = ""; return; }
    if (SECTION_MODE === "mandatory") {
      close.style.display = "none";
    } else {
      close.style.display = "";
      close.addEventListener("click", markSectionDismissed);
    }
  }

  function openGate() {
    if (!global.__stAuth || typeof global.__stAuth.gate !== "function") return;
    var nudge = document.getElementById("stSignupNudge");
    if (nudge) nudge.remove();
    gateActive = true;
    global.__stAuth.gate();
    decorate();
  }

  function retryLater(route) {
    if (retryCount > 40) { retryCount = 0; return; }
    retryCount += 1;
    clearTimeout(retryTimer);
    retryTimer = setTimeout(function () {
      if (isLoggedIn() || !OPEN_SECTIONS[route] || modalOpen()) { retryCount = 0; return; }
      if (blockingOverlay()) { retryLater(route); return; }
      retryCount = 0;
      openGate();
    }, 1500);
  }

  function onSection(route) {
    if (!route || !OPEN_SECTIONS[route]) { gateActive = false; return; }
    if (isLoggedIn()) { gateActive = false; return; }
    if (SECTION_MODE !== "mandatory" && sectionDismissed()) return;
    if (modalOpen()) return;
    if (blockingOverlay()) { retryLater(route); return; }
    openGate();
  }

  function loggedInLocal() {
    try {
      var raw = global.localStorage.getItem(DB_KEY);
      if (!raw) return false;
      var db = JSON.parse(raw);
      var id = db && db.currentUserId;
      return id !== null && id !== undefined && id !== "" && id !== 0 && id !== "0";
    } catch (e) { return false; }
  }

  function dismissedRecently() {
    try {
      var at = Number(global.localStorage.getItem(SEEN_KEY) || 0);
      if (!at) return false;
      return (Date.now() - at) < REPEAT_DAYS * 86400000;
    } catch (e) { return false; }
  }

  function dismiss() {
    try { global.localStorage.setItem(SEEN_KEY, String(Date.now())); } catch (e) {}
    var el = document.getElementById("stSignupNudge");
    if (el) el.remove();
  }

  /* التنبيه الهادئ على الصفحة الرئيسية وحدها */
  function eligiblePath() {
    var p = global.location.pathname || "/";
    return p === "" || p === "/" || p === "/index.html";
  }

  function card() {
    var box = document.createElement("div");
    box.id = "stSignupNudge";
    box.setAttribute("dir", "rtl");
    box.style.cssText = "position:fixed;inset-inline:12px;bottom:14px;z-index:60;max-width:520px;margin:0 auto;" +
      "background:#FBF7F2;border:1px solid #E8DACA;border-radius:18px;box-shadow:0 10px 30px rgba(74,51,42,.18);" +
      "padding:12px 14px;font-family:Cairo,system-ui,sans-serif;color:#4A332A;display:flex;gap:10px;align-items:flex-start";
    box.innerHTML =
      '<div style="flex:1">' +
      '<div style="font-size:13px;font-weight:800;margin-bottom:2px">تريد حفظ مشترياتك ومتابعة طلباتك؟</div>' +
      '<div style="font-size:11px;color:#735447;line-height:1.7;margin-bottom:8px">إنشاء حساب يستغرق دقيقة، ويتيح لك الرجوع إلى كل شيء من أي جهاز.</div>' +
      '<div style="display:flex;gap:8px">' +
      '<button type="button" data-st-nudge-go style="font-size:12px;font-weight:800;padding:.5rem .9rem;border-radius:12px;border:1px solid #6D1A36;background:#6D1A36;color:#fff">إنشاء حساب</button>' +
      '<button type="button" data-st-nudge-later style="font-size:12px;font-weight:800;padding:.5rem .9rem;border-radius:12px;border:1px solid #E8DACA;background:#fff;color:#4A332A">لاحقاً</button>' +
      '</div></div>' +
      '<button type="button" data-st-nudge-x aria-label="إغلاق" style="width:24px;height:24px;border-radius:50%;border:0;background:#EFE0C3;color:#4A332A;font-weight:800;cursor:pointer">✕</button>';
    box.querySelector("[data-st-nudge-go]").onclick = function () {
      dismiss();
      if (global.__stAuth && typeof global.__stAuth.gate === "function") global.__stAuth.gate();
    };
    box.querySelector("[data-st-nudge-later]").onclick = dismiss;
    box.querySelector("[data-st-nudge-x]").onclick = dismiss;
    return box;
  }

  function maybeShow() {
    if (document.getElementById("stSignupNudge")) return;
    if (!eligiblePath() || isLoggedIn() || dismissedRecently() || modalOpen()) return;
    try { if (global.localStorage.getItem(RETURN_KEY)) return; } catch (e) {}
    document.body.appendChild(card());
  }

  function start() {
    if (!document.body) return;
    var cont = document.getElementById("modalContent");
    if (cont && global.MutationObserver) {
      observer = new global.MutationObserver(decorate);
      observer.observe(cont, { childList: true });
    }
    var entered = Date.now();
    setTimeout(maybeShow, SHOW_AFTER_MS);
    setInterval(function () {
      if (Date.now() - entered < SHOW_AFTER_MS) return;
      if (isLoggedIn()) { var el = document.getElementById("stSignupNudge"); if (el) el.remove(); }
      else maybeShow();
    }, 15000);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();

  global.LamsaSignupNudge = { show: maybeShow, dismiss: dismiss, onSection: onSection, loggedInLocal: loggedInLocal };
}(window));
