/* شريطا الرئيسية: لايف الآن ومطاعم قريبة — يربطان بقسمي /live و/restaurants */
(function () {
  "use strict";
  function init() {
    var root = document.getElementById("homeRestaurantsLive");
    if (!root || root.dataset.done) return;
    root.dataset.done = "1";
    var live = window.ST_LIVE ? window.ST_LIVE.stripHtml() : "";
    var rest = window.ST_RESTAURANTS ? window.ST_RESTAURANTS.stripHtml() : "";
    root.innerHTML =
      '<section class="sec-strip" dir="rtl">' + live + "</section>" +
      '<section class="sec-strip" dir="rtl">' + rest + "</section>";
  }
  window.homeRestaurantsLiveInit = init;
}());
