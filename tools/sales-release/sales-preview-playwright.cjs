'use strict';
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const BASE_URL = process.env.SALES_PREVIEW_URL || 'https://sudanesetouch-git-sales-management-rery1986-2759.vercel.app';
const TEST_HOST = 'fdizivsvvvszvaqswfpj.supabase.co';
const PROD_HOST = 'gjoybqpjmiobsoskzlgf.supabase.co';
const ALLOWED_PREVIEW_HOST = 'sudanesetouch-git-sales-management-rery1986-2759.vercel.app';
const statuses = { preflight: 'Failed', admin: 'Not Run', merchant1: 'Not Run', merchant2: 'Not Run', sales: 'Not Run' };
const summary = [], failures = [];
const authenticatedTestsApproved = process.env.SALES_RUN_AUTHENTICATED_TESTS === 'true';
const REQUIRED_AUTH_SECRETS = [
  'VERCEL_AUTOMATION_BYPASS_SECRET', 'SALES_TEST_SUPABASE_PROJECT_ID',
  'SALES_ADMIN_EMAIL', 'SALES_ADMIN_PASSWORD',
  'SALES_MERCHANT1_EMAIL', 'SALES_MERCHANT1_PASSWORD',
  'SALES_MERCHANT2_EMAIL', 'SALES_MERCHANT2_PASSWORD'
];
function report(s) { summary.push(s); console.log(s); }
function fail(s) { failures.push(s); console.error('FAIL: ' + s); }
function writeSummary() {
  const fs = require('node:fs'), p = process.env.GITHUB_STEP_SUMMARY;
  if (p) fs.appendFileSync(p, '# Sales Preview Playwright\n\n' + '| Check | Status |\n|---|---|\n' + '| Preview preflight | ' + statuses.preflight + ' |\n' + '| Admin login | ' + statuses.admin + ' |\n' + '| Merchant 1 login | ' + statuses.merchant1 + ' |\n' + '| Merchant 2 login | ' + statuses.merchant2 + ' |\n' + '| Sales workflow | ' + statuses.sales + ' |\n\n' + summary.map(s => '- ' + s).join('\n') + '\n\n' + (failures.length ? '## Failures\n' + failures.map(s => '- ' + s).join('\n') : 'No recorded failures.') + '\n');
}
async function main() {
  const parsedBase = new URL(BASE_URL);
  assert.equal(parsedBase.protocol, 'https:', 'Sales UI tests require HTTPS.');
  assert.equal(parsedBase.hostname, ALLOWED_PREVIEW_HOST, 'Refusing to browse anything except the sales-management Preview alias.');
  assert.equal(parsedBase.port, '', 'Unexpected Preview URL port.');
  assert.equal(parsedBase.username, '', 'Credential-bearing Preview URLs are forbidden.');
  assert.equal(parsedBase.password, '', 'Credential-bearing Preview URLs are forbidden.');
  assert.equal(process.env.SALES_TEST_SUPABASE_PROJECT_ID, 'fdizivsvvvszvaqswfpj', 'SALES_TEST_SUPABASE_PROJECT_ID must identify the isolated test project.');
  if (authenticatedTestsApproved) {
    const missing = REQUIRED_AUTH_SECRETS.filter(name => !process.env[name] || !String(process.env[name]).trim());
    assert.equal(missing.length, 0, 'Authenticated tests blocked: required Environment Secrets are missing or empty: ' + missing.join(', '));
  }
  const browser = await chromium.launch({ headless: true });
  const errors = [], badResponses = [], productionAttempts = [], unexpectedSupabaseAttempts = [];
  let saleRpcCalls = 0;
  const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    extraHTTPHeaders: bypass ? { 'x-vercel-protection-bypass': bypass, 'x-vercel-set-bypass-cookie': 'true' } : {}
  });
  const page = await context.newPage();
  page.on('request', r => { if (new URL(r.url()).pathname.endsWith('/rpc/record_merchant_sale')) saleRpcCalls++; });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 300)); });
  page.on('response', r => {
    const u = new URL(r.url());
    if ((u.hostname === new URL(BASE_URL).hostname || u.hostname.endsWith('.supabase.co')) && r.status() >= 400)
      badResponses.push(r.status() + ' ' + u.hostname + u.pathname);
  });
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.hostname === PROD_HOST) { productionAttempts.push(u.pathname); await route.abort('blockedbyclient'); return; }
    if (u.hostname.endsWith('.supabase.co') && u.hostname !== TEST_HOST) { unexpectedSupabaseAttempts.push(u.hostname + u.pathname); await route.abort('blockedbyclient'); return; }
    if (u.hostname === 'wa.me' || u.hostname.endsWith('.whatsapp.com')) { await route.abort('blockedbyclient'); return; }
    await route.continue();
  });
  try {
    assert.equal(process.env.SALES_TEST_SUPABASE_PROJECT_ID, 'fdizivsvvvszvaqswfpj', 'SALES_TEST_SUPABASE_PROJECT_ID must identify the isolated test project.');
    const response = await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForTimeout(2500);
    const bodyText = (await page.locator('body').innerText().catch(() => '')).slice(0, 12000);
    const currentUrl = page.url();
    const protectedPage = [401, 403].includes(response && response.status()) ||
      /vercel\.com\/(login|sso)|\/_vercel\/check/i.test(currentUrl) ||
      /authentication required|vercel authentication|log in to vercel|deployment protection/i.test(bodyText);
    if (protectedPage) {
      statuses.preflight = 'Failed';
      report('Preview blocked by Vercel SSO/Deployment Protection (HTTP ' + (response ? response.status() : 'unknown') + ').');
      report('Authenticated checks were not attempted. Configure VERCEL_AUTOMATION_BYPASS_SECRET as a GitHub Environment Secret.');
      fail('Preview preflight failed: Vercel SSO/Deployment Protection page detected.');
      return;
    }
    assert(response && response.status() >= 200 && response.status() < 400, 'Preview returned HTTP ' + (response ? response.status() : 'no response'));
    const html = await page.content();
    const hostRule = html.includes('const IS_SALES_TEST_PREVIEW = window.location.hostname.startsWith("sudanesetouch-") && window.location.hostname.endsWith(".vercel.app");');
    const urls = html.match(/const SUPABASE_URL = IS_SALES_TEST_PREVIEW [?] "([^"]+)" : "([^"]+)"/);
    assert(hostRule, 'Preview-to-test Supabase host guard is missing or changed.');
    assert(urls, 'Could not read the Supabase URL mapping from the served page source.');
    const previewHost = new URL(BASE_URL).hostname;
    const selectedUrl = previewHost.startsWith('sudanesetouch-') && previewHost.endsWith('.vercel.app') ? urls[1] : urls[2];
    assert.equal(new URL(selectedUrl).hostname, TEST_HOST, 'Unsafe Preview Supabase target: ' + new URL(selectedUrl).hostname);
    statuses.preflight = 'Passed';
    assert.equal(productionAttempts.length, 0, 'Browser attempted to contact production Supabase; request was blocked.');
    assert.equal(unexpectedSupabaseAttempts.length, 0, 'Browser attempted to contact a Supabase project other than the approved test project: ' + unexpectedSupabaseAttempts.join(' | '));
    report('Preview reachable: HTTP ' + response.status() + ' at ' + new URL(BASE_URL).hostname + '.');
    report('Supabase target verified as isolated test project ' + TEST_HOST + '; production host is blocked by the test guard.');
    const wa = page.locator('a[href*="wa.me"], a[href*="whatsapp.com"]');
    const saleCallsBeforeWhatsApp = saleRpcCalls;
    if (await wa.count()) {
      await wa.first().click({ noWaitAfter: true, timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(1000);
      assert.equal(saleRpcCalls, saleCallsBeforeWhatsApp, 'WhatsApp navigation unexpectedly called the sale-registration RPC.');
      report('WhatsApp contact navigation was intercepted; no sale-registration RPC was called.');
    } else {
      assert.equal(saleRpcCalls, saleCallsBeforeWhatsApp, 'Initial page load unexpectedly called the sale-registration RPC.');
      report('No WhatsApp contact link was present on the public landing view; initial load triggered no sale registration.');
    }
    assert.equal(errors.length, 0, 'JavaScript/page errors: ' + errors.join(' | '));
    assert.equal(badResponses.length, 0, 'HTTP errors: ' + badResponses.join(' | '));
    report('Public page JavaScript/page errors: 0; app/Supabase HTTP errors: 0.');
    if (!authenticatedTestsApproved) {
      report('Admin/Merchant login tests are NOT RUN: explicit workflow_dispatch approval input run_authenticated_tests=true is required.');
      fail('Authenticated sales tests were not approved for this run.');
      return;
    }
    if (!credentialsReady) {
      report('Manager/merchant login tests were NOT RUN: one or more account Environment Secrets are missing.');
      fail('Authenticated sales tests are incomplete because required account Environment Secrets are missing.');
      return;
    }
    async function login(email, password, label) {
      const p = await context.newPage();
      p.on('pageerror', e => errors.push(label + ' pageerror: ' + e.message));
      p.on('console', m => { if (m.type() === 'error') errors.push(label + ' console: ' + m.text().slice(0, 300)); });
      await p.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 90000 });
      if (!(await p.locator('#loginForm').count())) {
        const b = p.locator('[data-action="login"]').first();
        await b.waitFor({ state: 'visible', timeout: 20000 });
        await b.click();
      }
      await p.locator('#loginForm input[name="email"]').fill(email);
      await p.locator('#loginForm input[name="password"]').fill(password);
      await p.locator('#loginForm button[type="submit"]').click();
      await p.waitForFunction(() => !document.querySelector('#loginForm'), null, { timeout: 45000 });
      await p.waitForTimeout(1800);
      return p;
    }
    const merchant1 = await login(process.env.SALES_MERCHANT1_EMAIL, process.env.SALES_MERCHANT1_PASSWORD, 'merchant1');
    statuses.merchant1 = 'Passed';
    const merchantSalesLink = merchant1.locator('[data-merchant-view="sales"]').first();
    await merchantSalesLink.waitFor({ state: 'visible', timeout: 30000 });
    await merchantSalesLink.click();
    await merchant1.locator('[data-sale-form]').waitFor({ state: 'visible', timeout: 30000 });
    const productSelect = merchant1.locator('[data-sale-form] select[name="product"]').first();
    const productValue = await productSelect.locator('option').first().getAttribute('value');
    assert(productValue, 'Merchant 1 has no eligible test product.');
    await productSelect.selectOption(productValue);
    await merchant1.locator('[data-sale-form] input[name="quantity"]').first().fill('1');
    await merchant1.locator('[data-sale-form] input[name="unit_price"]').first().fill('1.00');
    await merchant1.locator('[data-sale-form] button[type="submit"]').click();
    await merchant1.locator('[data-sale-note]').filter({ hasText: 'تم تسجيل البيع رقم' }).waitFor({ timeout: 45000 });
    await merchant1.locator('[data-history-rows] article').first().waitFor({ timeout: 30000 });
    const history1 = await merchant1.locator('[data-history-rows]').innerText();
    const saleMatch = history1.match(/عملية\s+([A-Z0-9-]+)/i);
    assert(saleMatch, 'Could not read the sale number from merchant 1 history.');
    const saleNumber = saleMatch[1];
    report('Merchant 1 login succeeded; test sale was recorded and appeared in its history.');
    const admin = await login(process.env.SALES_ADMIN_EMAIL, process.env.SALES_ADMIN_PASSWORD, 'admin');
    statuses.admin = 'Passed';
    const tab = admin.locator('.adm-ov-tab[data-t="sales"]');
    await tab.waitFor({ state: 'visible', timeout: 30000 });
    await tab.click();
    await admin.locator('#admOvBody [data-sales-rows]').waitFor({ state: 'visible', timeout: 30000 });
    await admin.locator('#admOvBody [data-catalog]').waitFor({ state: 'visible', timeout: 30000 });
    const kind = admin.locator('#admOvBody [data-catalog] [data-kind]');
    await kind.selectOption('stores');
    await admin.waitForFunction(() => /عدد النتائج/.test(document.querySelector('#admOvBody [data-catalog] [data-catalog-note]')?.textContent || ''), null, { timeout: 30000 });
    await kind.selectOption('products');
    await admin.waitForFunction(() => /عدد النتائج/.test(document.querySelector('#admOvBody [data-catalog] [data-catalog-note]')?.textContent || ''), null, { timeout: 30000 });
    report('Admin login succeeded; sales tab, store catalog and product catalog loaded.');
    const pending = admin.locator('#admOvBody [data-sales-rows] article').filter({ hasText: saleNumber });
    await pending.waitFor({ state: 'visible', timeout: 30000 });
    assert(/بانتظار التأكيد|مسجلة/.test(await pending.innerText()), 'New sale was not shown as pending before review.');
    await pending.locator('[data-review="confirmed"]').click();
    await admin.waitForTimeout(1800);
    const confirmed = admin.locator('#admOvBody [data-sales-rows] article').filter({ hasText: saleNumber });
    await confirmed.waitFor({ state: 'visible', timeout: 30000 });
    assert(/مؤكدة/.test(await confirmed.innerText()), 'Sale did not appear as confirmed after manager review.');
    report('Pending sale appeared before review and as confirmed after the manager explicitly confirmed it.');
    const merchant2 = await login(process.env.SALES_MERCHANT2_EMAIL, process.env.SALES_MERCHANT2_PASSWORD, 'merchant2');
    statuses.merchant2 = 'Passed';
    const merchant2Link = merchant2.locator('[data-merchant-view="sales"]').first();
    await merchant2Link.waitFor({ state: 'visible', timeout: 30000 });
    await merchant2Link.click();
    await merchant2.locator('[data-history-rows]').waitFor({ state: 'visible', timeout: 30000 });
    await merchant2.waitForTimeout(1200);
    assert(!(await merchant2.locator('[data-history-rows]').innerText()).includes(saleNumber), 'Merchant 2 can see Merchant 1 sale — isolation failure.');
    report('Merchant 2 login succeeded; Merchant 1 sale is not visible in Merchant 2 history.');
    await merchant1.close(); await admin.close(); await merchant2.close();
    assert.equal(productionAttempts.length, 0, 'Production Supabase requests were attempted and blocked.');
    assert.equal(unexpectedSupabaseAttempts.length, 0, 'Unexpected Supabase requests were blocked: ' + unexpectedSupabaseAttempts.join(' | '));
    assert.equal(errors.length, 0, 'JavaScript errors: ' + errors.join(' | '));
    assert.equal(badResponses.length, 0, 'HTTP errors: ' + badResponses.join(' | '));
    report('JavaScript/page errors: 0; app/Supabase HTTP errors: 0.');
    statuses.sales = 'Passed';
  } catch (e) { fail(e.stack || e.message || String(e)); }
  finally { await context.close(); await browser.close(); writeSummary(); }
  if (statuses.sales !== 'Passed' || failures.length) process.exitCode = 1;
}
main().catch(e => { fail(e.stack || e.message || String(e)); writeSummary(); process.exitCode = 1; });
