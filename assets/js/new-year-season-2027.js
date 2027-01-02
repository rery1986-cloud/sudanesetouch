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
  var celebrationEndsAt = new Date(countdownAt.getTime() + (config.celebrationMinutes || 60) * 60000);
  var fireworksStarted = false;
  var welcomeFireworksStarted = false;
  var welcomeObserver = null;
  var welcomeTimer = null;
  var adTimer = null;
  var adIndex = 0;

  function phaseAt(now) {
    var t = now.getTime();
    if (t < startsAt.getTime()) return "before";
    if (t < countdownAt.getTime()) return "countdown";
    if (t < celebrationEndsAt.getTime()) return "celebration";
    if (t < endsAt.getTime()) return "new-year-day";
    return "ads";
  }
  window.__ST_SEASON_PHASE__ = phaseAt;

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
      maybeCelebrate(banner, now);
      return;
    }
    countdown.innerHTML = countdownMarkup(now);
  }

  function celebrationEligible(now, storageKey) {
    var phase = phaseAt(now);
    if (phase === "celebration") return true;
    if (phase !== "new-year-day") return false;
    try {
      return !window.localStorage.getItem(storageKey);
    } catch (error) {
      return false;
    }
  }

  function reducedMotion() {
    return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  function runFireworks(host) {
    var canvas = document.createElement("canvas");
    canvas.className = "st-season-fireworks-canvas";
    canvas.setAttribute("aria-hidden", "true");
    host.appendChild(canvas);
    var ctx = canvas.getContext("2d");
    if (!ctx) { canvas.remove(); return; }
    var width = canvas.width = host.clientWidth || 800;
    var height = canvas.height = host.clientHeight || 300;
    var colors = ["#f6d58c", "#e8a4b7", "#ffffff", "#8eb9ad", "#ffc52e"];
    var particles = [];
    var started = Date.now();
    function burst() {
      var cx = width * (0.15 + Math.random() * 0.7);
      var cy = height * (0.15 + Math.random() * 0.45);
      var color = colors[Math.floor(Math.random() * colors.length)];
      for (var i = 0; i < 42; i++) {
        var angle = (Math.PI * 2 * i) / 42;
        var speed = 1 + Math.random() * 2.6;
        particles.push({ x: cx, y: cy, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: 1, color: color });
      }
    }
    burst();
    var burstTimer = window.setInterval(burst, 900);
    (function frame() {
      ctx.clearRect(0, 0, width, height);
      particles = particles.filter(function (p) { return p.life > 0; });
      particles.forEach(function (p) {
        p.x += p.vx; p.y += p.vy; p.vy += 0.02; p.life -= 0.012;
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2); ctx.fill();
      });
      ctx.globalAlpha = 1;
      if (Date.now() - started < 18000) window.requestAnimationFrame(frame);
      else { window.clearInterval(burstTimer); canvas.remove(); }
    })();
  }

  function maybeCelebrate(banner, now) {
    if (fireworksStarted || !celebrationEligible(now, "st-ny2027-celebrated")) return;
    if (reducedMotion()) return;
    fireworksStarted = true;
    try { window.localStorage.setItem("st-ny2027-celebrated", "1"); } catch (error) {}
    runFireworks(banner);
  }

  /* The first-visit welcome card covers the whole screen, so a visitor who
     arrives around midnight would miss the banner fireworks behind it. Run
     the same celebration over the card itself; the canvas never blocks taps. */
  function maybeCelebrateWelcome() {
    if (welcomeFireworksStarted) return;
    var welcome = document.getElementById("welcomeSplash");
    if (!welcome) return;
    if (!celebrationEligible(new Date(), "st-ny2027-welcome-celebrated")) return;
    if (reducedMotion()) return;
    welcomeFireworksStarted = true;
    try { window.localStorage.setItem("st-ny2027-welcome-celebrated", "1"); } catch (error) {}
    runFireworks(welcome);
  }

  function watchWelcome() {
    maybeCelebrateWelcome();
    if (welcomeObserver || !document.body) return;
    welcomeObserver = new MutationObserver(maybeCelebrateWelcome);
    welcomeObserver.observe(document.body, { childList: true });
    var now = new Date();
    if (now.getTime() >= startsAt.getTime() && now.getTime() < countdownAt.getTime()) {
      welcomeTimer = window.setTimeout(maybeCelebrateWelcome, countdownAt.getTime() - now.getTime() + 50);
    }
  }

  function createAdBanner() {
    var slides = config.adSlides || [];
    var banner = document.createElement("section");
    banner.id = "st-ad-banner";
    banner.className = "st-ad-banner";
    banner.setAttribute("dir", "rtl");
    banner.setAttribute("lang", "ar");
    banner.setAttribute("aria-label", "إعلانات سودانيز تاتش");
    banner.innerHTML = '<div class="st-ad-slides">' + slides.map(function (slide, index) {
      var media;
      if (slide.type === "video") {
        media = '<video class="st-ad-media" src="' + slide.src + '" poster="' + (slide.poster || "") + '" muted loop playsinline preload="metadata"></video><img class="st-ad-media st-ad-fallback" src="' + (slide.poster || "") + '" alt="" loading="lazy">';
      } else if (slide.layout === "sections") {
        // Homepage main-sections cards, same copy/icons as the homepage.
        media = '<div class="st-ad-media st-ad-sections" aria-hidden="true">' +
          '<div class="st-ad-section-card"><span class="st-ad-section-icon">🛍️</span><strong>المتجر والمنتجات</strong><small>تسوّق من المتاجر</small></div>' +
          '<div class="st-ad-section-card"><span class="st-ad-section-icon">✨</span><strong>الخدمات</strong><small>اعثر على خدمة</small></div>' +
          '<div class="st-ad-section-card"><span class="st-ad-section-icon">🎪</span><strong>البازارات والعروض</strong><small>اكتشف الجديد</small></div></div>';
      } else if (slide.images && slide.images.length > 1) {
        media = '<div class="st-ad-media st-ad-collage st-ad-collage-' + slide.layout + '" aria-hidden="true">' +
          slide.images.map(function (src) { return '<img src="' + src + '" alt="" loading="lazy">'; }).join("") + '</div>';
      } else {
        media = '<img class="st-ad-media" src="' + slide.src + '" alt="" loading="lazy">';
      }
      if (slide.layout === "full") {
        return '<article class="st-ad-slide st-ad-slide-full' + (index === 0 ? " is-active" : "") + '" data-audience="' + (slide.audience || "") + '">' +
          '<a class="st-ad-full-link" href="' + slide.href + '" aria-label="' + slide.title + ' — ' + slide.cta + '">' + media + '</a></article>';
      }
      return '<article class="st-ad-slide' + (index === 0 ? " is-active" : "") + '" data-audience="' + (slide.audience || "") + '">' + media +
        '<div class="st-ad-copy"><h2>' + slide.title + '</h2><p>' + slide.text + '</p>' +
        '<a class="st-ad-cta" href="' + slide.href + '">' + slide.cta + '</a></div></article>';
    }).join("") + '</div><div class="st-ad-dots" role="tablist" aria-label="شرائح الإعلانات">' +
      slides.map(function (_, index) {
        return '<button type="button" class="st-ad-dot' + (index === 0 ? " is-active" : "") + '" data-ad-index="' + index + '" aria-label="شريحة ' + (index + 1) + '"></button>';
      }).join("") + '</div>';
    function show(index) {
      adIndex = (index + slides.length) % slides.length;
      banner.querySelectorAll(".st-ad-slide").forEach(function (el, i) {
        el.classList.toggle("is-active", i === adIndex);
        var video = el.querySelector("video");
        if (video) { if (i === adIndex) { var p = video.play(); if (p && p.catch) p.catch(function () {}); } else video.pause(); }
      });
      banner.querySelectorAll(".st-ad-dot").forEach(function (el, i) { el.classList.toggle("is-active", i === adIndex); });
    }
    function startAuto() {
      stopAuto();
      if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      adTimer = window.setInterval(function () { show(adIndex + 1); }, 8000);
    }
    function stopAuto() { if (adTimer !== null) { window.clearInterval(adTimer); adTimer = null; } }
    banner.querySelectorAll(".st-ad-dot").forEach(function (dot) {
      dot.addEventListener("click", function () { show(Number(dot.getAttribute("data-ad-index"))); startAuto(); });
    });
    banner.addEventListener("pointerdown", stopAuto);
    banner.addEventListener("pointerup", startAuto);
    banner.addEventListener("mouseenter", stopAuto);
    banner.addEventListener("mouseleave", startAuto);
    var touchX = null;
    banner.addEventListener("touchstart", function (e) { touchX = e.touches[0].clientX; stopAuto(); }, { passive: true });
    banner.addEventListener("touchend", function (e) {
      if (touchX !== null) {
        var dx = e.changedTouches[0].clientX - touchX;
        if (Math.abs(dx) > 40) show(adIndex + (dx < 0 ? 1 : -1));
      }
      touchX = null; startAuto();
    }, { passive: true });
    show(0);
    startAuto();
    return banner;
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
    if (!preview && now.getTime() < startsAt.getTime()) {
      removeBanner(); scheduleBoundaries(now); return;
    }
    if (!preview && now.getTime() >= endsAt.getTime()) {
      removeBanner();
      if (window.location.pathname === "/") {
        if (!root.querySelector("#st-ad-banner")) root.prepend(createAdBanner());
      } else {
        var ad = root.querySelector("#st-ad-banner");
        if (ad) ad.remove();
      }
      scheduleBoundaries(now); return;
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
    if ((preview && now.getTime() < celebrationEndsAt.getTime()) ||
        (!preview && now.getTime() >= startsAt.getTime() && now.getTime() < celebrationEndsAt.getTime())) {
      if (tickTimer === null) {
        tickTimer = window.setInterval(function () {
          var current = new Date();
          var currentBanner = root && root.querySelector("#st-new-year-season-2027");
          if (!isPreviewAllowed() && current.getTime() >= endsAt.getTime()) {
            stopTimer("tick"); queueRender(); return;
          }
          if (currentBanner) updateBanner(currentBanner, current);
          if (current.getTime() >= celebrationEndsAt.getTime()) stopTimer("tick");
        }, 1000);
      }
    } else stopTimer("tick");
  }

  function refresh() { queueRender(); }

  function init() {
    watchWelcome();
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
