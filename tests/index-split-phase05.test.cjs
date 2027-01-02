"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");

test("phase 5: messages moved verbatim to messages.js", () => {
  const index = read("index.html");
  const at = index.indexOf("/assets/js/messages.js?v=20270102-msgname");
  const mainAt = index.indexOf("// 1. EMBEDDED ASSETS");
  assert.ok(at > -1 && at < mainAt, "messages.js before main inline script");
  assert.ok(!index.includes("function renderMessagesPage()"), "renderMessagesPage no longer inline");
  assert.ok(!index.includes("function showChatInbox()"), "showChatInbox no longer inline");
  assert.ok(index.includes("function openWaitlistModal(providerId)"), "following block untouched inline");
  assert.ok(!/messages\.js[^>]*\b(async|defer)\b/.test(index), "synchronous load");
  const messages = read("assets/js/messages.js");
  for (const marker of ["async function renderMessagesPage()", "async function shrinkChatImage(file)", "async function openMsgThread(root, me, cid, title)", "async function showChatInbox()", "my_chat_names", "msgPage"]) {
    assert.ok(messages.includes(marker), marker);
  }
});

test("phase 5: red lines untouched", () => {
  const index = read("index.html");
  for (const marker of ['key: "all"', 'key: "women"', 'key: "men"', 'key: "general"', "providerIsWomenOnly"]) {
    assert.ok(read("assets/js/services.js").includes(marker), marker); // moved in phase 7
  }
  assert.ok(read("assets/js/auth-entry.js").includes('SECTION_MODE = "mandatory"'));
});
