"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");

test("app routes rewrite to the SPA shell", () => {
  const vercel = JSON.parse(read("vercel.json"));
  const sources = vercel.rewrites.map(r => r.source);
  for (const route of ["/messages", "/shop", "/store", "/offers", "/experts", "/dashboard", "/admin", "/admin/:path*"]) {
    assert.ok(sources.includes(route), route);
  }
  // Standalone indexable pages must not be swallowed by rewrites.
  for (const page of ["/faq", "/contact", "/support", "/complaints", "/privacy", "/terms"]) {
    assert.ok(!sources.includes(page), page);
  }
});

test("no fullscreen santa welcome, season banner stays", () => {
  const index = read("index.html");
  assert.ok(!index.includes("new-year-entry-fullscreen"));
  assert.ok(index.includes("new-year-season-2027.js"));
});

test("copyright year is automatic", () => {
  for (const f of ["index.html", "faq.html", "contact.html", "support.html", "complaints.html"]) {
    const html = read(f);
    assert.ok(html.includes("data-current-year"), f);
    assert.ok(!html.includes("© 2026"), f);
  }
});

test("no demo bookings in seed, cached demo bookings purged", () => {
  const index = read("index.html");
  assert.ok(index.includes("bookings: [],"));
  assert.ok(index.includes("parsed.bookings.filter(b => b && !b.is_demo)"));
});

test("legal pages use the Sudanese Touch name", () => {
  for (const f of ["privacy.html", "terms.html", "assets/js/legal-text.js"]) {
    assert.ok(!read(f).includes("لمسة سودانية"), f);
  }
});
