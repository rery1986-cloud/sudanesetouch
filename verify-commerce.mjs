#!/usr/bin/env node
// Sudanese Touch — commerce-readiness static verification (no dependencies).
//
// Reads the final intended state of the commerce layer and asserts the
// wiring, the dormant payment gateway, and that the existing privacy /
// WhatsApp purchase flows were not disturbed:
//
//   index.html
//   assets/js/commerce.js
//   supabase/migrations/20261228000002_commerce_readiness.sql
//   supabase/functions/payment-webhook/index.ts
//
// Usage: node verify-commerce.mjs   (from anywhere; paths are resolved
// relative to this file, i.e. the repo root)
// Prints PASS/FAIL per check and exits 1 if any check fails.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));

const FILES = {
  index: "index.html",
  commerce: "assets/js/commerce.js",
  migration: "supabase/migrations/20261228000002_commerce_readiness.sql",
  webhook: "supabase/functions/payment-webhook/index.ts",
};

function read(relPath) {
  const absPath = join(root, relPath);
  if (!existsSync(absPath)) return null;
  return readFileSync(absPath, "utf8");
}

const index = read(FILES.index);
const commerce = read(FILES.commerce);
const migration = read(FILES.migration);
const webhook = read(FILES.webhook);

// Missing files fail their dependent checks instead of crashing.
const indexText = index ?? "";
const commerceText = commerce ?? "";
const migrationText = migration ?? "";
const webhookText = webhook ?? "";
const frontendText = `${indexText}\n${commerceText}`;

const checks = [];
function check(name, ok, detail = "") {
  checks.push({ name, ok: Boolean(ok), detail });
}

// --- Files present ---------------------------------------------------------
check(`file exists: ${FILES.index}`, index !== null);
check(`file exists: ${FILES.commerce}`, commerce !== null);
check(`file exists: ${FILES.migration}`, migration !== null);
check(`file exists: ${FILES.webhook}`, webhook !== null);

// --- Cart / checkout wiring ------------------------------------------------
// The cart button must no longer be only a «السلة قريباً» placeholder:
// either that text is gone, or commerce.js intercepts the cart button.
check(
  "cart button is not only 'السلة قريباً' (removed or commerce.js intercepts cartBtn)",
  index !== null && (!indexText.includes("السلة قريباً") || commerceText.includes("cartBtn")),
);
check("data-add-cart present in index.html", indexText.includes("data-add-cart"));
check(
  "commerce.js loaded in index.html",
  /assets\/js\/commerce\.js/.test(indexText),
);

// Commerce RPCs referenced from the frontend (commerce.js / index.html).
for (const rpc of [
  "checkout_create",
  "cart_add",
  "my_commerce_orders",
  "merchant_shipment_action",
  "get_order_invoice",
]) {
  check(`frontend references ${rpc}`, frontendText.includes(rpc));
}

// --- Migration: tables -----------------------------------------------------
for (const table of [
  "cart_items",
  "invoices",
  "shipments",
  "payments",
  "payment_events",
  "merchant_ledger",
]) {
  check(
    `migration creates table ${table}`,
    new RegExp(
      `create\\s+table\\s+(?:if\\s+not\\s+exists\\s+)?(?:public\\.)?${table}\\b`,
      "i",
    ).test(migrationText),
  );
}

// --- Migration: functions and dormant gateway ------------------------------
check("migration defines checkout_create", migrationText.includes("checkout_create"));
check(
  "migration defines apply_gateway_payment",
  migrationText.includes("apply_gateway_payment"),
);
check(
  "migration seeds gateway_enabled = false (gateway dormant)",
  /gateway_enabled[^;]{0,120}?\bfalse\b/is.test(migrationText),
);
check(
  "migration contains gateway rejection (gateway disabled/not enabled)",
  /(gateway_not_enabled|gateway_disabled|payment_gateway_disabled|gateway[^;]{0,80}not\s+enabled|بوابة الدفع|الدفع الإلكتروني غير)/i
    .test(migrationText),
);
check(
  "migration revokes privileges from anon",
  /revoke[^;]*\banon\b/i.test(migrationText),
  `${(migrationText.match(/revoke[^;]*\banon\b/gi) ?? []).length} revoke-from-anon statement(s)`,
);
check(
  "apply_gateway_payment granted to service_role",
  /grant\s+execute\s+on\s+function\s+[^;]*apply_gateway_payment[^;]*\bservice_role\b/is
    .test(migrationText),
);
check(
  "commission defaults to 0",
  /commission\w*\s+[^;]{0,80}?default\s+0(?:\.0+)?\b/i.test(migrationText) ||
    /['"]commission\w*['"]\s*,\s*0(?:\.0+)?\b/i.test(migrationText),
);

// --- Payment webhook: dormant, no card data --------------------------------
check(
  "webhook rejects while unconfigured (gateway_not_configured)",
  webhookText.includes("gateway_not_configured"),
);
check(
  "webhook gated on PAYMENT_WEBHOOK_SECRET and PAYMENT_PROVIDER",
  webhookText.includes("PAYMENT_WEBHOOK_SECRET") &&
    webhookText.includes("PAYMENT_PROVIDER"),
);
check(
  "no card fields (pan/cvv/card_number) in commerce.js or webhook",
  commerce !== null &&
    webhook !== null &&
    !/\b(?:pan|cvv|card_number)\b/i.test(commerceText) &&
    !/\b(?:pan|cvv|card_number)\b/i.test(webhookText),
);

// --- Existing flows untouched ----------------------------------------------
// Women's privacy: the three audience tabs must still be present.
for (const tab of ["خدمات نسائية", "خدمات رجالية", "خدمات عامة"]) {
  check(`index.html still contains tab «${tab}»`, indexText.includes(tab));
}
check(
  "WhatsApp purchase panel title «أكمل الشراء عبر واتساب» still present",
  frontendText.includes("أكمل الشراء عبر واتساب"),
);

// --- Report ------------------------------------------------------------------
let failures = 0;
for (const { name, ok, detail } of checks) {
  if (!ok) failures += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` (${detail})` : ""}`);
}
console.log(
  `\n${checks.length - failures}/${checks.length} checks passed` +
    (failures ? ` — ${failures} FAILED` : ""),
);

if (failures > 0) process.exit(1);
