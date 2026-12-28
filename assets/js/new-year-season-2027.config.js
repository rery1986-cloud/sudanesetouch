/* New Year 2027 season configuration — local device time. */
(function (window) {
  "use strict";
  window.SUDANESE_TOUCH_SEASON_CONFIG = Object.freeze({
    id: "new-year-2027",
    name: "ليلة رأس السنة",
    timezone: "local",
    start: Object.freeze({ year: 2026, month: 12, day: 25, hour: 0, minute: 0, second: 0 }),
    countdownTarget: Object.freeze({ year: 2027, month: 1, day: 1, hour: 0, minute: 0, second: 0 }),
    end: Object.freeze({ year: 2027, month: 1, day: 3, hour: 0, minute: 0, second: 0 }),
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
