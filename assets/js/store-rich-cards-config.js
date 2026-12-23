(function (root) {
  "use strict";
  // Single release switch: true = rich /s/ cards; false = plain /s/ redirect + legacy share URL.
  var enabled = false;
  if (root) root.STORE_RICH_CARDS_ENABLED = enabled;
  if (typeof module !== "undefined" && module.exports) module.exports = enabled;
})(typeof window !== "undefined" ? window : null);
