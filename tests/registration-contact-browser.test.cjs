"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..");
const registrationScript = path.join(root, "assets/js/registration-required-contact.js");
const providerScript = path.join(root, "assets/js/provider-contact-phone.js");
const resultsDir = path.join(root, "test-results");
fs.mkdirSync(resultsDir, { recursive: true });

async function fixture(viewport) {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport });
  await page.setContent(`
    <html lang="ar" dir="rtl"><head><style>
      body{font-family:Arial;margin:0;padding:24px}form{min-height:1200px;display:grid;gap:14px}
      input,select{padding:12px;border:1px solid #aaa;width:100%;box-sizing:border-box}
      .hidden,[hidden]{display:none!important}.st-contact-invalid{border-color:red!important}
      .st-contact-error{color:#b91c1c;font-weight:bold}
    </style></head><body>
      <form id="regForm" novalidate>
        <select name="role"><option value="client">عميل</option></select>
        <label for="phone">رقم الجوال</label><input id="phone" name="phone" required>
        <label for="country">الدولة</label><select id="country" name="country" required>
          <option value="">اختر الدولة</option><option value="US">أمريكا</option><option value="SD">السودان</option>
        </select>
        <label for="regCitySelect">المدينة</label><select id="regCitySelect" name="city" class="w-full hidden" required>
          <option value="">اختر المدينة</option><option value="New York">New York</option><option value="Khartoum">Khartoum</option><option value="كل المدن">كل المدن</option>
        </select>
        <button type="submit">متابعة</button>
      </form>
    </body></html>`);
  await page.evaluate(() => {
    window.libphonenumber = { parsePhoneNumberFromString(raw) {
      return { number: raw, isValid: () => /^\\+[1-9][0-9]{7,14}$/.test(raw), getType: () => "MOBILE" };
    }};
  });
  await page.addScriptTag({ path: registrationScript });
  await page.waitForSelector("#regCityInput");
  return { browser, page };
}

test("browser: mobile city is visible, keyboard reachable, required errors focus first missing and preserve values", async () => {
  const { browser, page } = await fixture({ width: 390, height: 844 });
  try {
    const initial = await page.locator("#regCityInput").evaluate(el => ({
      visible: !!(el.getClientRects().length && getComputedStyle(el).visibility !== "hidden"),
      hidden: el.classList.contains("hidden") || el.hasAttribute("hidden"),
      name: el.name,
      labels: el.labels.length,
      required: el.required,
      legacyName: document.querySelector("#regCitySelect").name
    }));
    assert.deepEqual(initial, { visible: true, hidden: false, name: "city", labels: 1, required: true, legacyName: "" });
    await page.locator("#phone").focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement.id), "regCityInput");
    await page.locator("form button[type=submit]").click();
    await page.waitForSelector("#phone[aria-invalid=true]");
    await page.waitForSelector("#country[aria-invalid=true]");
    await page.waitForSelector("#regCityInput[aria-invalid=true]");
    assert.equal(await page.locator(".st-contact-error").count(), 3);
    await page.waitForFunction(() => document.activeElement.id === "phone");
    await page.screenshot({ path: path.join(resultsDir, "registration-mobile.png"), fullPage: false });
    assert.equal(await page.locator("#phone").inputValue(), "");
    await page.locator("#phone").fill("+12025550123");
    assert.equal(await page.locator("#phone").getAttribute("aria-invalid"), null);
    await page.locator("#country").selectOption("US");
    assert.equal(await page.locator("#regCityInput").inputValue(), "");
    assert.equal(await page.locator("#country").getAttribute("aria-invalid"), null);
    assert.equal(await page.locator("#regCityInput").getAttribute("aria-invalid"), null);
    await page.locator("#regCityInput").fill("Boston");
    assert.equal(await page.locator("#regCityInput").getAttribute("aria-invalid"), null);
    assert.equal(await page.locator("#phone").inputValue(), "+12025550123");
    assert.equal(await page.locator("#country").inputValue(), "US");
    assert.equal(await page.locator("#regCityInput").inputValue(), "Boston");
    assert.equal(await page.locator("#regCityInput").evaluate(el => el.getClientRects().length > 0), true);
  } finally { await browser.close(); }
});

test("browser: Google completion UI validates city and simulates save without OAuth or Supabase", async () => {
  const { browser, page } = await fixture({ width: 390, height: 844 });
  try {
    await page.evaluate(() => {
      window.__rpcCalls = [];
      window.__completed = false;
      window.SudanesetouchRegistration.openGoogleCompletion({
        countries: [{ code: "US", name: "United States", cities: [] }],
        appUser: { role: "client", account_type: "client" },
        allowRoleSelection: false,
        openModal: html => document.body.insertAdjacentHTML("beforeend", html),
        closeModal: () => document.querySelector("#stGoogleCompletion")?.remove(),
        supabaseClient: {
          rpc: async (name, args) => { window.__rpcCalls.push({ name, args }); return { data: { completed: true }, error: null }; },
          auth: { signOut: async () => ({ error: null }), getUser: async () => ({ data: { user: { id: "synthetic-session" } }, error: null }) }
        },
        onComplete: async () => { window.__completed = true; }
      });
    });
    await page.locator("#stGoogleCompletionForm button[type=submit]").click();
    await page.waitForSelector("#stGooglePhone[aria-invalid=true]");
    await page.waitForSelector("#stGoogleCountry[aria-invalid=true]");
    await page.waitForSelector("#stGoogleCity[aria-invalid=true]");
    assert.equal(await page.locator("#stGoogleCompletionForm .st-contact-error:not([hidden])").count(), 3);
    await page.locator("#stGooglePhone").fill("+12025550123");
    await page.locator("#stGoogleCountry").selectOption("US");
    await page.locator("#stGoogleCity").fill("Boston");
    await page.locator("#stGoogleCompletionForm button[type=submit]").click();
    await page.waitForFunction(() => window.__completed === true);
    assert.equal(await page.evaluate(() => window.__rpcCalls.length), 1);
    assert.equal(await page.evaluate(() => window.__rpcCalls[0].name), "complete_my_registration");
    assert.equal(await page.locator("#stGoogleCity").inputValue(), "Boston");
  } finally { await browser.close(); }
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
    assert.equal(await page.locator("body").evaluate(el => getComputedStyle(el).width !== "0px"), true);
  } finally { await browser.close(); }
});

test("browser: desktop registration city remains visible and keyboard reachable", async () => {
  const { browser, page } = await fixture({ width: 1440, height: 900 });
  try {
    assert.equal(await page.locator("#regCityInput").evaluate(el => el.getClientRects().length > 0), true);
    await page.locator("#regCityInput").focus();
    assert.equal(await page.evaluate(() => document.activeElement.id), "regCityInput");
    await page.locator("#country").selectOption("SD");
    await page.locator("#regCityInput").fill("Omdurman");
    assert.equal(await page.locator("#regCityInput").inputValue(), "Omdurman");
  } finally { await browser.close(); }
});
