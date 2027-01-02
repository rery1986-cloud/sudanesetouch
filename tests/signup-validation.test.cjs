const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const { validate, validateForm, bind } = require(path.join(root, "assets/js/signup-validation.js"));

const valid = {
  role: "client", full_name: "سارة محمد", email: "sara@example.com", emailValid: true,
  phone: "0550000000", country: "SA", city: "الرياض",
  password: "secret1", confirm_password: "secret1",
  accept_terms: true, accept_merchant_terms: false
};

// نموذج سليم: لا أخطاء
assert.deepStrictEqual(validate(valid), {});

// كل خانة إلزامية فاضية تتعلّم
const empty = validate({ role: "", full_name: " ", email: "", emailValid: false, phone: "", country: "", city: "", password: "", confirm_password: "", accept_terms: false });
for (const name of ["role", "full_name", "email", "phone", "country", "city", "password", "confirm_password", "accept_terms"]) {
  assert.ok(empty[name], `missing error for ${name}`);
}
assert.ok(!empty.accept_merchant_terms, "client must not need merchant terms");

// الدولة والهاتف تحديدًا (طلب رؤي)
assert.ok(validate({ ...valid, country: "" }).country);
assert.ok(validate({ ...valid, phone: "" }).phone);
assert.ok(validate({ ...valid, phone: "123" }).phone, "short phone invalid");
assert.ok(!validate({ ...valid, phone: "٠٥٥٠٠٠٠٠٠٠" }).phone, "arabic digits ok");

// غير صالح: بريد، كلمة مرور قصيرة، تأكيد مختلف
assert.ok(validate({ ...valid, emailValid: false }).email);
assert.ok(validate({ ...valid, password: "123", confirm_password: "123" }).password);
assert.ok(validate({ ...valid, confirm_password: "secret2" }).confirm_password);

// مقدم خدمة/تاجر: موافقة الاتفاقية إلزامية
assert.ok(validate({ ...valid, role: "provider" }).accept_merchant_terms);
assert.ok(validate({ ...valid, role: "merchant" }).accept_merchant_terms);
assert.deepStrictEqual(validate({ ...valid, role: "merchant", accept_merchant_terms: true }), {});

// محاكاة DOM: تعليم أحمر + رسالة + تركيز على أول ناقصة + إزالة عند الملء
function fakeField(name, value = "", type = "text") {
  const listeners = {};
  return {
    name, value, type, checked: false, style: {}, attrs: {}, focused: false, scrolled: false,
    setAttribute(k, v) { this.attrs[k] = v; },
    removeAttribute(k) { delete this.attrs[k]; },
    closest() { return null; },
    insertAdjacentElement(pos, el) { this.after = el; },
    scrollIntoView() { this.scrolled = true; },
    focus() { this.focused = true; },
    addEventListener(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
    fire(ev) { (listeners[ev] || []).forEach(fn => fn()); }
  };
}
const fields = {};
for (const name of ["role", "full_name", "email", "phone", "country", "city", "password", "confirm_password"]) fields[name] = fakeField(name);
fields.accept_terms = fakeField("accept_terms", "1", "checkbox");
fields.accept_merchant_terms = fakeField("accept_merchant_terms", "1", "checkbox");
const form = {
  dataset: {},
  ownerDocument: { createElement: () => ({ style: {}, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, remove() { this.removed = true; } }) },
  querySelector(sel) {
    const name = sel.match(/"([^"]+)"/)[1];
    if (sel.startsWith("[data-reg-error-for")) {
      const f = fields[name];
      return f && f.after && !f.after.removed ? f.after : null;
    }
    return fields[name] || null;
  }
};
bind(form, () => true);
const errors = validateForm(form, () => true);
assert.ok(errors.phone && errors.country, "phone and country flagged");
assert.strictEqual(fields.role.style.borderColor, "#DC2626", "red mark on first missing");
assert.ok(fields.phone.after && /الجوال/.test(fields.phone.after.textContent), "message next to phone");
assert.ok(fields.country.after && /الدولة/.test(fields.country.after.textContent), "message next to country");
assert.ok(fields.role.focused && fields.role.scrolled, "focus+scroll to first missing");

// العلامة تتشال لما تتملى صح
fields.phone.value = "0550000000";
fields.phone.fire("input");
assert.strictEqual(fields.phone.style.borderColor, "", "mark cleared when filled");
assert.ok(fields.phone.after.removed, "message removed when filled");

// الربط موجود وبوابة التسجيل كما هي (نموذج التسجيل في auth.js منذ مرحلة التفكيك 6)
const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
const authJs = fs.readFileSync(path.join(root, "assets/js/auth.js"), "utf8");
assert.ok(index.includes("/assets/js/signup-validation.js"), "script included");
assert.ok(authJs.includes("STSignupValidation.validateForm"), "submit validates");
assert.ok(authJs.includes("STSignupValidation?.bind"), "live clearing bound");
assert.ok(fs.readFileSync(path.join(root, "assets/js/auth-entry.js"), "utf8").includes('SECTION_MODE = "mandatory"'), "signup gate unchanged");

console.log("signup-validation: all assertions passed");
