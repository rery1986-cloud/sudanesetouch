const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const config = fs.readFileSync(path.join(root, "assets/js/new-year-season-2027.config.js"), "utf8");
const engine = fs.readFileSync(path.join(root, "assets/js/new-year-season-2027.js"), "utf8");

// Season ends Jan 2 (ad banner takes over), celebration window configured.
assert.match(config, /end: Object\.freeze\(\{ year: 2027, month: 1, day: 2/);
assert.match(config, /celebrationMinutes: 60/);
// Three platform-audience slides first: merchants, providers, customers.
const audiences = [...config.matchAll(/audience: "(\w+)"/g)].map((m) => m[1]);
assert.deepStrictEqual(audiences.slice(0, 3), ["merchants", "providers", "customers"]);
// Fireworks + ad carousel present, reduced motion respected, restaurants/live untouched.
assert.match(engine, /st-season-fireworks-canvas/);
assert.match(engine, /createAdBanner/);
assert.match(engine, /prefers-reduced-motion/);
// Same fireworks over the first-visit welcome card, which covers the banner.
assert.match(engine, /getElementById\("welcomeSplash"\)/);
assert.match(engine, /maybeCelebrateWelcome/);
assert.match(engine, /runFireworks\(welcome\)/);
assert.match(engine, /runFireworks\(banner\)/);
assert.doesNotMatch(engine, /restaurants|live\.html/);

// Phase boundaries simulated with the same dates as the config.
const startsAt = new Date(2026, 11, 25);
const countdownAt = new Date(2027, 0, 1);
const celebrationEndsAt = new Date(countdownAt.getTime() + 60 * 60000);
const endsAt = new Date(2027, 0, 2);
function phaseAt(now) {
  const t = now.getTime();
  if (t < startsAt.getTime()) return "before";
  if (t < countdownAt.getTime()) return "countdown";
  if (t < celebrationEndsAt.getTime()) return "celebration";
  if (t < endsAt.getTime()) return "new-year-day";
  return "ads";
}
assert.strictEqual(phaseAt(new Date(2026, 11, 31, 23, 59, 59)), "countdown");
assert.strictEqual(phaseAt(new Date(2027, 0, 1, 0, 0, 0)), "celebration");
assert.strictEqual(phaseAt(new Date(2027, 0, 1, 0, 30)), "celebration");
assert.strictEqual(phaseAt(new Date(2027, 0, 1, 12, 0)), "new-year-day");
assert.strictEqual(phaseAt(new Date(2027, 0, 2, 0, 0, 0)), "ads");
assert.strictEqual(phaseAt(new Date(2027, 0, 5)), "ads");

// Approved v5 slides: real store collage, provider trio, homepage sections,
// offers trio, community platform image; media panel is 62% on wide screens.
const css = fs.readFileSync(path.join(root, "assets/css/new-year-season-2027.css"), "utf8");
assert.match(config, /layout: "quad", audience: "merchants"/);
assert.match(config, /layout: "trio", audience: "providers"/);
assert.match(config, /layout: "sections", audience: "customers"/);
assert.match(config, /layout: "trio", audience: "offers"/);
assert.match(config, /audience: "platform", src: "\/assets\/community\.png"/);
assert.match(engine, /st-ad-collage/);
assert.match(engine, /المتجر والمنتجات/);
assert.match(css, /grid-template-columns: 62% 38%/);

console.log("new-year-celebration: ok");
