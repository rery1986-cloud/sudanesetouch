"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync(require.resolve("../assets/js/new-year-season-2027.config.js"), "utf8");
const window = {};
vm.runInNewContext(source, { window });
const config = window.SUDANESE_TOUCH_SEASON_CONFIG;

test("New Year season starts at local midnight on December 25, 2026", () => {
  assert.equal(config.timezone, "local");
  assert.deepEqual(
    [config.start.year, config.start.month, config.start.day, config.start.hour, config.start.minute, config.start.second],
    [2026, 12, 25, 0, 0, 0]
  );
  const localStart = new Date(config.start.year, config.start.month - 1, config.start.day, config.start.hour, config.start.minute, config.start.second);
  assert.equal(localStart.getFullYear(), 2026);
  assert.equal(localStart.getMonth(), 11);
  assert.equal(localStart.getDate(), 25);
  assert.equal(localStart.getHours(), 0);
});

test("countdown target remains local midnight on January 1, 2027", () => {
  assert.deepEqual(
    [config.countdownTarget.year, config.countdownTarget.month, config.countdownTarget.day, config.countdownTarget.hour, config.countdownTarget.minute, config.countdownTarget.second],
    [2027, 1, 1, 0, 0, 0]
  );
});

test("season end remains local midnight on January 3, 2027", () => {
  assert.deepEqual(
    [config.end.year, config.end.month, config.end.day, config.end.hour, config.end.minute, config.end.second],
    [2027, 1, 3, 0, 0, 0]
  );
});
