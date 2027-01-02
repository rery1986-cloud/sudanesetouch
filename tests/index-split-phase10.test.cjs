"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");

test("phase 10: admin remnants moved verbatim to admin-dashboard.js", () => {
  const index = read("index.html");
  const at = index.indexOf("/assets/js/admin-dashboard.js?v=20270102-split10");
  assert.ok(at > -1 && at < index.indexOf("// 1. EMBEDDED ASSETS"), "admin-dashboard.js before main");
  assert.ok(!/admin-dashboard\.js[^>]*\b(async|defer)\b/.test(index), "synchronous load");
  for (const fn of ["renderAdminDashboard", "renderAdmStores", "openAdmStore", "renderStaffChat"]) {
    assert.ok(!index.includes(`function ${fn}(`), `${fn} no longer inline`);
  }
  const admin = read("assets/js/admin-dashboard.js");
  for (const marker of ["function renderAdminDashboard()", "async function renderAdmStores(body)",
    "async function openAdmStore(mid)", "async function renderStaffChat(box)"]) {
    assert.ok(admin.includes(marker), marker);
  }
  assert.ok(read("assets/js/auth-entry.js").includes('SECTION_MODE = "mandatory"'));
  assert.ok(read("assets/js/services.js").includes('key: "women"'));
});
