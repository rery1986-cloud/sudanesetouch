"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..");
const registrationScript = path.join(root, "assets/js/registration-required-contact.js");
const providerScript = path.join(root, "assets/js/provider-contact-phone.js");
const registrationCss = path.join(root, "assets/css/registration-required-contact.css");
const resultsDir = path.join(root, "test-results");
const indexHtml = fs.readFileSync(path.join(root, "index.html"), "utf8");
function actualRegistrationFormMarkup() {
  const modalSource = indexHtml.slice(indexHtml.indexOf("function showRegisterModal("));
  const templateStart = modalSource.indexOf("openModal(`");
  const templateEnd = modalSource.indexOf("`);", templateStart);
  assert.ok(templateStart >= 0 && templateEnd > templateStart, "real registration modal template must exist in index.html");
  const template = modalSource.slice(templateStart + "openModal(`".length, templateEnd);
  const start = template.indexOf('<form id="regForm"');
  const end = template.indexOf("</form>", start);
  assert.ok(start >= 0 && end > start, "real registration form markup must exist");
  return template.slice(start, end + "</form>".length)
    .replace('${renderCountryOptions(db.selectedCountry || "SA", false)}',
      '<option value="">اختر الدولة</option><option value="US">أمريكا</option><option value="SD">السودان</option>')
    .replace('${renderCityOptions(db.selectedCountry || "SA", db.selectedCity, false)}',
      '<option value="">اختر المدينة</option><option value="New York">New York</option><option value="Khartoum">Khartoum</option><option value="كل المدن">كل المدن</option>');
}
const registrationFormMarkup = actualRegistrationFormMarkup();
fs.mkdirSync(resultsDir, { recursive: true });

async function fixture(viewport) {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport });
    await page.setContent(`
      <html lang="ar" dir="rtl"><head><style>
        body{font-family:Arial;margin:0;padding:24px}#fixture{margin-top:900px}
        form{min-height:1200px;display:block}.space-y-3>*+*{margin-top:12px}
        input,select{padding:12px;border:1px solid #aaa;width:100%;box-sizing:border-box}
        .grid{display:grid}.grid-cols-2{grid-template-columns:repeat(2,minmax(0,1fr))}
        .gap-2{gap:8px}.hidden,[hidden]{display:none!important}
        .st-contact-invalid{border-color:red!important}
        .st-contact-error{color:#b91c1c;font-weight:bold}
        .st-contact-field{min-width:0}
        #modalRoot{position:fixed;inset:0;z-index:50;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.5);padding:16px;overflow-y:auto}
        #modalRoot.flex{display:flex}#modalContent{background:#FBF7F2;border-radius:24px;width:100%;max-width:672px;max-height:90vh;overflow-y:auto;padding:24px;position:relative}
        @media(max-width:420px){body{padding:12px}.grid-cols-2{grid-template-columns:repeat(2,minmax(0,1fr))}}
      </style></head><body><main id="fixture"></main><div id="modalRoot" class="hidden"><div id="modalContent"></div></div></body></html>`);
    await page.evaluate(() => {
      window.libphonenumber = { parsePhoneNumberFromString(raw) {
        return { number: raw, isValid: () => raw[0] === "+" && /^[1-9][0-9]{7,14}$/.test(raw.slice(1)), getType: () => "MOBILE" };
      }};
      window.__registrationObserverReady = new Promise(resolve => {
        document.addEventListener("st-registration-observer-ready", resolve, { once: true });
      });
    });
    // The production module is loaded before the registration modal is opened.
    // Wait for its MutationObserver-ready event before inserting the real form markup.
    await page.addScriptTag({ path: registrationScript });
    await page.evaluate(() => window.__registrationObserverReady);
    await page.addStyleTag({ path: registrationCss });
    await page.evaluate(markup => {
      const holder = document.createElement("div");
      holder.innerHTML = markup;
      const form = holder.querySelector("#regForm");
      if (!form) throw new Error("Could not mount the actual registration form markup");
      window.__originalSubmit = 0;
      form.addEventListener("submit", () => { window.__originalSubmit += 1; });
      document.querySelector("#fixture").appendChild(form);
    }, registrationFormMarkup);
    await page.waitForSelector("#regCityInput");
    return { browser, page };
  } catch (error) {
    await browser.close();
    throw error;
  }
}

