/* New Year 2027 season configuration — local device time. */
(function (window) {
  "use strict";
  window.SUDANESE_TOUCH_SEASON_CONFIG = Object.freeze({
    id: "new-year-2027",
    name: "ليلة رأس السنة",
    timezone: "local",
    start: Object.freeze({ year: 2026, month: 12, day: 25, hour: 0, minute: 0, second: 0 }),
    countdownTarget: Object.freeze({ year: 2027, month: 1, day: 1, hour: 0, minute: 0, second: 0 }),
    end: Object.freeze({ year: 2027, month: 1, day: 2, hour: 0, minute: 0, second: 0 }),
    celebrationMinutes: 60,
    adSlides: Object.freeze([
      // Rua swap (2027-01-02): top banner shows the five ready-made platform
      // ad images full-frame, text and CTA inside each image, 8s rotation.
      Object.freeze({ type: "image", layout: "full", audience: "merchants", src: "/assets/ads/st-banner-1-final.jpg", title: "سوقك ومتجرك في مكان واحد", text: "افتحي متجرك مجانًا واعرضي منتجاتك لكل العالم", href: "/", cta: "سجل الآن مجانًا" }),
      Object.freeze({ type: "image", layout: "full", audience: "providers", src: "/assets/ads/st-banner-2-final.jpg", title: "شغلك يوصل لكل العالم", text: "قدم خدمتك وخلي السودانيين يلقوك وين ما كانوا", href: "/", cta: "سجل الآن مجانًا" }),
      Object.freeze({ type: "image", layout: "full", audience: "customers", src: "/assets/ads/st-banner-3-final.jpg", title: "من السودان إلى كل العالم", text: "تسوقي وتواصلي مع السودانيين في أي بلد", href: "/", cta: "سجل الآن مجانًا" }),
      Object.freeze({ type: "image", layout: "full", audience: "merchants", src: "/assets/ads/st-banner-4-final.jpg", title: "للرجال والنساء في كل الدول", text: "افتح متجرك، اعرض منتجاتك، وخلي الناس تلقاك", href: "/", cta: "سجل الآن مجانًا" }),
      Object.freeze({ type: "image", layout: "full", audience: "platform", src: "/assets/ads/st-banner-5-final.jpg", title: "السودان واحد يجمعنا", text: "تجار ومقدمو خدمات وعملاء في لمة واحدة", href: "/", cta: "سجل الآن مجانًا" })
    ]),
    previewQuery: "season-preview",
    previewValue: "new-year-2027",
    mountSelector: "#appMain",
    routes: Object.freeze(["/", "/offers", "/store"]),
    assets: Object.freeze({
      santa: "/assets/seasons/new-year-2027/santa.png",
      sleigh: "/assets/seasons/new-year-2027/sleigh-gifts.png"
    }),
    copy: Object.freeze({
      eyebrow: "ليلة رأس السنة",
      greeting: "كل عام وأنتم بخير",
      welcome: "يا مرحب بيكم في ٢٠٢٧",
      countdownLabel: "العد التنازلي لبداية ٢٠٢٧",
      days: "يوم",
      hours: "ساعة",
      minutes: "دقيقة",
      seconds: "ثانية"
    })
  });
})(window);
