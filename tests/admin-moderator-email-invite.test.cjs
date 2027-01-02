"use strict";
// دعوة مشرفة بالبريد (المرحلة 1، 2027-01-02): اختبار ثابت على الترحيل
// والواجهة — بلا قاعدة إنتاج وبلا دعوة حقيقية.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const sql = fs.readFileSync(
  path.join(root, "supabase/migrations/20270102000002_moderator_email_invitation.sql"), "utf8");
const index = fs.readFileSync(path.join(root, "index.html"), "utf8");

test("both RPCs exist on the live invitations table, no new table", () => {
  assert.ok(sql.includes("CREATE OR REPLACE FUNCTION public.create_moderator_invitation("));
  assert.ok(sql.includes("CREATE OR REPLACE FUNCTION public.accept_moderator_invitation(p_token text)"));
  assert.ok(sql.includes("public.user_invitations"));
  assert.ok(!/CREATE TABLE/i.test(sql), "لا جدول جديد");
  assert.ok(!/DROP\s+(TABLE|FUNCTION|COLUMN)/i.test(sql), "لا حذف");
});

test("create is super-admin guarded server-side, 72 hours, one active per email", () => {
  assert.ok(sql.includes("private.is_platform_admin()"));
  assert.ok(sql.includes("interval '72 hours'"));
  assert.ok(sql.includes("metadata ->> 'email_invite' = 'true'"));
  assert.ok(sql.includes("SET revoked_at = now(), expires_at = now()"), "الجديدة تلغي السابقة");
  for (const perm of ["manage_ads", "manage_providers", "manage_reports",
                      "manage_merchants", "approve_registrations", "manage_categories"]) {
    assert.ok(sql.includes("'" + perm + "'"), perm + " في قائمة الصلاحيات المسموحة");
  }
});

test("accept requires matching email, single use, not admin/provider/merchant", () => {
  assert.ok(sql.includes("invitation email mismatch"));
  assert.ok(sql.includes("lower(trim(inv.email)) <> caller_email"));
  assert.ok(sql.includes("accepted_at IS NULL AND expires_at > now()"));
  assert.ok(sql.includes("admin accounts cannot use this link"));
  assert.ok(sql.includes("provider and merchant accounts cannot become moderators"));
  assert.ok(sql.includes("extensions.digest(coalesce(p_token, ''), 'sha256')"), "يُقارن الهاش فقط");
});

test("execute granted to authenticated only, revoked from public/anon", () => {
  assert.ok(sql.includes("FROM PUBLIC, anon"));
  assert.ok(sql.includes("TO authenticated"));
  assert.ok(!/GRANT EXECUTE[^;]*\bTO anon\b/.test(sql));
});

test("frontend already calls both RPCs with the migration signatures", () => {
  assert.ok(index.includes('rpc("create_moderator_invitation", { p_email: email, p_full_name: fullName, p_phone_private: phone, p_country: country, p_city: city, p_region: region, p_permissions: perms, p_token_hash: tokenHash })'));
  assert.ok(index.includes('rpc("accept_moderator_invitation", { p_token: token })'));
  assert.ok(index.includes("صلاحيتها 72 ساعة"));
});
