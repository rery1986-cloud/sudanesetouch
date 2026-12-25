/* New Year 2027 season engine — isolated from the main application. */
(function () {
  "use strict";

  var config = window.SUDANESE_TOUCH_SEASON_CONFIG;
  if (!config || !document || !window) return;

  var root = null;
  var observer = null;
  var tickTimer = null;
  var startTimer = null;
  var endTimer = null;
  var renderQueued = false;

  function localDate(parts) {
    return new Date(parts.year, parts.month - 1, parts.day, parts.hour || 0, parts.minute || 0, parts.second || 0, 0);
  }

  var startsAt = localDate(config.start);
  var countdownAt = localDate(config.countdownTarget);
  var endsAt = localDate(config.end);

  function isPreviewAllowed() {
    if (!window.location.hostname.toLowerCase().endsWith(".vercel.app")) return false;
    try {
      return new URLSearchParams(window.location.search).get(config.previewQuery) === config.previewValue;
    } catch (error) {
      return false;
    }
  }

  function isStoreRoute() {
    var path = window.location.pathname;
    return path === "/store" || path === "/s" || path.indexOf("/s/") === 0;
  }

  function isSupportedRoute() {
    return config.routes.indexOf(window.location.pathname) !== -1 || isStoreRoute();
  }

  function stopTimer(name) {
    if (name === "tick" && tickTimer !== null) { window.clearInterval(tickTimer); tickTimer = null; }
    if (name === "start" && startTimer !== null) { window.clearTimeout(startTimer); startTimer = null; }
    if (name === "end" && endTimer !== null) { window.clearTimeout(endTimer); endTimer = null; }
  }

  function removeBanner() {
    if (!root) root = document.querySelector(config.mountSelector);
    if (!root) return;
    var current = root.querySelector("#st-new-year-season-2027");
    if (current) current.remove();
  }

  function formatUnit(value) { return String(value).padStart(2, "0"); }

  function countdownMarkup(now) {
    var remaining = Math.max(0, countdownAt.getTime() - now.getTime());
    if (remaining <= 0) return '<div class="st-season-greeting" role="status">' + config.copy.greeting + '</div>';
    var totalSeconds = Math.floor(remaining / 1000);
    var days = Math.floor(totalSeconds / 86400);
    var hours = Math.floor((totalSeconds % 86400) / 3600);
    var minutes = Math.floor((totalSeconds % 3600) / 60);
    var seconds = totalSeconds % 60;
    function cell(value, label) {
      return '<div class="st-season-count-cell"><span class="st-season-count-number">' + formatUnit(value) +
        '</span><span class="st-season-count-label">' + label + '</span></div>';
    }
    return '<div class="st-season-countdown" role="timer" aria-label="' + config.copy.countdownLabel + '">' +
      cell(days, config.copy.days) + cell(hours, config.copy.hours) +
      cell(minutes, config.copy.minutes) + cell(seconds, config.copy.seconds) + '</div>';
  }

  function attachImageFallbacks(banner) {
    banner.querySelectorAll("img").forEach(function (image) {
      image.addEventListener("error", function () {
        image.hidden = true;
        var parent = image.closest(".st-season-art");
        if (parent) parent.classList.add("st-season-art-empty");
      }, { once: true });
    });
  }

  function offersWaveLine(text) {
    return Array.from(text).map(function (character, index) {
      return '<span class="st-season-offers-cta-letter" data-letter="' + (character === " " ? " " : character) + '" style="--letter-index:' + index + '" aria-hidden="true">' +
        (character === " " ? "&nbsp;" : character) + '</span>';
    }).join("");
  }

  function createBanner(now) {
    var banner = document.createElement("section");
    var isOffers = window.location.pathname === "/offers";
    var isStore = isStoreRoute();
    banner.id = "st-new-year-season-2027";
    banner.className = "st-season-banner" + (isOffers ? " st-season-banner-compact" : "") + (isStore ? " st-season-store-touch" : "");
    banner.setAttribute("dir", "rtl");
    banner.setAttribute("lang", "ar");
    banner.setAttribute("aria-label", isStore ? "احتفال المتجر برأس السنة ٢٠٢٧" : (isOffers ? "عروض نهاية السنة" : "احتفال ليلة رأس السنة ٢٠٢٧"));

    if (isStore) {
      banner.innerHTML =
        '<div class="st-season-store-balloons" aria-hidden="true">' +
          '<span class="st-season-store-balloon b1"></span><span class="st-season-store-balloon b2"></span>' +
          '<span class="st-season-store-balloon b3"></span><span class="st-season-store-balloon b4"></span>' +
          '<span class="st-season-store-balloon b5"></span><span class="st-season-store-balloon b6"></span>' +
          '<span class="st-season-store-balloon b7"></span><span class="st-season-store-balloon b8"></span>' +
          '<span class="st-season-store-balloon b9"></span>' +
        '</div>' +
        '<div class="st-season-store-inner">' +
          '<div class="st-season-store-art st-season-store-sleigh st-season-art"><img src="' + config.assets.sleigh + '" alt="" aria-hidden="true" loading="eager" decoding="async"></div>' +
          '<div class="st-season-store-copy">' +
            '<p class="st-season-store-eyebrow">ليلة رأس السنة</p><h2>٢٠٢٧</h2>' +
            '<p class="st-season-store-welcome">' + config.copy.welcome + '</p>' +
            '<div class="st-season-count-wrap"><p class="st-season-count-title">' + config.copy.countdownLabel + '</p><div data-season-countdown></div></div>' +
          '</div>' +
          '<div class="st-season-store-art st-season-store-santa st-season-art"><img src="' + config.assets.santa + '" alt="" aria-hidden="true" loading="eager" decoding="async"></div>' +
        '</div>';
    } else if (isOffers) {
      banner.innerHTML =
        '<div class="st-season-offers-balloons" aria-hidden="true">' +
          '<span class="st-season-store-balloon b1"></span><span class="st-season-store-balloon b2"></span>' +
          '<span class="st-season-store-balloon b3"></span><span class="st-season-store-balloon b4"></span>' +
          '<span class="st-season-store-balloon b5"></span><span class="st-season-store-balloon b6"></span>' +
          '<span class="st-season-store-balloon b7"></span><span class="st-season-store-balloon b8"></span>' +
          '<span class="st-season-store-balloon b9"></span>' +
        '</div>' +
        '<div class="st-season-offers-inner">' +
          '<h2 class="st-season-compact-title">رأس سنة سعيدة ٢٠٢٧</h2>' +
          '<div class="st-season-offers-cta" role="img" aria-label="الحق، عروض راس السنة">' +
            '<span class="st-season-offers-cta-line">' + offersWaveLine("الحق") + '</span>' +
            '<span class="st-season-offers-cta-line">' + offersWaveLine("عروض راس السنة") + '</span>' +
          '</div>' +
          '<div class="st-season-offers-art">' +
            '<div class="st-season-offers-santa"><img src="' + config.assets.santa + '" alt="بابا نويل" loading="lazy" decoding="async"></div>' +
            '<div class="st-season-offers-sleigh"><img src="' + config.assets.sleigh + '" alt="زلاجة سانتا والهدايا" loading="lazy" decoding="async"></div>' +
          '</div>' +
        '</div>';
    } else {
      banner.innerHTML =
        '<div class="st-season-fireworks" aria-hidden="true"></div>' +
        '<div class="st-season-inner">' +
          '<div class="st-season-art st-season-art-santa"><img src="' + config.assets.santa + '" alt="سانتا السوداني" loading="lazy" decoding="async"></div>' +
          '<div class="st-season-copy">' +
            '<p class="st-season-eyebrow">' + config.copy.eyebrow + '</p>' +
            '<h2 class="st-season-year">٢٠٢٧</h2>' +
            '<p class="st-season-greeting">' + config.copy.greeting + '</p>' +
            '<p class="st-season-welcome">' + config.copy.welcome + '</p>' +
            '<div class="st-season-count-wrap"><p class="st-season-count-title">' +
              config.copy.countdownLabel + '</p><div data-season-countdown></div></div>' +
          '</div>' +
          '<div class="st-season-art st-season-art-sleigh"><img src="' + config.assets.sleigh + '" alt="زلاجة سانتا وهدايا رأس السنة" loading="lazy" decoding="async"></div>' +
        '</div>';
    }

    attachImageFallbacks(banner);
    updateBanner(banner, now);
    return banner;
  }

  function updateBanner(banner, now) {
    var countdown = banner.querySelector("[data-season-countdown]");
    if (!countdown) return;
    if (now.getTime() >= countdownAt.getTime()) {
      countdown.innerHTML = '<div class="st-season-greeting st-season-greeting-final">' + config.copy.greeting + '</div>';
      stopTimer("tick");
      return;
    }
    countdown.innerHTML = countdownMarkup(now);
  }

  function queueRender() {
    if (renderQueued) return;
    renderQueued = true;
    window.setTimeout(function () { renderQueued = false; render(); }, 0);
  }

  function render() {
    root = document.querySelector(config.mountSelector);
    if (!root) return;
    if (!isSupportedRoute()) {
      removeBanner();
      stopTimer("tick"); stopTimer("start"); stopTimer("end");
      return;
    }
    var now = new Date();
    var preview = isPreviewAllowed();
    if (!preview && (now.getTime() < startsAt.getTime() || now.getTime() >= endsAt.getTime())) {
      removeBanner(); scheduleBoundaries(now); return;
    }
    var banner = root.querySelector("#st-new-year-season-2027");
    if (!banner) {
      banner = createBanner(now);
      root.prepend(banner);
    } else {
      updateBanner(banner, now);
    }
    scheduleBoundaries(now);
  }

  function scheduleBoundaries(now) {
    stopTimer("start"); stopTimer("end");
    var preview = isPreviewAllowed();
    if (!preview && now.getTime() < startsAt.getTime())
      startTimer = window.setTimeout(queueRender, Math.max(0, startsAt.getTime() - now.getTime() + 50));
    if (!preview && now.getTime() < endsAt.getTime())
      endTimer = window.setTimeout(queueRender, Math.max(0, endsAt.getTime() - now.getTime() + 50));
    if ((preview && now.getTime() < countdownAt.getTime()) ||
        (!preview && now.getTime() >= startsAt.getTime() && now.getTime() < countdownAt.getTime())) {
      if (tickTimer === null) {
        tickTimer = window.setInterval(function () {
          var current = new Date();
          var currentBanner = root && root.querySelector("#st-new-year-season-2027");
          if (!isPreviewAllowed() && current.getTime() >= endsAt.getTime()) {
            stopTimer("tick"); queueRender(); return;
          }
          if (currentBanner) updateBanner(currentBanner, current);
          if (current.getTime() >= countdownAt.getTime()) stopTimer("tick");
        }, 1000);
      }
    } else stopTimer("tick");
  }

  function refresh() { queueRender(); }

  function init() {
    root = document.querySelector(config.mountSelector);
    if (!root) return;
    if (observer) observer.disconnect();
    observer = new MutationObserver(queueRender);
    observer.observe(root, { childList: true });
    window.addEventListener("pageshow", refresh);
    window.addEventListener("popstate", refresh);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) refresh(); });
    render();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
  else init();
})();
