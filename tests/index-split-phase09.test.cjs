"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");

test("phase 9: dashboards moved verbatim to dashboard.js", () => {
  const index = read("index.html");
  const at = index.indexOf("/assets/js/dashboard.js?v=20270102-split9");
  assert.ok(at > -1 && at < index.indexOf("// 1. EMBEDDED ASSETS"), "dashboard.js before main");
  assert.ok(!/dashboard\.js[^>]*\b(async|defer)\b/.test(index), "synchronous load");
  for (const fn of ["renderDashboard", "renderProviderDashboard", "renderMerchantDashboard", "renderClientDashboard"]) {
    assert.ok(!index.includes(`function ${fn}(`), `${fn} no longer inline`);
  }
  const dash = read("assets/js/dashboard.js");
  for (const marker of ["function renderDashboard()", "function renderProviderDashboard(user)",
    "function renderMerchantDashboard(user)", "function renderClientDashboard(user)"]) {
    assert.ok(dash.includes(marker), marker);
  }
  // Boot-time executable lines stay inline in original position/order.
  assert.ok(index.includes('document.addEventListener("click", ev => { if (ev.target && ev.target.closest && ev.target.closest("#writePlatformReviewBtn"))'));
  assert.ok(index.includes("if (supabaseClient) {"));
  assert.ok(read("assets/js/admin-dashboard.js").includes("function renderAdminDashboard()"), "admin dashboard in admin-dashboard.js since phase 10");
  assert.ok(read("assets/js/auth-entry.js").includes('SECTION_MODE = "mandatory"'));
});
