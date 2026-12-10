(function () {
  "use strict";

  function countryFor(value) {
    var list = Array.isArray(window.COUNTRY_LIST) ? window.COUNTRY_LIST : [];
    var text = String(value || "").trim();
    if (!text) return null;
    if (Object.prototype.hasOwnProperty.call(window.WA_DIAL || {}, text)) {
      return { code: text };
    }
    return list.find(function (country) {
      return Array.isArray(country.cities) && country.cities.includes(text);
    }) || null;
  }

  function intl(phone, cityOrCountry) {
    var raw = String(phone || "").trim();
    if (!raw) return "";
    var digits = raw.replace(/[^0-9]/g, "");
    if (!digits) return "";
    var dialMap = window.WA_DIAL || {};
    var explicit = raw.charAt(0) === "+" || digits.indexOf("00") === 0;
    if (digits.indexOf("00") === 0) digits = digits.slice(2);
    var context = countryFor(cityOrCountry);
    var dial = context && dialMap[context.code] ? String(dialMap[context.code]) : "";
    if (explicit) {
      if (dial && digits.indexOf(dial) === 0) {
        digits = dial + digits.slice(dial.length).replace(/^0/, "");
      }
      return digits;
    }
    if (!dial) return "";
    if (digits.indexOf(dial) === 0 && digits.length >= dial.length + 8) return digits;
    return dial + digits.replace(/^0/, "");
  }

  function currencyOptions() {
    var map = window.CURRENCY_BY_COUNTRY || {};
    var values = Array.from(new Set(Object.values(map)));
    return [{ value: "", label: "اختاري العملة" }].concat(values.map(function (value) {
      return { value: value, label: value };
    }));
  }

  window.stPhone = { intl: intl };
  window.stCurrency = {
    options: currencyOptions,
    forCity: function (city) {
      var list = Array.isArray(window.COUNTRY_LIST) ? window.COUNTRY_LIST : [];
      var country = list.find(function (item) {
        return Array.isArray(item.cities) && item.cities.includes(String(city || "").trim());
      });
      var map = window.CURRENCY_BY_COUNTRY || {};
      return country ? (map[country.code] || "") : "";
    }
  };
}());