async function assertFieldErrorIsContainedAndBelow(page, fieldSelector) {
  const result = await page.locator(fieldSelector).evaluate(field => {
    const wrapper = field.closest(".st-contact-field") || field.parentElement;
    const error = document.getElementById(field.dataset.stErrorId);
    const label = Array.from(wrapper.querySelectorAll("label.st-contact-label")).find(item => item.htmlFor === field.id);
    if (!error || !label) return { contained: false };
    const fieldRect = field.getBoundingClientRect();
    const labelRect = label.getBoundingClientRect();
    const errorRect = error.getBoundingClientRect();
    return {
      contained: error.parentElement === wrapper && label.parentElement === wrapper,
      labelAssociated: label.htmlFor === field.id,
      errorAssociated: (field.getAttribute("aria-describedby") || "").split(/\s+/).includes(error.id),
      labelAbove: labelRect.bottom <= fieldRect.top + 1,
      errorBelow: errorRect.top >= fieldRect.bottom - 1,
      fieldWidth: fieldRect.width,
      errorWidth: errorRect.width,
      wrapperWidth: wrapper.getBoundingClientRect().width
    };
  });
  assert.equal(result.contained, true, fieldSelector + " label/error must share its field wrapper");
  assert.equal(result.labelAssociated, true, fieldSelector + " label must target its input");
  assert.equal(result.errorAssociated, true, fieldSelector + " input must reference its error via aria-describedby");
  assert.equal(result.labelAbove, true, fieldSelector + " label must be above its input");
  assert.equal(result.errorBelow, true, fieldSelector + " error must be below its input");
  assert.ok(result.fieldWidth > 0 && result.errorWidth > 0 && result.wrapperWidth >= result.fieldWidth);
}

test("browser: mobile real registration grid keeps field errors in their own columns and preserves entered values", async () => {
  const { browser, page } = await fixture({ width: 390, height: 844 });
  try {
    const initial = await page.locator("#regCityInput").evaluate(el => ({
      visible: !!(el.getClientRects().length && getComputedStyle(el).visibility !== "hidden"),
      hidden: el.classList.contains("hidden") || el.hasAttribute("hidden"),
      name: el.name,
      labels: el.labels.length,
      required: el.required,
      legacyName: document.querySelector("#regCitySelect").name,
      gridColumns: getComputedStyle(document.querySelector("#regCountrySelect").parentElement.parentElement).gridTemplateColumns
    }));
    assert.equal(initial.visible, true);
    assert.equal(initial.hidden, false);
    assert.equal(initial.name, "city");
    assert.equal(initial.labels, 1);
    assert.equal(initial.required, true);
    assert.equal(initial.legacyName, "");
    assert.equal(initial.gridColumns.split(" ").length, 2);

    await page.locator('[name="role"]').selectOption("client");
    await page.locator('[name="full_name"]').fill("مستخدم اختبار");
    await page.locator('[name="email"]').fill("synthetic@example.test");
    await page.locator('[name="password"]').fill("test-pass-123");
    await page.locator('[name="confirm_password"]').fill("test-pass-123");
    await page.locator('[name="accept_terms"]').check();

    await page.locator('[name="phone"]').focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement.id), "regCityInput");

    await page.locator("form button[type=submit]").click();
    for (const selector of ['[name="phone"]', "#regCountrySelect", "#regCityInput"]) {
      await page.waitForSelector(selector + "[aria-invalid=true]");
      await assertFieldErrorIsContainedAndBelow(page, selector);
    }
    assert.equal(await page.locator("#regForm .st-contact-error").count(), 3);
    assert.equal(await page.evaluate(() => window.__originalSubmit), 0, "invalid submission must not reach original submit handler");
    await page.waitForFunction(() => document.activeElement.name === "phone");
    const firstInvalidView = await page.locator('[name="phone"]').evaluate(el => {
      const rect = el.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, height: window.innerHeight, scrollY: window.scrollY };
    });
    assert.ok(firstInvalidView.top >= 0 && firstInvalidView.bottom <= firstInvalidView.height, "first invalid field must be scrolled into view");
    assert.ok(firstInvalidView.scrollY > 0, "validation must scroll the long registration page to the first invalid field");
    for (const selector of ['[name="phone"]', "#regCountrySelect", "#regCityInput"]) {
      assert.equal(await page.locator(selector).evaluate(el => el.classList.contains("st-contact-invalid")), true);
    }
    await page.screenshot({ path: path.join(resultsDir, "registration-mobile.png"), fullPage: false });

    await page.locator('[name="phone"]').fill("+12025550123");
    assert.equal(await page.locator('[name="phone"]').getAttribute("aria-invalid"), null);
    assert.equal(await page.locator('[name="phone"] + .st-contact-note').count(), 1);
    await page.locator("#regCountrySelect").selectOption("US");
    assert.equal(await page.locator("#regCountrySelect").getAttribute("aria-invalid"), null);
    assert.equal(await page.locator("#regCityInput").getAttribute("aria-invalid"), null);
    await page.locator("#regCityInput").fill("Boston");
    assert.equal(await page.locator("#regCityInput").getAttribute("aria-invalid"), null);
    assert.equal(await page.locator('[name="full_name"]').inputValue(), "مستخدم اختبار");
    assert.equal(await page.locator('[name="email"]').inputValue(), "synthetic@example.test");
    assert.equal(await page.locator('[name="phone"]').inputValue(), "+12025550123");
    assert.equal(await page.locator("#regCountrySelect").inputValue(), "US");
    assert.equal(await page.locator("#regCityInput").inputValue(), "Boston");
  } finally {
    await browser.close();
  }
});

