"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const index = read("index.html");
const ui = read("assets/js/registration-required-contact.js");
const migration = read("supabase/migrations/20261225080000_registration_contact_completion.sql");

test("registration UI starts with blank country and free-text city", () => {
  assert.match(ui, /country\.value = ""/);
  assert.match(ui, /cityInput\.name = "city"/);
  assert.match(ui, /cityInput\.required = true/);
  assert.match(ui, /cityInput\.placeholder = "اكتب اسم المدينة"/);
  assert.match(ui, /citySelect\.removeAttribute\("name"\)/);
});

test("registration validation reports every missing required field before original submit", () => {
  assert.match(ui, /querySelectorAll\("\[required\]"\)/);
  assert.match(ui, /stopImmediatePropagation\(\)/);
  assert.match(ui, /fieldError\(field, message\)/);
  assert.match(ui, /aria-invalid/);
  assert.match(ui, /aria-describedby/);
  assert.match(ui, /scrollIntoView\(\{ block: "center"/);
  assert.match(ui, /first\.focus\(\{ preventScroll: true \}\)/);
});

test("international phone parsing normalizes Arabic digits and validates E.164 output", () => {
  assert.match(ui, /replace\(\/\[٠-٩۰-۹\]/);
  assert.match(ui, /parsePhoneNumberFromString/);
  assert.match(ui, /parsed\.isValid\(\)/);
  assert.match(ui, /FIXED_LINE/);
});

test("Google completion calls the server and is driven by durable profile state", () => {
  assert.match(index, /registration_contact_required: profile\.registration_contact_required === true/);
  assert.match(index, /if \(appUser\.registration_contact_required\)/);
  assert.match(index, /openGoogleCompletion/);
  assert.match(ui, /supabaseClient\.rpc\("complete_my_registration"/);
  assert.match(migration, /registration_contact_required boolean NOT NULL DEFAULT false/);
  assert.match(migration, /source_value = 'admin_invite'/);
  assert.match(migration, /registration_contact_required = false/);
  assert.doesNotMatch(index, /createdAt > Date\.now\(\) - 2 \* 60 \* 1000/);
});

test("private registration phone is read through owner RPC, not profile SELECT", () => {
  assert.match(index, /rpc\("get_my_private_contact"\)/);
  assert.match(migration, /REVOKE SELECT ON public\.profiles FROM authenticated/);
  assert.match(migration, /a\.attname NOT IN \('phone', 'phone_private'\)/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.get_my_private_contact\(\)/);
  assert.match(migration, /IF NOT private\.is_platform_admin\(\) THEN RAISE EXCEPTION 'not allowed'/);
});

test("new registration phone is not copied into provider, merchant, or chat contact numbers", () => {
  assert.match(migration, /INSERT INTO public\.service_providers[\s\S]*?verification_status\)/);
  assert.match(migration, /INSERT INTO public\.merchants[\s\S]*?verification_status\)/);
  assert.doesNotMatch(migration, /contact_phone, verification_status/);
  assert.match(migration, /THEN CASE WHEN c\.customer_user_id = actor THEN sp\.contact_phone ELSE NULL END/);
});

test("preview deployments use the isolated Supabase test project", () => {
  assert.match(index, /IS_VERCEL_PREVIEW/);
  assert.match(index, /fdizivsvvvszvaqswfpj\.supabase\.co/);
  assert.match(index, /gjoybqpjmiobsoskzlgf\.supabase\.co/);
});
