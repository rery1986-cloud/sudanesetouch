"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const ui = fs.readFileSync(path.join(root, "assets/js/registration-required-contact.js"), "utf8");
const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
const helper = fs.readFileSync(path.join(root, "assets/js/provider-contact-phone.js"), "utf8");

test("active city input copies visual classes before hiding legacy select", () => {
  assert.match(ui, /const cityVisualClass = Array\.from\(citySelect\.classList\)\.filter\(name => name !== "hidden"\)/);
  assert.match(ui, /cityInput\.className = cityVisualClass/);
  assert.match(ui, /cityInput\.classList\.remove\("hidden"\)/);
  assert.match(ui, /cityInput\.name = "city"/);
  assert.match(ui, /citySelect\.removeAttribute\("name"\)/);
});

test("provider editor uses business contact only and does not fall back to private registration phone", () => {
  assert.match(index, /SudanesetouchProviderContact\.businessPhone\(p\)/);
  assert.doesNotMatch(index, /p\.contact_phone\s*\|\|\s*user\.phone_private/);
  assert.match(helper, /profile && profile\.contact_phone/);
  assert.doesNotMatch(helper, /phone_private/);
});