test("browser: Google completion UI positions country/city errors and simulates save only with synthetic RPC", async () => {
  const { browser, page } = await fixture({ width: 390, height: 844 });
  try {
    await page.evaluate(() => {
      window.__rpcCalls = [];
      window.__completed = false;
      window.SudanesetouchRegistration.openGoogleCompletion({
        countries: [{ code: "US", name: "United States", cities: [] }],
        appUser: { role: "client", account_type: "client" },
        allowRoleSelection: false,
        openModal: html => { const root = document.querySelector("#modalRoot"); document.querySelector("#modalContent").innerHTML = '<button id="closeModalBtn" type="button" aria-label="إغلاق">✕</button>' + html; root.classList.remove("hidden"); root.classList.add("flex"); document.body.style.overflow = "hidden"; },
        closeModal: () => { const root = document.querySelector("#modalRoot"); root.classList.add("hidden"); root.classList.remove("flex"); document.body.style.overflow = ""; },
        supabaseClient: {
          rpc: async (name, args) => { window.__rpcCalls.push({ name, args }); return { data: { completed: true }, error: null }; },
          auth: { signOut: async () => ({ error: null }), getUser: async () => ({ data: { user: { id: "synthetic-session" } }, error: null }) }
        },
        onComplete: async () => { window.__completed = true; }
      });
    });
    await page.locator("#stGoogleCompletionForm button[type=submit]").click();
    for (const selector of ["#stGooglePhone", "#stGoogleCountry", "#stGoogleCity"]) {
      await page.waitForSelector(selector + "[aria-invalid=true]");
      const geometry = await page.locator(selector).evaluate(field => {
        const error = field.parentElement.querySelector(".st-contact-error:not([hidden])");
        const label = field.parentElement.querySelector("label.st-contact-label");
        return {
          contained: !!error && error.parentElement === field.parentElement && label?.parentElement === field.parentElement,
          labelAssociated: label?.htmlFor === field.id,
          errorAssociated: (field.getAttribute("aria-describedby") || "").split(/\s+/).includes(error?.id),
          labelAbove: label.getBoundingClientRect().bottom <= field.getBoundingClientRect().top + 1,
          errorBelow: error.getBoundingClientRect().top >= field.getBoundingClientRect().bottom - 1
        };
      });
      assert.deepEqual(geometry, { contained: true, labelAssociated: true, errorAssociated: true, labelAbove: true, errorBelow: true });
    }
    assert.equal(await page.locator("#stGoogleCompletionForm .st-contact-error:not([hidden])").count(), 3);
    await page.waitForFunction(() => document.activeElement.id === "stGooglePhone");
    const googleFirstRect = await page.locator("#stGooglePhone").evaluate(el => ({ ...el.getBoundingClientRect().toJSON(), viewportHeight: window.innerHeight }));
    assert.ok(googleFirstRect.top >= 0 && googleFirstRect.bottom <= googleFirstRect.viewportHeight, "Google completion must scroll the first invalid field into view");
    await page.screenshot({ path: path.join(resultsDir, "registration-google-mobile.png"), fullPage: false });
    await page.locator("#stGooglePhone").fill("+12025550123");
    await page.locator("#stGoogleCountry").selectOption("US");
    await page.locator("#stGoogleCity").fill("Boston");
    await page.locator("#stGoogleCompletionForm button[type=submit]").click();
    await page.waitForFunction(() => window.__completed === true);
    assert.equal(await page.evaluate(() => window.__rpcCalls.length), 1);
    assert.equal(await page.evaluate(() => window.__rpcCalls[0].name), "complete_my_registration");
    assert.equal(await page.locator("#stGoogleCity").inputValue(), "Boston");
  } finally {
    await browser.close();
  }
});

