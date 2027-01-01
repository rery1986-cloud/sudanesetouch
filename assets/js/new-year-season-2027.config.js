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
      // Approved v5 (2027-01-01): collage of real platform store covers/logos
      // (جرتق الملكة، Marwa Khalifa، تفاصيل للعطور الذهبية، Wehad Majdi),
      // chosen without visible phone numbers.
      Object.freeze({ type: "image", layout: "quad", audience: "merchants", src: "https://gjoybqpjmiobsoskzlgf.supabase.co/storage/v1/object/public/media/da828711-dbfa-4437-a589-8d9d6c98602a/cover1796023575094.jpg", images: Object.freeze([
        "https://gjoybqpjmiobsoskzlgf.supabase.co/storage/v1/object/public/media/da828711-dbfa-4437-a589-8d9d6c98602a/cover1796023575094.jpg",
        "https://gjoybqpjmiobsoskzlgf.supabase.co/storage/v1/object/public/media/5a8a2d2c-6954-49ed-b759-b66a8a377c7c/cover1797312694904.jpg",
        "https://gjoybqpjmiobsoskzlgf.supabase.co/storage/v1/object/public/media/e5bcbc14-8824-4a3d-be5d-46d06062fec2/logo1798207284235.jpg",
        "https://gjoybqpjmiobsoskzlgf.supabase.co/storage/v1/object/public/media/c15a5329-a5f8-447b-956c-479335598069/cover1798228554647.jpg"
      ]), title: "لأصحاب المتاجر", text: "سجل متجرك مجانًا واعرض منتجاتك لزبائن سودانيين حول العالم", href: "/store", cta: "افتح متجرك" }),
      Object.freeze({ type: "image", layout: "trio", audience: "providers", src: "/assets/people/harim_avatar.jpg", images: Object.freeze([
        "/assets/people/harim_avatar.jpg", "/assets/people/mawada_1.jpg", "/assets/people/shireen_1.jpg"
      ]), title: "لمقدمي الخدمات", text: "قدم خدمتك واستقبل حجوزاتك وأكمل مع عميلك عبر واتساب", href: "/providers", cta: "قدم خدمتك" }),
      Object.freeze({ type: "image", layout: "sections", audience: "customers", src: "/assets/community.png", title: "للعملاء", text: "سوق ومساحة رقمية من السودان إلى كل العالم، لمتنا واحدة وين ما كنا", href: "/store", cta: "تصفح وتسوق" }),
      Object.freeze({ type: "image", layout: "trio", audience: "offers", src: "/assets/people/harim_bride.jpg", images: Object.freeze([
        "/assets/people/harim_bride.jpg", "/assets/hero.jpg", "/assets/makeup.jpg"
      ]), title: "العروض والبازارات", text: "اكتشف عروض التجار والبازارات السودانية", href: "/offers", cta: "شوف العروض" }),
      Object.freeze({ type: "image", audience: "platform", src: "/assets/community.png", title: "سودانيز تاتش", text: "دليل السودانيين في كل مكان، يرحب بالجميع", href: "/faq", cta: "اعرف أكثر" })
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
