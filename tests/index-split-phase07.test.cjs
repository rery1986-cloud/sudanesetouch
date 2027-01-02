"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");

test("phase 7: services and booking moved verbatim", () => {
  const index = read("index.html");
  const mainAt = index.indexOf("// 1. EMBEDDED ASSETS");
  for (const f of ["services", "booking"]) {
    const at = index.indexOf(`/assets/js/${f}.js?v=20270102-split7`);
    assert.ok(at > -1 && at < mainAt, `${f}.js before main inline script`);
    assert.ok(!new RegExp(`${f}\\.js[^>]*\\b(async|defer)\\b`).test(index), "synchronous load");
  }
  for (const fn of ["renderExplore", "renderProviderDetail", "providerIsWomenOnly", "servicesVisibleInExploreTab", "showBookingModal"]) {
    assert.ok(!index.includes(`function ${fn}(`), `${fn} no longer inline`);
  }
  const services = read("assets/js/services.js");
  for (const marker of ['key: "all"', 'key: "women"', 'key: "men"', 'key: "general"',
    "function renderExplore()", "function renderProviderDetail()",
    "if (appState.serviceTab !== \"women\" && providerIsWomenOnly(p)) return false;"]) {
    assert.ok(services.includes(marker), marker);
  }
  assert.ok(read("assets/js/booking.js").includes("function showBookingModal(serviceId)"));
  assert.ok(read("assets/js/auth-entry.js").includes('SECTION_MODE = "mandatory"'));
});

test("phase 7: women's privacy behavior unchanged", () => {
  const db = {
    categories: [
      { id: 1, slug: "henna", name_ar: "حناء" },
      { id: 2, slug: "cleaning", name_ar: "نظافة" },
      { id: 3, slug: "mens-hair-beard", name_ar: "حلاقة" }
    ],
    services: [
      { id: 11, provider_id: 1, supabase_id: "s1", category_id: 1, category: "henna", audience: "women" },
      { id: 12, provider_id: 2, supabase_id: "s2", category_id: 2, category: "cleaning", audience: "general" },
      { id: 13, provider_id: 3, supabase_id: "s3", category_id: 3, category: "mens-hair-beard", audience: "men" }
    ],
    providerProfiles: []
  };
  const ctx = vm.createContext({ db, console });
  vm.runInContext(read("assets/js/services.js"), ctx);
  const woman = { id: 1, audience: "women", specialties: [] };
  const general = { id: 2, specialties: [] };
  assert.equal(ctx.providerIsWomenOnly(woman), true);
  // Women provider's services: visible only in the women tab, never all/general/men.
  for (const tab of ["all", "general", "men"]) {
    assert.equal(ctx.servicesVisibleInExploreTab(woman, db.services, tab).length, 0, tab);
  }
  assert.equal(ctx.servicesVisibleInExploreTab(woman, db.services, "women").length, 1);
  assert.equal(ctx.servicesVisibleInExploreTab(general, db.services, "all").length, 1);
  assert.equal(ctx.servicesVisibleInExploreTab(general, db.services, "women").length, 0);
});
