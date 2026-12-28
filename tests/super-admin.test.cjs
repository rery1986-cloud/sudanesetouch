"use strict";
// اختبارات هيكل مركز الإدارة P2 — وحدوية/ثابتة، بلا قاعدة إنتاج وبلا بيانات حقيقية.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const SA = require(path.join(root, "assets/js/super-admin.js"));
const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
const shellSrc = fs.readFileSync(path.join(root, "assets/js/super-admin.js"), "utf8");

test("twelve sections in owner order with honest status", () => {
  assert.deepEqual(SA.SECTIONS.map(s => s.id), [
    "dashboard", "users", "stores", "products", "sales", "returns",
    "services", "support", "marketing", "revenue", "reports", "security"
  ]);
  for (const s of SA.SECTIONS) {
    assert.ok(s.ar && s.en && s.source && s.note, s.id + " له اسم ومصدر وملاحظة صادقة");
    assert.ok(["working", "partial", "unavailable"].includes(s.status), s.id);
  }
  const returns = SA.sectionById("returns");
  assert.equal(returns.status, "unavailable");
  assert.deepEqual(returns.tabs, []);
  assert.ok(returns.note.includes("ليست دليلاً على تنفيذ رد مالي"));
  assert.ok(SA.sectionById("sales").note.includes("ليس عملية بيع مؤكدة"));
  assert.ok(SA.sectionById("security").note.includes("ليست حية بعد"));
});

