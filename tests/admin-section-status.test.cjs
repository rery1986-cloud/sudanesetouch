"use strict";
// صدق حالة أقسام مركز الإدارة (المرحلة 2، 2027-01-02) بعد فحص
// REPORT-2027-01-02: المطبق حياً «يعمل فعلياً»، والتسويق والتقارير
// والأمن «يعمل جزئياً» بسبب صادق، ورابط قسم غير معروف برسالة واضحة.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const SA = require(path.join(root, "assets/js/super-admin.js"));
const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
const pagesSrc = fs.readFileSync(path.join(root, "assets/js/admin-pages.js"), "utf8");

test("only marketing, reports and security are partial; the rest work", () => {
  const partial = SA.SECTIONS.filter(s => s.status === "partial").map(s => s.id);
  assert.deepEqual(partial, ["marketing", "reports", "security"]);
  for (const s of SA.SECTIONS) {
    if (!partial.includes(s.id)) assert.equal(s.status, "working", s.id);
    assert.ok(!s.note.includes("بانتظار تطبيق تحديث قاعدة الإنتاج"), s.id + " لا نص قديم");
    assert.ok(!s.note.includes("جاهز ومختبَر على بيئة الاختبار"), s.id + " لا نص قديم");
  }
  assert.equal(SA.STATUS_LABEL.working, "يعمل فعلياً");
  assert.equal(SA.STATUS_LABEL.partial, "يعمل جزئياً");
});

test("partial notes state the honest remaining gap", () => {
  assert.ok(SA.sectionById("marketing").note.includes("غير مربوط بإتمام الشراء بعد"));
  assert.ok(SA.sectionById("marketing").note.includes("معطّل «قريباً»"));
  assert.ok(SA.sectionById("reports").note.includes("لا جدولة تلقائية مفعّلة على الإنتاج بعد"));
  assert.ok(SA.sectionById("reports").note.includes("قمع التحويل غير موجود"));
  assert.ok(SA.sectionById("security").note.includes("دعوة مشرفة بالبريد تعمل حية"));
  assert.ok(SA.sectionById("security").note.includes("صلاحية 72 ساعة"));
  assert.ok(SA.sectionById("security").note.includes("غير مفعّل بعد على حساب الإدارة الرئيسي"));
  assert.ok(!SA.sectionById("conversations").note.includes("تحتاج دالتين"));
});

function loadPages(pathname) {
  const inserted = [];
  const document = {
    readyState: "complete",
    title: "",
    body: { firstChild: null, insertBefore(el) { inserted.push(el); } },
    getElementById: () => null,
    createElement: () => ({ id: "", innerHTML: "" }),
    querySelector: () => null,
    addEventListener: () => {}
  };
  const window = { location: { pathname } };
  vm.runInNewContext(pagesSrc, { window, document, MutationObserver: class { observe() {} disconnect() {} }, setTimeout: () => 0 });
  return { window, inserted, document };
}

test("unknown admin section shows a clear message with section links", () => {
  const { window, inserted, document } = loadPages("/admin/no-such-section");
  assert.equal(window.__ST_ADMIN_PAGE, "");
  assert.equal(window.__ST_ADMIN_PAGE_UNKNOWN, "no-such-section");
  assert.equal(window.LamsaAdminPages.unknown, "no-such-section");
  assert.equal(inserted.length, 1);
  assert.ok(inserted[0].innerHTML.includes("هذا القسم غير موجود في مركز الإدارة"));
  assert.ok(inserted[0].innerHTML.includes("/admin/no-such-section"));
  assert.ok(inserted[0].innerHTML.includes('href="/admin/dashboard"'));
  assert.equal(document.title, "قسم غير موجود · مركز الإدارة");
});

test("known sections and legacy aliases still resolve, no unknown banner", () => {
  for (const [pathName, id] of [["/admin/security", "security"], ["/admin/ads", "marketing"],
                                ["/admin/disputes", "support"], ["/admin/bookings", "services"],
                                ["/admin", ""], ["/", ""]]) {
    const { window, inserted } = loadPages(pathName);
    assert.equal(window.__ST_ADMIN_PAGE, id, pathName);
    assert.equal(window.__ST_ADMIN_PAGE_UNKNOWN, "", pathName);
    assert.equal(inserted.length, 0, pathName);
  }
});

test("changed scripts are cache-busted in index.html", () => {
  assert.ok(index.includes('<script src="/assets/js/super-admin.js?v=20270102-status"></script>'));
  assert.ok(index.includes('<script src="/assets/js/admin-pages.js?v=20270102-status"></script>'));
});
