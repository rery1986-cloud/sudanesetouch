"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");

test("phase 8: store moved verbatim to store.js", () => {
  const index = read("index.html");
  const at = index.indexOf("/assets/js/store.js?v=20270102-split8");
  assert.ok(at > -1 && at < index.indexOf("// 1. EMBEDDED ASSETS"), "store.js before main");
  assert.ok(!/store\.js[^>]*\b(async|defer)\b/.test(index), "synchronous load");
  for (const fn of ["renderShop", "drawShop", "loadMyProducts", "setShopCountry"]) {
    assert.ok(!index.includes(`function ${fn}(`), `${fn} no longer inline`);
  }
  const store = read("assets/js/store.js");
  for (const marker of ["function renderShop()", "function drawShop()", '"مفروشات"', "SHOP_SECTION_ORDER"]) {
    assert.ok(store.includes(marker), marker);
  }
  // Boot-time executable lines stay inline in original position/order.
  assert.ok(index.includes('window.addEventListener("st:country-filter"'));
  assert.ok(index.includes("const rtDrawShop0 = drawShop;"));
  assert.ok(read("assets/js/auth-entry.js").includes('SECTION_MODE = "mandatory"'));
  assert.ok(read("assets/js/services.js").includes('key: "women"'));
});
