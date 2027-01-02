"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");

test("phase 3: home view moved verbatim to home.js, loaded before main script", () => {
  const index = read("index.html");
  const homeAt = index.indexOf("/assets/js/home.js?v=20270102-split3");
  const mainAt = index.indexOf("// 1. EMBEDDED ASSETS");
  assert.ok(homeAt > -1 && homeAt < mainAt, "home.js before main inline script");
  assert.ok(!index.includes("function renderHome()"), "renderHome no longer inline");
  assert.ok(!index.includes("function renderProviderCard(p)"), "renderProviderCard no longer inline");
  assert.ok(!/home\.js[^>]*\b(async|defer)\b/.test(index), "synchronous load, original order");
  const home = read("assets/js/home.js");
  for (const marker of ["function renderHome()", "function providerAvatarMarkup(p, classes)", "function renderProviderCard(p)", "homeAudienceChips", "homeMarket", "homeShopSec", "!providerIsWomenOnly(p)"]) {
    assert.ok(home.includes(marker), marker);
  }
});

test("phase 3: red lines untouched", () => {
  const index = read("index.html");
  for (const marker of ['key: "all"', 'key: "women"', 'key: "men"', 'key: "general"', "providerIsWomenOnly", "function renderExplore()"]) {
    assert.ok(read("assets/js/services.js").includes(marker), marker); // moved in phase 7
  }
  assert.ok(read("assets/js/auth-entry.js").includes('SECTION_MODE = "mandatory"'));
});
