"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../assets/js/product-page.js"), "utf8");

test("product detail route renders the existing product and delegates rating reads", async () => {
  const calls = [];
  const elements = {};
  const main = { innerHTML: "", querySelectorAll: () => [] };
  for (const id of ["productRating", "productBackBtn", "productShareBtn", "productMerchantBtn", "productContactBtn"]) {
    elements[id] = { isConnected: true, innerHTML: "", onclick: null };
  }
  const document = { title: "", getElementById(id) { return id === "appMain" ? main : elements[id] || null; } };
  const product = { id: "p1", merchant_id: "m1", name: "عطر الورد", price: 50, currency: "SAR", status: "published", image_url: "", description: "وصف المنتج", merchantName: "متجر الورد", merchantCity: "جدة" };
  const window = { location: { pathname: "/store", search: "?product=p1" }, audienceBadgeHtml: () => "" };
  const context = {
    window, document, URLSearchParams, appState: {}, shopData: [product],
    setTimeout(fn) { fn(); },
    fetchProductRatingSummary: async (merchantId, productId) => { calls.push([merchantId, productId]); return { avg: 5, count: 2 }; },
    rtLine: value => String(value.avg) + "/5",
    esc: value => String(value),
    navigate: (...args) => calls.push(["navigate", ...args]),
    showMerchantContact: (...args) => calls.push(["contact", ...args]),
    showToast: (...args) => calls.push(["toast", ...args]),
    history: { length: 2, back() { calls.push(["back"]); } },
    navigator: { share: async () => {} }
  };
  vm.runInNewContext(source, context, { filename: "product-page.js" });
  await new Promise(resolve => setImmediate(resolve));
  assert.match(main.innerHTML, /عطر الورد/);
  assert.equal(document.title, "عطر الورد | سودانيز تاتش");
  assert.deepEqual(calls[0], ["m1", "p1"]);
  assert.match(elements.productRating.innerHTML, /5\/5/);
  elements.productContactBtn.onclick();
  assert.equal(calls.some(call => call[0] === "contact"), true);
  elements.productMerchantBtn.onclick();
  assert.equal(calls.some(call => call[0] === "navigate"), true);
});

test("product detail query preserves unrelated query parameters", () => {
  const window = { location: { pathname: "/store", search: "?invite=abc&product=old" } };
  const context = { window, document: { getElementById: () => null }, URLSearchParams, setTimeout() {}, appState: {}, shopData: [] };
  vm.runInNewContext(source, context, { filename: "product-page.js" });
  assert.equal(window.productPageQuery({ productId: "new id" }), "?invite=abc&product=new+id");
});