test("browser: provider business phone never falls back to private registration phone", async () => {
  const { browser, page } = await fixture({ width: 1280, height: 900 });
  try {
    await page.addScriptTag({ path: providerScript });
    const result = await page.evaluate(() => {
      const profile = { phone_private: "+12025550111", contact_phone: null };
      const form = document.createElement("form");
      form.innerHTML = '<input name="contact_phone" value="' + window.SudanesetouchProviderContact.businessPhone(profile) + '">';
      document.body.appendChild(form);
      const empty = { field: form.elements.contact_phone.value, payload: window.SudanesetouchProviderContact.payloadFromForm(form) };
      form.elements.contact_phone.value = "+12025550199";
      const explicit = window.SudanesetouchProviderContact.payloadFromForm(form);
      return { empty, explicit, privateNumber: profile.phone_private };
    });
    assert.deepEqual(result.empty, { field: "", payload: { contact_phone: "" } });
    assert.deepEqual(result.explicit, { contact_phone: "+12025550199" });
    assert.equal(JSON.stringify(result.empty.payload).includes(result.privateNumber), false);
  } finally {
    await browser.close();
  }
});

test("browser: desktop registration errors remain under country and city and city is keyboard reachable", async () => {
  const { browser, page } = await fixture({ width: 1440, height: 900 });
  try {
    await page.locator('[name="role"]').selectOption("client");
    await page.locator('[name="full_name"]').fill("Desktop Tester");
    await page.locator('[name="email"]').fill("desktop@example.test");
    await page.locator('[name="password"]').fill("test-pass-123");
    await page.locator('[name="confirm_password"]').fill("test-pass-123");
    await page.locator('[name="accept_terms"]').check();
    await page.locator("#regCityInput").focus();
    assert.equal(await page.evaluate(() => document.activeElement.id), "regCityInput");
    await page.locator("form button[type=submit]").click();
    for (const selector of ["#regCountrySelect", "#regCityInput"]) {
      await page.waitForSelector(selector + "[aria-invalid=true]");
      await assertFieldErrorIsContainedAndBelow(page, selector);
    }
    await page.screenshot({ path: path.join(resultsDir, "registration-desktop.png"), fullPage: false });
    await page.locator("#regCountrySelect").selectOption("SD");
    await page.locator("#regCityInput").fill("Omdurman");
    assert.equal(await page.locator("#regCityInput").inputValue(), "Omdurman");
  } finally {
    await browser.close();
  }
});
