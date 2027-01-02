"use strict";
// اختبارات تحصين أمان مركز الإدارة (P1) — ثابتة/وحدوية، بلا قاعدة إنتاج وبلا بيانات حقيقية.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
const commerce = fs.readFileSync(path.join(root, "assets/js/commerce.js"), "utf8");
const privateSection = fs.readFileSync(path.join(root, "assets/js/private-section.js"), "utf8");

// --- العمولة: وحدة واحدة نقاط مئوية (5 = 5٪) مطابقة لحساب الخادم /100 ---
function extractCommissionText() {
  const m = commerce.match(/function commissionText\(rate\) \{[\s\S]*?\n  \}/);
  assert.ok(m, "commissionText موجودة");
  const num = (n) => String(n);
  return eval("(" + m[0].replace("function commissionText", "function") + ")");
}
test("commission display is truthful percent points, no x100 guessing", () => {
  const commissionText = extractCommissionText();
  assert.equal(commissionText(0), "0٪");
  assert.equal(commissionText(0.05), "0.05٪"); // ليست 5٪ — هذا هو فخ ×100
  assert.equal(commissionText(0.5), "0.5٪");
  assert.equal(commissionText(1), "1٪");
  assert.equal(commissionText(5), "5٪");
  assert.equal(commissionText(12), "12٪");
  assert.equal(commissionText(null), "غير محددة");
});
test("commission form labels percent unit and bounds 0-100", () => {
  assert.ok(!commerce.includes("بنفس صيغة التخزين"), "لا تلميح كسر مضلل");
  assert.ok(commerce.includes("إدخال 5 يعني عمولة 5٪"));
  assert.ok(/name="commission_rate" type="number" min="0" max="100"/.test(commerce));
  assert.ok(commerce.includes("value > 100"));
});

// --- بوابة is_active في كل مسارات الدخول غير الإدارية ---
test("inactive account gate exists and is wired into restore/SIGNED_IN/recovery", () => {
  assert.ok(index.includes("async function rejectInactiveAccount(appUser)"));
  const calls = index.split("rejectInactiveAccount(appUser)").length - 1;
  assert.ok(calls >= 3, "مستدعاة في الاستعادة وSIGNED_IN واستعادة كلمة المرور: " + calls);
});
test("merchant claim happens only after is_active check in password login", () => {
  const fn = index.slice(index.indexOf("async function signInPublicUser"));
  const body = fn.slice(0, fn.indexOf("return { data: appUser }"));
  assert.ok(body.indexOf("!appUser.is_active") < body.indexOf("claimMerchantStoreOnce(appUser)"));
});

// --- صلاحيات المشرفات: كل صلاحية خادمية قابلة للمنح من الواجهة ---
test("moderator invite UI offers every server-checked permission", () => {
  const adminDash = fs.readFileSync(path.join(root, "assets/js/admin-dashboard.js"), "utf8"); // phase 10
  for (const perm of ["manage_ads", "manage_providers", "manage_reports", "manage_merchants", "approve_registrations"]) {
    assert.ok(adminDash.includes('name="mod_perm" value="' + perm + '"'), perm + " لها خانة منح");
  }
  assert.ok(adminDash.includes('approve_registrations: "اعتماد التسجيلات الجديدة"'), "لها اسم عربي");
  assert.ok(adminDash.includes("غير مفعّلة خادمياً بعد"), "manage_categories موسومة بصدق");
});

// --- خصوصية النساء ---
test("private section disables public visibility for women audience", () => {
  assert.ok(privateSection.includes('row.audience === "women"'));
  assert.ok(privateSection.includes("ممنوع للنسائي"));
  assert.ok(privateSection.includes('select.dataset.audience === "women"'));
});
test("visual ad strip cannot target a women provider", () => {
  const servicesJs = fs.readFileSync(path.join(root, "assets/js/services.js"), "utf8"); // phase 7
  assert.ok(servicesJs.includes("function adTargetsWomenProvider(targetType, targetValue)"));
  const guards = (index + servicesJs).split("adTargetsWomenProvider(").length - 1;
  assert.ok(guards >= 4, "حارس في الإنشاء والتعديل والتفعيل: " + guards);
});
test("admin add-provider draft requires audience and stays pending/local", () => {
  const adminDash = index + fs.readFileSync(path.join(root, "assets/js/admin-dashboard.js"), "utf8"); // phase 10
  assert.ok(adminDash.includes('id="admNewProvAudience" required'));
  assert.ok(adminDash.includes('audience: audience'));
  assert.ok(adminDash.includes('specialties: [spec]'));
  assert.ok(adminDash.includes('approval_status: "pending"'));
  assert.ok(adminDash.includes("مسودة في لوحة الإدارة فقط"));
  assert.ok(!index.includes('showToast("تمت إضافة مقدم الخدمة الجديدة بنجاح'));
});

// --- صدق الأقسام القديمة ---
test("legacy local-only actions no longer claim server success", () => {
  assert.ok(!index.includes('showToast("تم حذف حساب الأدمن")'));
  assert.ok(index.includes("حسابها وصلاحياتها على الخادم لم تُلغَ"));
  assert.ok(index.includes("لم يتوقف دخولها"));
});

// --- أسرار: لا مفاتيح سرية في ملفات الواجهة ---
test("no secret-key patterns in shipped frontend files", () => {
  for (const src of [index, commerce, privateSection]) {
    assert.ok(!/sb_secret_[A-Za-z0-9]/.test(src));
    assert.ok(!/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(src));
    assert.ok(!/sbp_[A-Za-z0-9]{20,}/.test(src));
  }
  const gitignore = fs.readFileSync(path.join(root, ".gitignore"), "utf8");
  assert.ok(gitignore.includes(".env"));
  assert.ok(gitignore.includes("*.pem"));
});

// --- P1 closure re-review fixes ---
test("private section is fail-closed on unknown audience / women specialty", () => {
  const priv = fs.readFileSync(path.join(root, "assets/js/private-section.js"), "utf8");
  assert.match(priv, /Fail-closed: unknown audience/);
  assert.match(priv, /!audienceKnown/);
  assert.match(priv, /womenSpecialty/);
  assert.match(priv, /data-women=/);
});

test("ad approval paths guard women/unknown provider targets", () => {
  const servicesJs = fs.readFileSync(path.join(root, "assets/js/services.js"), "utf8"); // phase 7
  assert.match(index + servicesJs, /adMetaTargetsWomenProvider/);
  assert.match(servicesJs, /Fail-closed: an unknown provider target/);
  const guards = (index + servicesJs).match(/adMetaTargetsWomenProvider\(/g) || [];
  assert.ok(guards.length >= 4, "definition + admAdOpen + pending list + pushAds");
});

test("is_active gate covers registration and moderator invites", () => {
  const gates = index.match(/rejectInactiveAccount\(appUser\)/g) || [];
  assert.ok(gates.length >= 6, "session/Google/recovery/registration/2 invites, got " + gates.length);
  assert.match(index, /clearLocalSession/);
});

test("legacy local-only messages are accurate (admin panel only)", () => {
  assert.doesNotMatch(index, /في هذا المتصفح فقط/);
  assert.match(index, /في لوحة الإدارة فقط/);
  assert.doesNotMatch(index, /showToast\("تم حذف مقدم الخدمة من المنصة"\)/);
});
