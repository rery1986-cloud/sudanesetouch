"use strict";
// اختبارات التحقق بخطوتين (TOTP MFA) للإدارة والمشرفات — منطق نقي + ربط ثابت،
// بلا قاعدة إنتاج وبلا أي سرّ حقيقي.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const MFA = require(path.join(root, "assets/js/admin-mfa.js"));
const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
const mfaSrc = fs.readFileSync(path.join(root, "assets/js/admin-mfa.js"), "utf8");
const superAdmin = fs.readFileSync(path.join(root, "assets/js/super-admin.js"), "utf8");

const verified = { id: "f1", factor_type: "totp", status: "verified" };
const unverified = { id: "f2", factor_type: "totp", status: "unverified" };

test("no factor -> grace enrollment prompt (no lockout)", () => {
  assert.equal(MFA.decideMfaGate({ currentLevel: "aal1", factors: [] }), "prompt");
  assert.equal(MFA.decideMfaGate({ currentLevel: "aal1", factors: { all: [], totp: [] } }), "prompt");
  assert.equal(MFA.decideMfaGate({ currentLevel: null, factors: null }), "prompt");
});

test("unverified factor only -> prompt, not challenge", () => {
  assert.equal(MFA.decideMfaGate({ currentLevel: "aal1", factors: [unverified] }), "prompt");
  assert.deepEqual(MFA.unverifiedTotpFactors([verified, unverified]).map(f => f.id), ["f2"]);
});

test("verified factor + aal1 -> challenge required", () => {
  assert.equal(MFA.decideMfaGate({ currentLevel: "aal1", factors: [verified] }), "challenge");
  assert.equal(MFA.decideMfaGate({ currentLevel: "aal1", factors: { all: [verified], totp: [verified] } }), "challenge");
  assert.equal(MFA.decideMfaGate({ currentLevel: undefined, factors: [verified] }), "challenge");
});

test("verified factor + aal2 -> allow", () => {
  assert.equal(MFA.decideMfaGate({ currentLevel: "aal2", factors: [verified] }), "allow");
});

test("non-totp factors do not trigger challenge", () => {
  const phone = { id: "p1", factor_type: "phone", status: "verified" };
  assert.equal(MFA.decideMfaGate({ currentLevel: "aal1", factors: [phone] }), "prompt");
  assert.deepEqual(MFA.verifiedTotpFactors([phone, verified]).map(f => f.id), ["f1"]);
});

test("code format: exactly 6 digits, Arabic-Indic digits normalized", () => {
  assert.ok(MFA.isValidTotpCode("123456"));
  assert.ok(MFA.isValidTotpCode(" 123 456 "));
  assert.ok(MFA.isValidTotpCode("١٢٣٤٥٦"));
  assert.equal(MFA.normalizeCode("١٢٣٤٥٦"), "123456");
  for (const bad of ["", "12345", "1234567", "abcdef", "12345a", null, undefined]) {
    assert.equal(MFA.isValidTotpCode(bad), false, JSON.stringify(bad));
  }
});

test("gate wiring: admin + moderator only, module loaded before main script", () => {
  const moduleAt = index.indexOf('<script src="/assets/js/admin-mfa.js"></script>');
  assert.ok(moduleAt > -1, "admin-mfa.js مُحمّلة");
  assert.ok(moduleAt < index.indexOf("async function activateVerifiedAdmin"), "قبل السكربت الرئيسي لتعمل عند استعادة الجلسة");
  assert.ok(index.includes('ensureStaffMfa(authUser, "admin")'), "بوابة في تفعيل الإدارة");
  assert.ok(index.includes('profile.role === "moderator" && profile.is_active !== false'), "بوابة المشرفات النشطات فقط");
  assert.ok(index.includes('ensureStaffMfa(authUser, "moderator")'));
  assert.ok(index.includes('code: "mfa_cancelled"'), "رسالة إلغاء صادقة");
  assert.ok(index.includes("resetPrompt"), "الدعوة تعود بعد تسجيل الخروج");
});

test("module uses Supabase MFA API and never logs secrets/codes", () => {
  for (const api of ["getAuthenticatorAssuranceLevel", "listFactors", "enroll", "challenge", "verify", "unenroll"]) {
    assert.ok(mfaSrc.includes("auth.mfa." + api), api);
  }
  assert.ok(mfaSrc.includes('factorType: "totp"'));
  assert.ok(!mfaSrc.includes("console.log"), "لا console.log إطلاقاً (لا أسرار في السجلات)");
  assert.ok(!/localStorage|sessionStorage/.test(mfaSrc), "السر لا يُحفظ في المتصفح");
  assert.ok(mfaSrc.includes("فعّلي التحقق بخطوتين"), "دعوة التسجيل بالعربية");
  assert.ok(mfaSrc.includes("لا يوجد رمز بديل ولا باب خلفي"), "مسار استرداد صادق بلا باب خلفي");
});

test("security section note is honest about MFA availability/enforcement", () => {
  assert.ok(superAdmin.includes("التحقق بخطوتين (MFA) متاح ويُفرض على كل حساب بعد تسجيله فيه"));
  assert.ok(superAdmin.includes("غير مفعّل بعد على حساب الإدارة الرئيسي بانتظار إعادة تسجيل موجهة"));
  assert.ok(superAdmin.includes("data-sa-mfa"), "زر إدارة MFA في قسم الأمن");
  assert.ok(!superAdmin.includes("MFA وحماية كشف أرقام التجار ليست حية بعد"));
});

test("build copies assets recursively (new module ships without build change)", () => {
  const build = fs.readFileSync(path.join(root, "build-public.sh"), "utf8");
  assert.ok(build.includes("cp -r assets _site/assets"));
});

test("backup factor: challenge can choose the backup device", () => {
  const primary = { id: "f1", factor_type: "totp", status: "verified", friendly_name: "Sudanese Touch Admin" };
  const backup = { id: "f9", factor_type: "totp", status: "verified", friendly_name: "Sudanese Touch Admin (backup)" };
  assert.equal(MFA.selectChallengeFactor([primary, backup], "f9").id, "f9");
  assert.equal(MFA.selectChallengeFactor([primary, backup], "missing").id, "f1");
  assert.equal(MFA.selectChallengeFactor([unverified], "f2"), null);
  assert.equal(MFA.factorLabel(backup, 1), "النسخة الاحتياطية");
  assert.equal(MFA.factorLabel(primary, 0), "الجهاز الأساسي");
  assert.ok(mfaSrc.includes("أضيفي نسخة احتياطية"), "عرض إضافة نسخة احتياطية");
  assert.ok(mfaSrc.includes("من أي جهاز ستأخذين الرمز؟"), "اختيار الجهاز عند التحدي");
  assert.ok(mfaSrc.includes("تأكدي أنك تستطيعين فتح لوحة Supabase"), "تحذير الاستعادة قبل التفعيل");
});
