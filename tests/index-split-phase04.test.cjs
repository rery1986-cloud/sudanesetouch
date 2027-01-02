"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");

test("phase 4: offers moved verbatim to offers.js, explore stays inline", () => {
  const index = read("index.html");
  const offersAt = index.indexOf("/assets/js/offers.js?v=20270102-split4");
  const mainAt = index.indexOf("// 1. EMBEDDED ASSETS");
  assert.ok(offersAt > -1 && offersAt < mainAt, "offers.js before main inline script");
  assert.ok(!index.includes("function renderOffersPage()"), "renderOffersPage no longer inline");
  assert.ok(read("assets/js/services.js").includes("function renderExplore()"), "services explore/search in services.js since phase 7");
  assert.ok(!/offers\.js[^>]*\b(async|defer)\b/.test(index), "synchronous load");
  const offers = read("assets/js/offers.js");
  for (const marker of ["function activeOfferServices()", "function renderOffersPage()", "function renderOfferBox(svcs)", "function bindOfferForm()", "!serviceIsWomenOnly(sv)", "!providerIsWomenOnly(p)", "offersEmpty"]) {
    assert.ok(offers.includes(marker), marker);
  }
});

test("phase 4: red lines untouched", () => {
  const index = read("index.html");
  for (const marker of ['key: "all"', 'key: "women"', 'key: "men"', 'key: "general"', "providerIsWomenOnly"]) {
    assert.ok(read("assets/js/services.js").includes(marker), marker); // moved in phase 7
  }
  assert.ok(read("assets/js/auth-entry.js").includes('SECTION_MODE = "mandatory"'));
});
