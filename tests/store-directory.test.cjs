"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const core = require("../assets/js/store-directory.js");

test("normalizes Arabic diacritics and common letter variants", () => {
  assert.equal(core.normalize("أَحْمَدٌ"), "احمد");
  assert.equal(core.normalize("هديّة"), "هديه");
});

test("search matches Arabic store names", () => {
  const stores = [
    { id: "1", business_name: "متجر الأناقة السودانية" },
    { id: "2", business_name: "سوق العطور" }
  ];
  assert.deepEqual(core.filterStores(stores, "الاناقة"), [stores[0]]);
});

test("search matches English display names", () => {
  const stores = [
    { id: "1", business_name: "متجر", display_name: "Sudan Style" },
    { id: "2", business_name: "متجر آخر", display_name: "Blue Market" }
  ];
  assert.deepEqual(core.filterStores(stores, "sudan style"), [stores[0]]);
});

test("same names with different IDs remain separate records", () => {
  const stores = [
    { id: "sajda-a", business_name: "Sajda sdeeg" },
    { id: "sajda-b", business_name: "Sajda sdeeg" }
  ];
  const result = core.filterStores(stores, "sajda");
  assert.equal(result.length, 2);
  assert.notEqual(result[0].id, result[1].id);
});

test("empty search restores the full original list and order", () => {
  const stores = [{ id: "b", business_name: "Beta" }, { id: "a", business_name: "Alpha" }];
  assert.deepEqual(core.filterStores(stores, ""), stores);
  assert.deepEqual(core.filterStores(stores, "   "), stores);
});

test("known stores without ratings display New, not zero stars", () => {
  assert.equal(core.ratingText("loaded", undefined), "جديد");
  assert.equal(core.ratingText("loaded", { avg: 0, count: 0 }), "جديد");
});

test("real rating average and count are displayed", () => {
  assert.equal(core.ratingText("loaded", { avg: 4.75, count: 8 }), "★ 4.8 (8)");
});

test("unknown and loading rating states are not mislabeled as unrated", () => {
  assert.equal(core.ratingText("error", undefined), "التقييم غير متاح حالياً");
  assert.equal(core.ratingText("loading", undefined), "جاري تحميل التقييم");
});

test("first-letter fallback uses the first visible character", () => {
  assert.equal(core.firstInitial({ business_name: "  سُوق النيل" }), "س");
  assert.equal(core.firstInitial({ business_name: "" }), "م");
});
test("country filter keeps only stores from the selected country", () => {
  const stores = [
    { id: "1", business_name: "متجر جدة", country_code: "SA", country_name: "السعودية", city: "جدة" },
    { id: "2", business_name: "متجر القاهرة", country_code: "EG", country_name: "مصر", city: "القاهرة" },
    { id: "3", business_name: "متجر الرياض", country_code: "sa", country_name: "السعودية", city: "الرياض" }
  ];
  assert.deepEqual(core.filterStores(stores, "", "EG").map(s => s.id), ["2"]);
  assert.deepEqual(core.filterStores(stores, "", "SA").map(s => s.id), ["1", "3"]);
  assert.equal(core.filterStores(stores, "", "").length, 3);
});

test("country filter combines with search and country/city names", () => {
  const stores = [
    { id: "1", business_name: "عطور النيل", country_code: "EG", country_name: "مصر", city: "القاهرة" },
    { id: "2", business_name: "عطور الخليج", country_code: "SA", country_name: "السعودية", city: "جدة" }
  ];
  assert.deepEqual(core.filterStores(stores, "عطور", "EG").map(s => s.id), ["1"]);
  assert.deepEqual(core.filterStores(stores, "مصر", "").map(s => s.id), ["1"]);
  assert.deepEqual(core.filterStores(stores, "جدة", "EG"), []);
});

test("country counts are honest and sorted by count", () => {
  const stores = [
    { id: "1", country_code: "EG", country_name: "مصر" },
    { id: "2", country_code: "SA", country_name: "السعودية" },
    { id: "3", country_code: "SA", country_name: "السعودية" },
    { id: "4" }
  ];
  const counts = core.countryCounts(stores);
  assert.deepEqual(counts.map(c => [c.code, c.count]), [["SA", 2], ["EG", 1]]);
  assert.equal(counts[0].flag, "🇸🇦");
  assert.equal(core.CURRENCY.EG, "EGP");
});
