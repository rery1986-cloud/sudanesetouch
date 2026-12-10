"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const servicePath = path.join(root, "assets/js/services/provider-read-service.js");
const serviceSource = fs.readFileSync(servicePath, "utf8");

assert.equal((html.match(/createClient\s*\(/g) || []).length, 1,
  "the application must keep exactly one Supabase client creation");
assert.doesNotMatch(serviceSource, /createClient\s*\(/,
  "service modules must reuse the existing shared client");
const serviceTag = '<script src="assets/js/services/provider-read-service.js"></script>';
assert.ok(html.includes(serviceTag), "provider read service must be loaded");
assert.ok(html.indexOf(serviceTag) < html.indexOf("<script>"),
  "provider read service must load before the main inline application script");
assert.doesNotMatch(
  html,
  /const VISITOR_PROVIDER_COLUMNS\s*=|async function selProv\s*\(|async function selPublishedServices\s*\(/,
  "moved declarations must no longer be duplicated in index.html"
);
assert.match(html, /selProv\(/, "the application must still call selProv");
assert.match(html, /selPublishedServices\(/, "the application must still call selPublishedServices");

const calls = [];
let providerAttempt = 0;
let servicesAttempt = 0;
const client = {
  from(table) {
    return {
      select(columns) {
        calls.push({ table, columns });
        const result = { error: null, data: [{ id: "ok" }] };
        const builder = {
          eq(column, value) {
            calls.push({ eq: [column, value] });
            return builder;
          },
          then(resolve, reject) { return Promise.resolve(result).then(resolve, reject); }
        };
        if (table === "service_providers" && providerAttempt++ === 0) {
          result.error = { message: "permission denied for table service_providers" };
          result.data = null;
        }
        if (table === "service_offers" && servicesAttempt++ === 0) {
          result.error = { message: "permission denied for table service_offers" };
          result.data = null;
        }
        return builder;
      }
    };
  }
};
const context = { supabaseClient: client, console };
vm.createContext(context);
vm.runInContext(serviceSource + `
globalThis.__api = { selProv, selPublishedServices, VISITOR_PROVIDER_COLUMNS, VISITOR_SERVICE_COLUMNS };
`, context, { filename: "provider-read-service.js" });

(async () => {
  const provider = await context.__api.selProv("id, user_id, display_name, bio, service_categories, contact_phone");
  assert.equal(provider.data[0].id, "ok");
  assert.equal(calls.filter(x => x.table === "service_providers").length, 2);
  assert.equal(calls.filter(x => x.table === "service_providers")[1].columns, context.__api.VISITOR_PROVIDER_COLUMNS);

  const services = await context.__api.selPublishedServices();
  assert.equal(services.data[0].id, "ok");
  assert.equal(calls.filter(x => x.table === "service_offers").length, 2);
  assert.equal(calls.filter(x => x.table === "service_offers")[1].columns, context.__api.VISITOR_SERVICE_COLUMNS);
  assert.ok(calls.some(x => Array.isArray(x.eq) && x.eq[0] === "status" && x.eq[1] === "published"));
  console.log("PASS: provider and published-service read fallbacks preserve existing query behavior");
  console.log("PASS: service functions reuse the one shared Supabase client");
})().catch(error => { console.error(error); process.exitCode = 1; });
