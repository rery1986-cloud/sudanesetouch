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
      Object.freeze({ type: "image", audience: "merchants", src: "/assets/hero.jpg", title: "لأصحاب المتاجر", text: "سجل متجرك مجانًا واعرض منتجاتك لزبائن سودانيين حول العالم", href: "/store", cta: "افتح متجرك" }),
      Object.freeze({ type: "image", audience: "providers", src: "/assets/henna.jpg", title: "لمقدمي الخدمات", text: "قدم خدمتك واستقبل حجوزاتك وأكمل مع عميلك عبر واتساب", href: "/providers", cta: "قدم خدمتك" }),
      Object.freeze({ type: "image", audience: "customers", src: "/assets/community.png", title: "للعملاء", text: "سوق ومساحة رقمية من السودان إلى كل العالم، لمتنا واحدة وين ما كنا", href: "/store", cta: "تصفح وتسوق" }),
      Object.freeze({ type: "image", audience: "offers", src: "/assets/makeup.jpg", title: "العروض والبازارات", text: "اكتشف عروض التجار والبازارات السودانية", href: "/offers", cta: "شوف العروض" }),
      Object.freeze({ type: "image", audience: "platform", src: "/assets/nails.jpg", title: "سودانيز تاتش", text: "دليل السودانيين في كل مكان، يرحب بالجميع", href: "/faq", cta: "اعرف أكثر" })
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
