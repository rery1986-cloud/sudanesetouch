"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");

test("phase 1: head styles live in app.css, linked in the original order", () => {
  const index = read("index.html");
  const head = index.slice(0, index.indexOf("</head>"));
  assert.ok(!head.includes("<style>"), "no inline <style> left in head");
  const app = head.indexOf("/assets/css/app.css?v=20261231-split1");
  const market = head.indexOf("/assets/css/home-market.css");
  const season = head.indexOf("/assets/css/new-year-season-2027.css");
  assert.ok(app > -1 && market > app && season > market, "cascade order preserved");
  const css = read("assets/css/app.css");
  for (const marker of [":root {", "--warm-brown: #4A332A;", ".glass-card", ".sudan-pattern", ".shop-page-shell"]) {
    assert.ok(css.includes(marker), marker);
  }
});

test("phase 0 baseline: script load order and red lines untouched", () => {
  const index = read("index.html");
  const order = [
    "/assets/js/supabase-env.js",
    "/assets/js/supabase-config.js",
    "/assets/js/auth-entry.js",
    "/assets/js/commerce.js",
    "/assets/js/super-admin.js",
    "/assets/js/admin-returns.js",
    "/assets/js/new-year-season-2027.js",
  ];
  let last = -1;
  for (const src of order) {
    const at = index.indexOf(src);
    assert.ok(at > last, src);
    last = at;
  }
  // Women's privacy tabs and signup gate markers stay exactly as built.
  for (const marker of ['key: "all"', 'key: "women"', 'key: "men"', 'key: "general"', "providerIsWomenOnly"]) {
    assert.ok(read("assets/js/services.js").includes(marker), marker); // moved in phase 7
  }
  assert.ok(read("assets/js/auth-entry.js").includes('SECTION_MODE = "mandatory"'));
});
