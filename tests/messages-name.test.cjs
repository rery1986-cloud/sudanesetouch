const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = p => fs.readFileSync(path.join(__dirname, "..", p), "utf8");

test("messages list names every conversation, admin sees both parties", () => {
  const messages = read("assets/js/messages.js");
  const index = read("index.html");
  assert.ok(messages.includes("adminChatNameMap"), "admin name fallback helper exists");
  assert.ok(messages.includes('rpc("admin_list_conversations"'), "uses server-guarded admin RPC");
  assert.ok(messages.includes("customer_name") && messages.includes("provider_name"), "shows both parties");
  assert.ok(!messages.includes(': "محادثة")'), "no bare generic conversation label");
  assert.ok(messages.includes("محادثة بدون اسم ظاهر"), "clear fallback label");
  assert.ok(index.includes("/assets/js/messages.js?v=20270102-msgname"), "cache-busted messages.js");
});
