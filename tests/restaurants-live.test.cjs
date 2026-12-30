"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const rest = require("../assets/js/restaurants.js");
const live = require("../assets/js/live.js");
const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");

test("restaurants phase 1 has no fake data and shows pilot empty state", () => {
  assert.deepEqual(rest.restaurants, []);
  const h = rest.listHtml([]);
  for (const s of ["أول المطاعم قريبًا", "خمسة مطاعم", "قبل رمضان", "سجّل مطعمك", "كل المدن"]) {
    assert.ok(h.includes(s), s);
  }
  assert.ok(rest.registerLink().startsWith("https://wa.me/966550028319?text="));
});

test("restaurant detail structure: menu, reservation, delivery, map, QR", () => {
  const r = {
    slug: "test-place", name: "مطعم اختبار", city: "الرياض", district: "حي الاختبار",
    whatsapp: "966500000000", map_url: "https://maps.example.com/x",
    menu: [{ category: "أطباق رئيسية", items: [{ name: "صنف اختبار", price: 10, currency: "ر.س" }] }],
    story: "حكاية اختبار", reviews: [{ quote: "رأي اختبار", source: "مصدر اختبار" }],
    faqs: [["سؤال اختبار؟", "إجابة اختبار"]], instagram_url: "https://instagram.example.com/x"
  };
  const h = rest.detailHtml(r);
  for (const s of ["حجز طاولة واتساب", "طلب دليفري واتساب", 
    "المنيو", "صنف اختبار", "10 ر.س", "باركود",
    "https://www.sudanesetouch.com/restaurants/test-place", "المنيو كاملًا", "باركود الطاولة", "اكتشف سودانيز تاتش", "السوق والمنتجات",
    "تصفح المنيو", "رتّب وقت الاستلام", "أضف ملاحظاتك", "طلب سفري واتساب",
    "حكاية اختبار", "آراء منشورة", "أسئلة سريعة", "إنستجرام", "الاتجاهات"]) {
    assert.ok(h.includes(s), s);
  }
  assert.ok(rest.detailHtml(null).includes("غير موجود بعد"));
  assert.equal(rest.filterRestaurants([r], "اختبار", "الرياض").length, 1);
  assert.equal(rest.filterRestaurants([r], "", "جدة").length, 0);
});

test("live phase 1 has no fake lives or viewers", () => {
  assert.deepEqual(live.lives, []);
  const h = live.listHtml([]);
  for (const s of ["أول اللايفات قريبًا", "جدول لايفك كتاجر", "الطلب يكمل واتساب"]) {
    assert.ok(h.includes(s), s);
  }
  assert.ok(!/مشاهد/.test(h));
});

test("women lives never appear in public live list or strip", () => {
  const now = new Date("2026-12-31T20:00:00Z");
  const rows = [
    { id: 1, merchant_name: "تاجر", title: "لايف عام", status: "live", audience: "public", starts_at: "2026-12-31T19:00:00Z" },
    { id: 2, merchant_name: "تاجرة", title: "لايف نسائي سري", status: "live", audience: "women", starts_at: "2026-12-31T19:00:00Z" },
    { id: 3, merchant_name: "تاجر", title: "لايف قادم", status: "scheduled", audience: "public", starts_at: "2027-01-01T19:00:00Z",
      products: [{ name: "منتج مثبت", price: 50, currency: "ر.س" }] }
  ];
  const h = live.listHtml(rows, now);
  assert.ok(h.includes("لايف عام") && h.includes("لايف قادم") && h.includes("منتج مثبت"));
  assert.ok(!h.includes("لايف نسائي سري"));
  assert.ok(!live.stripHtml(now).includes("نسائي"));
});

test("pages, routes, build and sitemap are wired", () => {
  for (const f of ["restaurants.html", "restaurant.html", "live.html"]) assert.ok(fs.existsSync(path.join(root, f)), f);
  assert.ok(read("restaurants.html").includes('rel="canonical" href="https://www.sudanesetouch.com/restaurants"'));
  assert.ok(read("live.html").includes('rel="canonical" href="https://www.sudanesetouch.com/live"'));
  assert.ok(read("vercel.json").includes("/restaurants/:slug"));
  const build = read("build-public.sh");
  for (const f of ["restaurants.html", "restaurant.html", "live.html"]) assert.ok(build.includes(f), f);
  const sm = read("sitemap.xml");
  assert.ok(sm.includes("/restaurants</loc>") && sm.includes("/live</loc>"));
  const idx = read("index.html");
  for (const s of ['href="/restaurants"', 'href="/live"', "homeRestaurantsLive",
    "/assets/js/restaurants.js", "/assets/js/live.js", "/assets/css/sections.css"]) {
    assert.ok(idx.includes(s), s);
  }
});
