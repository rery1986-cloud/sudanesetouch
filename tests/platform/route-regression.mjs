import assert from "node:assert/strict";
import fs from "node:fs";

const html = fs.readFileSync("index.html", "utf8");
const tables = new Set([...html.matchAll(/supabaseClient\.from\(["']([^"']+)["']\)/g)].map(match => match[1]));
const rpcs = new Set([...html.matchAll(/supabaseClient\.rpc\(["']([^"']+)["']/g)].map(match => match[1]));
const functions = new Set([...html.matchAll(/(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g)].map(match => match[1]));
let passed = 0;
const check = (name, fn) => { fn(); console.log("PASS " + (++passed) + " — " + name); };
const hasTable = name => assert.ok(tables.has(name), "missing Supabase table path: " + name);
const hasRpc = name => assert.ok(rpcs.has(name), "missing Supabase RPC path: " + name);
const hasFunction = name => assert.ok(functions.has(name), "missing application function: " + name);

check("email/password signup, sign-in, sign-out, and profile activation are wired", () => {
  assert.match(html, /supabaseClient\.auth\.signUp\s*\(/);
  assert.match(html, /function\s+signInPublicUser\s*\(/);
  assert.match(html, /supabaseClient\.auth\.signInWithPassword\s*\(/);
  assert.match(html, /supabaseClient\.auth\.signOut\s*\(/);
  assert.match(html, /async function activateSupabaseUser\s*\(/);
  assert.match(html, /terms_accepted:\s*false/, "signup must not pre-mark legal consent before the consent gate");
});
check("draft legal documents do not block signup or collect pretend consent", () => {
  assert.doesNotMatch(html, /name=["']accept_terms["']/);
  assert.doesNotMatch(html, /name=["']accept_merchant_terms["']/);
  assert.match(html, /مسودات للمراجعة فقط، وليست جاهزة للموافقة/);
  assert.match(html, /لا يُطلب منك قبول مسودة عند إنشاء الحساب/);
  assert.match(html, /terms_accepted:\\s*false/);
});
check("client, merchant, provider, admin, and moderator role paths remain present", () => {
  for (const role of ["client", "provider", "merchant"]) assert.match(html, new RegExp('<option\\s+value="' + role + '">'));
  assert.match(html, /role:\s*"admin"/);
  assert.match(html, /role\s*===\s*"moderator"/);
  assert.match(html, /moderator/);
});
check("store and product reads include image fields", () => {
  hasTable("merchants"); hasTable("products");
  assert.match(html, /image_url/);
  assert.match(html, /function\s+loadMyProducts\s*\(/);
  assert.match(html, /function\s+merchantTile\s*\(/);
});
check("service provider/offers and booking paths remain connected", () => {
  hasTable("service_providers"); hasTable("service_offers"); hasTable("bookings");
  hasFunction("createBookingOnServer");
  hasFunction("persistBookingUpdateToSupabase");
  hasFunction("renderClientBookingsView");
  hasRpc("provider_open_booking_requests");
});
check("messages and conversations use their backend paths", () => {
  hasTable("messages"); hasTable("conversations");
  hasFunction("renderMessagesPage");
  hasRpc("start_conversation");
  hasRpc("mark_conversation_read");
});
check("complaint submission and administration paths remain connected", () => {
  hasRpc("submit_complaint");
  hasRpc("admin_list_complaints");
  hasRpc("admin_set_complaint_status");
  hasFunction("renderAdmComplaints");
});
check("merchant contact and WhatsApp deep links remain available", () => {
  hasFunction("showMerchantContact");
  hasFunction("waNumber");
  assert.match(html, /https:\/\/wa\.me\//);
  assert.match(html, /whatsapp/);
});
check("no shopping-cart or online-checkout feature was introduced in this PR scope", () => {
  assert.ok(!/create table\s+(?:public\.)?(?:shopping_cart|cart_items)\b/i.test(html));
  assert.ok(!/function\s+(?:addToCart|checkoutCart)\s*\(/i.test(html));
});

console.log("PLATFORM_STATIC_ROUTE_REGRESSION_TOTAL=" + passed);
console.log("PLATFORM_STATIC_ROUTE_REGRESSION_FAILED=0");
console.log("NOTE — this is a source-wiring regression audit, not a live database or full browser workflow test.");
