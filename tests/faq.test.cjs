"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const faq = require("../assets/js/faq.js");

test("faq has the five agreed sections", () => {
  assert.deepEqual(faq.sections.map(s => s.title),
    ["البداية", "الشراء والحجز", "البيع", "الخصوصية والأمان", "الإرجاع والشكاوى"]);
});

test("faq html carries key honest answers", () => {
  const h = faq.html();
  for (const s of ["3 أشهر", "أكمل عبر واتساب", "العمولة على المبيعات 0% حاليًا",
    "خدمات نسائية", "خلال 7 أيام", "لم يرد التاجر خلال 3 أيام", "لا تحرك أموالًا"]) {
    assert.ok(h.includes(s), s);
  }
  assert.ok(!h.includes("نموذج أولي"));
});
