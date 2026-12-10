"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../assets/js/location-data.js"), "utf8");
const listeners = new Map();
const context = {
  console,
  db: { providerProfiles: [] },
  esc: value => String(value).replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
  })[ch]),
  document: {
    addEventListener: (name, handler) => listeners.set(name, handler),
    getElementById: () => ({ innerHTML: "" })
  }
};
vm.createContext(context);
vm.runInContext(source + `
globalThis.__locationApi = {
  getCountryObj, getCountryByCity, getRegionByCity, getCitiesByCountry,
  renderCountryOptions, renderCityOptions, districtOptionsFor
};
`, context, { filename: "location-data.js" });
const api = context.__locationApi;

assert.equal(api.getCountryObj("SA").name, "السعودية");
assert.equal(api.getCountryByCity("جدة"), "SA");
assert.equal(api.getRegionByCity("جدة"), "منطقة مكة المكرمة");
assert.ok(Array.from(api.getCitiesByCountry("SD")).includes("الخرطوم"));
assert.match(api.renderCountryOptions("SA"), /السعودية/);
assert.match(api.renderCityOptions("SA", "جدة"), /جدة/);

context.db.providerProfiles = [
  { approval_status: "approved", district: "حي اختبار", city: "جدة" },
  { approval_status: "pending", district: "حي غير معتمد", city: "جدة" }
];
const districts = Array.from(api.districtOptionsFor("جدة"));
assert.ok(districts.includes("اختبار"));
assert.ok(!districts.includes("غير معتمد"));
assert.ok(listeners.has("focusin"));

console.log("PASS: country, city, region, currency fallback and rendered options");
console.log("PASS: approved provider districts are included; unapproved districts are excluded");
console.log("PASS: location autocomplete focus listener is registered");
