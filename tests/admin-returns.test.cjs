"use strict";
// اختبارات وحدة المرتجعات — ثابتة/وحدوية، بلا قاعدة بيانات وبلا بيانات حقيقية.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(root, "assets/js/admin-returns.js"), "utf8");
const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
const commerce = fs.readFileSync(path.join(root, "assets/js/commerce.js"), "utf8");

function loadModule() {
  const sandbox = { window: {}, console };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  return sandbox.LamsaReturns;
}

test("return eligibility: confirmed/completed within 7 days only", () => {
  const R = loadModule();
  const now = Date.now();
  const iso = (ms) => new Date(ms).toISOString();
  assert.equal(R.canRequestReturn({ id: "1", status: "confirmed", sale_at: iso(now - 86400000) }), true);
  assert.equal(R.canRequestReturn({ id: "1", status: "completed", sale_at: iso(now - 6 * 86400000) }), true);
  assert.equal(R.canRequestReturn({ id: "1", status: "confirmed", sale_at: iso(now - 8 * 86400000) }), false);
  assert.equal(R.canRequestReturn({ id: "1", status: "pending_confirmation", sale_at: iso(now) }), false);
  assert.equal(R.canRequestReturn({ id: "1", status: "cancelled", sale_at: iso(now) }), false);
  assert.equal(R.canRequestReturn(null), false);
  assert.equal(R.canRequestReturn({ status: "confirmed", sale_at: iso(now) }), false);
});

test("admin section is fail-closed for non-admin", async () => {
  const R = loadModule();
  const body = { innerHTML: "" };
  const client = { rpc: () => { throw new Error("must not be called"); } };
  const r = await R.render(body, client, () => {}, false);
  assert.equal(r.ok, false);
  assert.ok(body.innerHTML.includes("للإدارة الرئيسية فقط"));
});

test("wiring: module included, returns tab registered, customer + merchant hooks present", () => {
  assert.ok(index.includes('<script src="/assets/js/admin-returns.js"></script>'));
  assert.ok(index.includes('["returns", "↩️ المرتجعات"]'), "تبويب المرتجعات في AOV_TABS حتى لا يظهر القسم غير متاح");
  assert.ok(index.includes('aovTab === "returns"'));
  assert.ok(commerce.includes("data-return-order"), "زر طلب إرجاع للعميل");
  assert.ok(commerce.includes("mountMerchant"), "لوحة مرتجعات التاجر");
  assert.ok(!/sb_secret_|service_role|SUPABASE_SERVICE/.test(src), "لا أسرار في الوحدة");
  assert.ok(src.includes('uid + "/returns/"'), "مسار رفع الصور يبدأ بمعرّف صاحب الحساب كما تشترط سياسة التخزين");
});
