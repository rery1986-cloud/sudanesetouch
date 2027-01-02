const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = p => fs.readFileSync(path.join(__dirname, "..", p), "utf8");

test("push webhook sends every notification type, with duplicate guard", () => {
  const sql = read("supabase/migrations/20270102000001_push_all_notification_types.sql");
  assert.ok(!sql.includes("kind not in"), "no kind allowlist filter remains");
  assert.ok(sql.includes("tg_table_name = 'merchant_notifications'"), "user notifications pushed");
  assert.ok(sql.includes("tg_table_name = 'admin_notifications'"), "admin notifications pushed");
  assert.ok(sql.includes("interval '60 seconds'"), "identical repeat within 60s not re-pushed");
  assert.ok(!/phone|whatsapp/i.test(sql.replace(/--.*$/gm, "")), "no contact data in payload");
});
