'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const html = fs.readFileSync('index.html','utf8');
const js = fs.readFileSync('assets/js/sales-management.js','utf8');
const migration = fs.readFileSync('supabase/migrations/20261218000004_sales_multiline_catalog_reports.sql','utf8');
const buildScript = fs.readFileSync('build-public.sh','utf8');
const tabs = html.match(/const AOV_TABS = \[([\s\S]*?)\];/);
assert.ok(tabs && /\[\"sales\",\s*\"[^\"]*المبيعات/.test(tabs[1]), 'AOV_TABS must include sales');
const visibleStart = html.indexOf('function aovVisibleTabs() {');
const visibleEnd = html.indexOf('function aovAct(', visibleStart);
assert.ok(visibleStart >= 0 && visibleEnd > visibleStart, 'aovVisibleTabs must exist');
const visible = html.slice(visibleStart, visibleEnd);
assert.match(visible, /if \(isFullAdminUser\(\)\) return AOV_TABS;/, 'platform admin must receive all tabs');
assert.match(visible, /MOD_TAB_PERM\[t\[0\]\].*perms\.includes/, 'moderators remain permission-filtered');
assert.doesNotMatch(visible, /sales.*filter|filter.*sales/, 'no sales-specific hide filter');
const renderAt = html.indexOf('async function renderAdmOvInner()');
const renderEnd = html.indexOf('async function loadAdminOverview()', renderAt);
const render = html.slice(renderAt, renderEnd);
assert.match(render, /if \(aovTab === \"sales\"\)/, 'sales tab route exists');
assert.match(render, /if \(!isFullAdminUser\(\)\)/, 'sales renderer retains platform-admin guard');
assert.match(render, /renderAdminSales\(body, supabaseClient\)/, 'sales module is invoked');
assert.ok(html.includes('src="/supabase-runtime-config.js"'), 'runtime config is loaded before the app');
assert.match(html, /IS_OFFICIAL_PRODUCTION_HOST/, 'production Supabase is restricted to the official domain');
assert.ok(html.includes('preview-supabase-not-configured.invalid'), 'unconfigured Preview fails closed instead of reaching production');
assert.ok(buildScript.includes("process.env.VERCEL_ENV === 'preview'"), 'runtime config is generated only for Preview builds');
assert.ok(buildScript.includes('SALES_TEST_SUPABASE_URL'), 'Preview reads the isolated test project URL from environment');
assert.ok(buildScript.includes('SALES_TEST_SUPABASE_ANON_KEY'), 'Preview reads only the test anon key');
assert.ok(buildScript.includes('gjoybqpjmiobsoskzlgf.supabase.co'), 'Preview explicitly blocks the production Supabase host');
assert.ok(buildScript.includes('_site/supabase-runtime-config.js'), 'Vercel static build emits the runtime config file');
const captureStart = migration.indexOf('create function public.record_merchant_sale(');
const captureEnd = migration.indexOf('revoke all on function public.record_merchant_sale', captureStart);
const capture = migration.slice(captureStart, captureEnd);
assert.ok(captureStart >= 0 && captureEnd > captureStart, 'multiline capture function must exist');
assert.match(capture, /'product','manual','pending_confirmation'/, 'manual form sales use source=manual');
assert.match(capture, /'source','manual'/, 'manual source is preserved in the audit log');
assert.doesNotMatch(capture, /whatsapp/i, 'manual form capture is never attributed to WhatsApp');
const loadAt = html.indexOf('async function loadAdminOverview()');
const loadEnd = html.indexOf('let lamsaAudio', loadAt);
const load = html.slice(loadAt, loadEnd);
assert.match(load, /aovVisibleTabs\(\)/, 'admin overview uses visible tab set');
assert.match(load, /await renderAdmOv\(\)/, 'admin overview renders active tab after load');
assert.match(js, /window\.LamsaSalesManagement/, 'production sales module is present');
assert.match(js, /record_merchant_sale/, 'merchant sale capture RPC is present');
assert.match(js, /سجّل عملية بيع يدوياً/, 'merchant sale capture is explicit and manual');
const captureAt = js.indexOf("rpc(client,'record_merchant_sale'");
const submitAt = js.indexOf("form.onsubmit=async e=>");
assert.ok(submitAt >= 0 && captureAt > submitAt, 'sale capture is submitted through the merchant form, not a WhatsApp link click');
assert.doesNotMatch(js, /(?:wa|whatsapp)\.addEventListener\(['"]click['"][\s\S]{0,400}record_merchant_sale/i, 'WhatsApp clicks must not record sales');
assert.match(migration, /source,?\s*status|source.*manual|manual/i, 'manual form sales are attributed as manual');
const migrations = [
  '20261218000000_sales_management.sql',
  '20261218000001_sales_orders_items.sql',
  '20261218000002_sales_capture_review.sql',
  '20261218000003_sales_history_reporting.sql',
  '20261218000004_sales_multiline_catalog_reports.sql',
  '20261219000000_sales_rejected_status.sql'
];
assert.equal(migrations.length, 6, 'all six sales migrations are part of this release');
for (const name of migrations) {
  const source = fs.readFileSync('supabase/migrations/' + name, 'utf8');
  assert.doesNotMatch(source, /\b(?:drop\s+table|truncate\s+|delete\s+from)\b/i, name + ' must not contain destructive row/table removal');
}
assert.match(migration, /source,?\s*status|source.*manual|manual/i, 'manual form sales are attributed as manual');
console.log('PASS: admin sales tab, moderator filter, admin route guard, dashboard loading, manual sale capture and WhatsApp separation.');