test("every section tab exists in the existing admin tabs (no invented wiring)", () => {
  const line = index.split("\n").find(l => l.includes("const AOV_TABS ="));
  assert.ok(line, "AOV_TABS موجودة");
  const tabIds = [...line.matchAll(/\["([a-z-]+)",/g)].map(x => x[1]);
  for (const s of SA.SECTIONS) {
    for (const t of s.tabs) assert.ok(tabIds.includes(t), s.id + " -> " + t + " تبويب موجود فعلياً");
  }
});

test("admin sees all sections; moderator fail-closed by permission and visible tabs", () => {
  const allTabs = SA.SECTIONS.flatMap(s => s.tabs);
  assert.equal(SA.visibleSections({ role: "admin" }, allTabs).length, 12);
  assert.deepEqual(SA.visibleSections(null, allTabs), []);
  assert.deepEqual(SA.visibleSections({ role: "client" }, allTabs), []);
  assert.deepEqual(SA.visibleSections({ role: "merchant", permissions: ["manage_ads"] }, allTabs), []);

  const modTabs = ["staff", "merchants", "providers", "ads", "bazaars"];
  const mod = SA.visibleSections({ role: "moderator", permissions: ["manage_merchants", "manage_providers", "manage_ads"] }, modTabs).map(s => s.id);
  assert.deepEqual(mod, ["users", "stores", "services", "marketing", "security"]);
  assert.ok(!mod.includes("sales") && !mod.includes("dashboard") && !mod.includes("revenue"), "أقسام الإدارة الرئيسية مخفية عن المشرفة");

  const noPerm = SA.visibleSections({ role: "moderator", permissions: [] }, ["staff"]).map(s => s.id);
  assert.deepEqual(noPerm, ["security"], "بلا صلاحيات: قسم المشرفات فقط");

  // صلاحية بلا تبويب مرئي فعلياً لا تفتح قسماً (fail-closed)
  const permNoTab = SA.visibleSections({ role: "moderator", permissions: ["manage_reports"] }, ["staff"]).map(s => s.id);
  assert.deepEqual(permNoTab, ["security"]);
});

test("sectionTabs filters to visible tabs only", () => {
  assert.deepEqual(SA.sectionTabs(SA.sectionById("users"), ["clients", "incomplete"]), ["clients", "incomplete"]);
  assert.deepEqual(SA.sectionTabs(SA.sectionById("returns"), ["sales"]), []);
  assert.deepEqual(SA.sectionTabs(null, []), []);
});

test("unified search matches Arabic, English and id", () => {
  assert.deepEqual(SA.searchSections("منتجات").map(s => s.id), ["products"]);
  assert.deepEqual(SA.searchSections("sales").map(s => s.id), ["sales"]);
  assert.deepEqual(SA.searchSections("مرتجعات").map(s => s.id), ["returns"]);
  assert.equal(SA.searchSections("").length, 12);
  assert.deepEqual(SA.searchSections("لا يوجد قسم كهذا"), []);
});

test("women privacy guard is fail-closed for public publishing", () => {
  assert.equal(SA.canPublishPublicly({ audience: "women", visibility: "public" }), false);
  assert.equal(SA.canPublishPublicly({ audience: "unknown", visibility: "public" }), false);
  assert.equal(SA.canPublishPublicly({ visibility: "public" }), false);
  assert.equal(SA.canPublishPublicly({ audience: "men", visibility: "private" }), false);
  assert.equal(SA.canPublishPublicly({ audience: "all" }), false, "رؤية غير صريحة = لا نشر");
  assert.equal(SA.canPublishPublicly({ audience: "men", visibility: "public" }), true);
  assert.equal(SA.canPublishPublicly({ audience: "general", visibility: "public" }), true);
  assert.equal(SA.canPublishPublicly(null), false);
});

test("shell escapes user text and carries no secrets or merchant-number access", () => {
  assert.equal(SA.esc('<img src=x onerror="1">'), "&lt;img src=x onerror=&quot;1&quot;&gt;");
  assert.ok(!shellSrc.includes("get_merchant_contact"), "الهيكل لا يكشف أرقام تجار");
  assert.ok(!/sb_secret_|service_role|SUPABASE_SERVICE/.test(shellSrc), "لا أسرار في الوحدة");
  assert.ok(!shellSrc.includes("supabaseClient"), "الوحدة تنقّل فقط، البيانات من الوظائف الموجودة");
});

test("index wires shell with honest returns panel and legacy fallback", () => {
  assert.ok(index.includes('<script src="assets/js/super-admin.js"></script>'));
  assert.ok(index.includes("window.LamsaSuperAdmin"));
  assert.ok(index.includes("SA.visibleSections(currentUser(), visibleTabIds)"), "الظهور حسب الدور والتبويبات المرئية");
  assert.ok(index.includes("هذا القسم غير متاح بعد"), "مرتجعات بحالة صادقة");
  assert.ok(index.includes("ليست دليلاً على تنفيذ رد مالي فعلي"));
  // الاحتياطي يبقي التبويبات القديمة إن لم تُحمّل الوحدة — لا كسر للوحة
  assert.ok(index.includes('typeof SA.renderShell !== "function"'));
  // مسار واتساب العميل-التاجر لم يُمس في هذا التغيير
  assert.ok(index.includes('rpc("get_merchant_contact"'), "تواصل التاجر الحالي باقٍ كما هو");
});

test("release readiness: section-name search does not empty the section table", () => {
  const sales = SA.sectionById("sales");
  assert.equal(SA.tableQueryFor(sales, "sales"), "");
  assert.equal(SA.tableQueryFor(sales, "المبيعات والطلبات"), "");
  assert.equal(SA.tableQueryFor(sales, "  "), "");
  assert.equal(SA.tableQueryFor(sales, "متجر النور"), "متجر النور");
  assert.equal(SA.tableQueryFor(null, "x"), "");
});

test("release readiness: empty shell explains itself, header only for visible sections", () => {
  assert.ok(shellSrc.includes("لا أقسام متاحة لهذا الحساب بصلاحياته الحالية"));
  assert.ok(shellSrc.includes("sections.forEach(function (x) { if (x.id === activeId) s = x; })"));
});

test("approve_registrations opens only approval sections/tabs, not sales/revenue/security extras", () => {
  const approveTabs = ["staff", "merchants", "providers"];
  const secs = SA.visibleSections({ role: "moderator", permissions: ["approve_registrations"] }, approveTabs).map(s => s.id);
  assert.deepEqual(secs, ["users", "stores", "services", "security"]);
  assert.ok(!secs.includes("sales") && !secs.includes("revenue") && !secs.includes("dashboard") && !secs.includes("support") && !secs.includes("marketing"));
  // تبويبات القسم مقيدة بما هو مرئي فعلاً: لا عملاء/حجوزات/متاجر-إدارة لمشرفة الاعتماد فقط
  assert.deepEqual(SA.sectionTabs(SA.sectionById("users"), approveTabs), ["providers", "merchants"]);
  assert.deepEqual(SA.sectionTabs(SA.sectionById("services"), approveTabs), ["providers"]);
  assert.deepEqual(SA.sectionTabs(SA.sectionById("stores"), approveTabs), ["merchants"]);
  // بلا تبويبات اعتماد مرئية لا تُفتح الأقسام (fail-closed)
  assert.deepEqual(SA.visibleSections({ role: "moderator", permissions: ["approve_registrations"] }, ["staff"]).map(s => s.id), ["security"]);
  // واجهة التبويبات في index تقبل approve_registrations لتبويبي الاعتماد فقط
  assert.ok(index.includes('merchants: ["manage_merchants", "approve_registrations"]'));
  assert.ok(index.includes('providers: ["manage_providers", "approve_registrations"]'));
  assert.ok(index.includes('complaints: ["manage_reports"]'), "الشكاوى لا تُفتح بصلاحية الاعتماد");
});

test("complaints rewired to support_tickets, no missing RPCs", () => {
  assert.ok(!index.includes('rpc("admin_list_complaints")'), "لا دالة شكاوى غير موجودة");
  assert.ok(!index.includes('rpc("submit_complaint")'));
  assert.ok(!index.includes('rpc("admin_set_complaint_status")'));
  assert.ok(index.includes('from("support_tickets").select("id, ticket_no, user_id, category, subject, details, status, admin_reply, replied_at, created_at")'));
  assert.ok(index.includes('from("support_tickets").insert({ category: cCategory, subject: cSubject, details })'));
  assert.ok(index.includes('from("support_tickets").update({ status: b.dataset.complaintStatus'));
});

test("frontend selects only granted columns (no country_code/visibility/contact_phone in core selects)", () => {
  assert.ok(!index.includes("cover_url, country_code, country_name"), "drawHomeBrands بلا أعمدة غير ممنوحة");
  assert.ok(!index.includes("service_categories, contact_phone, working_hours, city"), "syncCoreData بلا contact_phone/working_hours");
  const priv = fs.readFileSync(path.join(root, "assets/js/private-section.js"), "utf8");
  assert.ok(!priv.includes('.eq("visibility"'), "الدليل الخاص لا يفلتر بعمود غير ممنوح");
  assert.ok(!/select\("[^"]*visibility/.test(priv), "لا select لعمود visibility");
  assert.ok(priv.includes('row.audience === "women"'), "الدليل الخاص للنساء حصراً");
});
