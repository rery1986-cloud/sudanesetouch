"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");

test("phase 2: navigation and footer moved verbatim to own files, same positions", () => {
  const index = read("index.html");
  const navAt = index.indexOf("/assets/js/navigation.js?v=20270102-split2");
  const mainAt = index.indexOf('id="appMain"');
  const footAt = index.indexOf("/assets/js/footer.js?v=20270102-split2");
  const modalAt = index.indexOf('id="modalRoot"');
  assert.ok(navAt > -1 && navAt < mainAt, "navigation script before main, original header position");
  assert.ok(footAt > mainAt && footAt < modalAt, "footer script after main, original footer position");
  assert.ok(!index.includes('id="navLogo"'), "header markup no longer inline");
  assert.ok(!index.includes("data-footer-register"), "footer markup no longer inline");

  const nav = read("assets/js/navigation.js");
  for (const marker of ['id="navLogo"', 'id="headerActions"', 'data-nav="home"', 'data-nav="explore"', 'data-nav="offers"', 'data-nav="shop"', 'id="navDashboardBtn"', 'id="mobileDashboardBtn"', "استكشاف مقدمي الخدمات"]) {
    assert.ok(nav.includes(marker), marker);
  }
  const foot = read("assets/js/footer.js");
  for (const marker of ["السودان واحد يجمعنا وين ما كنا، ولمتنا واحدة", 'data-footer-register="merchant"', 'data-footer-register="provider"', 'href="/faq"', 'href="/contact"', 'href="/support"', 'href="/complaints"', 'href="/privacy"', 'href="/terms"', "data-current-year", "https://wa.me/966550028319"]) {
    assert.ok(foot.includes(marker), marker);
  }
  // Synchronous insertion at the script's own position: no async/defer.
  assert.ok(!/navigation\.js[^>]*\b(async|defer)\b/.test(index));
  assert.ok(!/footer\.js[^>]*\b(async|defer)\b/.test(index));
});

test("phase 2: red lines untouched", () => {
  const index = read("index.html");
  for (const marker of ['key: "all"', 'key: "women"', 'key: "men"', 'key: "general"', "providerIsWomenOnly"]) {
    assert.ok(read("assets/js/services.js").includes(marker), marker); // moved in phase 7
  }
  assert.ok(read("assets/js/auth-entry.js").includes('SECTION_MODE = "mandatory"'));
  assert.ok(index.includes("/assets/js/bottom-nav.js"), "bottom navigation still linked");
});
