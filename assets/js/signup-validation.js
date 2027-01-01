// تحقق نموذج إنشاء الحساب: خانة ناقصة أو غير صالحة = علامة حمراء ورسالة
// جنبها، والتسجيل ما يكتمل، والتركيز يروح لأول خانة ناقصة.
// القواعد نفسها كما هي في النموذج: نوع الحساب، الاسم، البريد، رقم الجوال،
// الدولة، المدينة، كلمة المرور (6 فأكثر) وتأكيدها، والموافقات.
(function (global) {
  "use strict";

  var MESSAGES = {
    role: "اختر نوع الحساب",
    full_name: "اكتب الاسم الكامل",
    email: "تأكد من صيغة البريد الإلكتروني",
    phone: "اكتب رقم الجوال",
    phoneInvalid: "رقم الجوال غير مكتمل",
    country: "اختر الدولة",
    city: "اختر المدينة",
    password: "كلمة المرور 6 أحرف فأكثر",
    confirm_password: "أكد كلمة المرور",
    confirmMismatch: "كلمة المرور وتأكيدها غير متطابقين",
    accept_terms: "يجب الموافقة على الشروط للتسجيل",
    accept_merchant_terms: "يجب الموافقة على اتفاقية التجار أو مقدمي الخدمات"
  };

  function digits(value) {
    return String(value || "")
      .replace(/[٠-٩]/g, function (ch) { return "٠١٢٣٤٥٦٧٨٩".indexOf(ch); })
      .replace(/[^0-9]/g, "");
  }

  // values: {role, full_name, email, emailValid, phone, country, city,
  //          password, confirm_password, accept_terms, accept_merchant_terms}
  function validate(values) {
    var v = values || {};
    var errors = {};
    if (["client", "provider", "merchant"].indexOf(String(v.role || "")) === -1) errors.role = MESSAGES.role;
    if (!String(v.full_name || "").trim()) errors.full_name = MESSAGES.full_name;
    if (!String(v.email || "").trim() || v.emailValid === false) errors.email = MESSAGES.email;
    if (!String(v.phone || "").trim()) errors.phone = MESSAGES.phone;
    else if (digits(v.phone).length < 6) errors.phone = MESSAGES.phoneInvalid;
    if (!String(v.country || "").trim()) errors.country = MESSAGES.country;
    if (!String(v.city || "").trim()) errors.city = MESSAGES.city;
    if (String(v.password || "").length < 6) errors.password = MESSAGES.password;
    if (!String(v.confirm_password || "")) errors.confirm_password = MESSAGES.confirm_password;
    else if (String(v.confirm_password) !== String(v.password || "")) errors.confirm_password = MESSAGES.confirmMismatch;
    if (!v.accept_terms) errors.accept_terms = MESSAGES.accept_terms;
    if ((v.role === "provider" || v.role === "merchant") && !v.accept_merchant_terms) {
      errors.accept_merchant_terms = MESSAGES.accept_merchant_terms;
    }
    return errors;
  }

  var ORDER = ["role", "full_name", "email", "phone", "country", "city",
    "password", "confirm_password", "accept_terms", "accept_merchant_terms"];

  function fieldOf(form, name) {
    return form.querySelector('[name="' + name + '"]');
  }

  function errorEl(form, name) {
    return form.querySelector('[data-reg-error-for="' + name + '"]');
  }

  function mark(form, name, message) {
    var field = fieldOf(form, name);
    if (!field) return;
    field.setAttribute("aria-invalid", "true");
    field.style.borderColor = "#DC2626";
    field.style.boxShadow = "0 0 0 2px rgba(220,38,38,.25)";
    var el = errorEl(form, name);
    if (!el) {
      el = form.ownerDocument.createElement("p");
      el.setAttribute("data-reg-error-for", name);
      el.setAttribute("role", "alert");
      el.style.cssText = "color:#DC2626;font-size:11px;font-weight:700;margin-top:4px";
      var anchor = field.type === "checkbox" && field.closest("label") ? field.closest("label") : field;
      anchor.insertAdjacentElement("afterend", el);
    }
    el.textContent = "⚠️ " + message;
  }

  function clear(form, name) {
    var field = fieldOf(form, name);
    if (field) {
      field.removeAttribute("aria-invalid");
      field.style.borderColor = "";
      field.style.boxShadow = "";
    }
    var el = errorEl(form, name);
    if (el) el.remove();
  }

  function readValues(form, emailValidFn) {
    function val(name) {
      var f = fieldOf(form, name);
      return f ? f.value : "";
    }
    function checked(name) {
      var f = fieldOf(form, name);
      return !!(f && f.checked);
    }
    var email = val("email");
    return {
      role: val("role"),
      full_name: val("full_name"),
      email: email,
      emailValid: emailValidFn ? !!emailValidFn(email) : undefined,
      phone: val("phone"),
      country: val("country"),
      city: val("city"),
      password: val("password"),
      confirm_password: val("confirm_password"),
      accept_terms: checked("accept_terms"),
      accept_merchant_terms: checked("accept_merchant_terms")
    };
  }

  // يعلّم كل الخانات الناقصة بالأحمر ويركز على أولها. يرجع الأخطاء (فاضية = سليم).
  function validateForm(form, emailValidFn) {
    var errors = validate(readValues(form, emailValidFn));
    ORDER.forEach(function (name) {
      if (errors[name]) mark(form, name, errors[name]);
      else clear(form, name);
    });
    var first = ORDER.filter(function (name) { return errors[name]; })[0];
    if (first) {
      var field = fieldOf(form, first);
      if (field) {
        if (field.scrollIntoView) field.scrollIntoView({ behavior: "smooth", block: "center" });
        if (field.focus) field.focus({ preventScroll: true });
      }
    }
    return errors;
  }

  // العلامة تتشال لما الخانة تتملى صح، من غير ما نعلّم خانات لسه ما اتلمست.
  function bind(form, emailValidFn) {
    if (!form || form.dataset.signupValidationBound) return;
    form.dataset.signupValidationBound = "1";
    ORDER.forEach(function (name) {
      var field = fieldOf(form, name);
      if (!field) return;
      var recheck = function () {
        if (!errorEl(form, name)) return;
        var errors = validate(readValues(form, emailValidFn));
        if (errors[name]) mark(form, name, errors[name]);
        else clear(form, name);
        if (name === "password" && errorEl(form, "confirm_password")) {
          if (errors.confirm_password) mark(form, "confirm_password", errors.confirm_password);
          else clear(form, "confirm_password");
        }
      };
      field.addEventListener("input", recheck);
      field.addEventListener("change", recheck);
    });
  }

  var api = { validate: validate, validateForm: validateForm, bind: bind, mark: mark, clear: clear, MESSAGES: MESSAGES, ORDER: ORDER };
  global.STSignupValidation = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
