"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");

test("phase 6: auth forms moved verbatim to auth.js", () => {
  const index = read("index.html");
  const at = index.indexOf("/assets/js/auth.js?v=20270102-split6");
  const mainAt = index.indexOf("// 1. EMBEDDED ASSETS");
  assert.ok(at > -1 && at < mainAt, "auth.js before main inline script");
  for (const fn of ["showLoginModal", "showRegisterModal", "showAuthModal", "startGoogleOAuth", "rememberReturnPath", "returnToSavedPath"]) {
    assert.ok(!index.includes(`function ${fn}(`), `${fn} no longer inline`);
  }
  assert.ok(read("assets/js/booking.js").includes("function showBookingModal(serviceId)"), "booking modal in booking.js since phase 7");
  assert.ok(!/auth\.js[^>]*\b(async|defer)\b/.test(index), "synchronous load");
  const auth = read("assets/js/auth.js");
  for (const marker of ["async function startGoogleOAuth()", "function showLoginModal()", "function showRegisterModal(presetRole", "function returnToSavedPath()"]) {
    assert.ok(auth.includes(marker), marker);
  }
});

test("phase 6: signup gate and red lines untouched", () => {
  const index = read("index.html");
  assert.ok(read("assets/js/auth-entry.js").includes('SECTION_MODE = "mandatory"'));
  for (const marker of ['key: "all"', 'key: "women"', 'key: "men"', 'key: "general"', "providerIsWomenOnly"]) {
    assert.ok(read("assets/js/services.js").includes(marker), marker); // moved in phase 7
  }
});
