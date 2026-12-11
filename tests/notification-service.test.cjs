"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const source = fs.readFileSync(path.join(root, "assets/js/services/notification-service.js"), "utf8");

new vm.Script(source, { filename: "notification-service.js" });
const scriptTag = '<script src="assets/js/services/notification-service.js"></script>';
assert.ok(html.includes(scriptTag), "notification service must be loaded");
assert.ok(html.indexOf(scriptTag) < html.indexOf("<script>"), "notification service must load before the main inline application script");
assert.match(html, /admNotifUser\(user\) \? showAdminNotifModal/);
assert.match(html, /u\.role === "moderator".*approve_registrations/);
assert.doesNotMatch(html, /\.from\("(?:admin_notifications|merchant_notifications|push_subscriptions)"\)/, "notification table access must be routed through the service");
assert.doesNotMatch(html, /db\.notifications\.push\s*\(/, "local notification creation must use the service");
assert.equal((html.match(/NotificationService\.createLocalNotification\(/g) || []).length, 2, "booking create and status update must each create one local notice");
assert.equal((html.match(/NotificationService\.createLocalNotificationIfMissing\(/g) || []).length, 1, "subscription warning must remain idempotent");
assert.match(html, /NotificationService\.markLocalNotificationsRead\(db, user\.id\)/);
assert.match(html, /NotificationService\.upsertPushSubscription\(supabaseClient/);
assert.match(html, /NotificationService\.deletePushSubscription\(supabaseClient/);

const fixtures = {
  admin_notifications: [
    { id: "a1", read_at: null, title: "Admin", body: "one", created_at: "2026-12-01", ref_user_id: "user-1", kind: "registration" }
  ],
  merchant_notifications: [
    { id: "m1", merchant_user_id: "merchant-A", read_at: null, kind: "welcome", title: "A", body: "A notice", created_at: "2026-12-01" },
    { id: "m2", merchant_user_id: "merchant-B", read_at: null, kind: "welcome", title: "B", body: "B notice", created_at: "2026-12-02" }
  ],
  push_subscriptions: []
};
const calls = [];
function makeClient(options = {}) {
  return {
    from(table) {
      const state = { table, action: "select", payload: null, filters: [], inFilters: [], order: null, limit: null, selectOptions: null };
      const builder = {
        select(columns, opts) { state.columns = columns; state.selectOptions = opts || null; return builder; },
        eq(column, value) { state.filters.push(["eq", column, value]); return builder; },
        is(column, value) { state.filters.push(["is", column, value]); return builder; },
        in(column, values) { state.inFilters.push([column, values]); return builder; },
        order(column, opts) { state.order = [column, opts]; return builder; },
        limit(value) { state.limit = value; return builder; },
        update(payload) { state.action = "update"; state.payload = payload; return builder; },
        upsert(payload, opts) { state.action = "upsert"; state.payload = payload; state.upsertOptions = opts; return builder; },
        delete() { state.action = "delete"; return builder; },
        then(resolve, reject) {
          calls.push(state);
          if (options.fail) return Promise.resolve({ data: null, count: null, error: { message: "offline" } }).then(resolve, reject);
          let rows = (fixtures[table] || []).slice();
          for (const [kind, column, value] of state.filters) {
            rows = rows.filter(row => kind === "eq" ? row[column] === value : (value === null ? row[column] == null : row[column] === value));
          }
          for (const [column, values] of state.inFilters) rows = rows.filter(row => values.includes(row[column]));
          if (state.action === "select") {
            if (state.order) {
              const [key, opts] = state.order;
              rows.sort((a, b) => String(a[key]).localeCompare(String(b[key])) * (opts && opts.ascending === false ? -1 : 1));
            }
            if (state.limit != null) rows = rows.slice(0, state.limit);
            const out = state.selectOptions && state.selectOptions.head
              ? { data: null, count: rows.length, error: null }
              : { data: rows, count: rows.length, error: null };
            return Promise.resolve(out).then(resolve, reject);
          }
          if (state.action === "update") {
            rows.forEach(row => Object.assign(row, state.payload));
            return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
          }
          if (state.action === "delete") {
            fixtures[table] = (fixtures[table] || []).filter(row => !rows.includes(row));
            return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
          }
          if (state.action === "upsert") {
            const old = fixtures[table].find(row => row.endpoint === state.payload.endpoint);
            if (old) Object.assign(old, state.payload);
            else fixtures[table].push({ ...state.payload });
            return Promise.resolve({ data: state.payload, error: null }).then(resolve, reject);
          }
          return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
        }
      };
      return builder;
    }
  };
}

const window = {};
const context = { window, globalThis: {} };
vm.createContext(context);
vm.runInContext(source, context, { filename: "notification-service.js" });
const api = window.NotificationService;

(async () => {
  const client = makeClient();
  const welcome = await api.fetchWelcomeNotifications(client, "merchant-A", ["welcome"]);
  assert.equal(welcome.data.length, 1);
  assert.equal(welcome.data[0].merchant_user_id, "merchant-A");
  assert.ok(calls.at(-1).filters.some(x => x[1] === "merchant_user_id" && x[2] === "merchant-A"));

  const unread = await api.fetchMerchantUnreadCount(client, "merchant-A");
  assert.equal(unread.count, 1);
  const merchantRows = await api.fetchMerchantNotifications(client, "merchant-A", 50);
  assert.equal(merchantRows.data.length, 1);
  assert.equal(merchantRows.data[0].id, "m1");

  await api.markMerchantNotificationRead(client, "merchant-A", "m1", "2026-12-11T10:00:00.000Z");
  assert.equal(fixtures.merchant_notifications[0].read_at, "2026-12-11T10:00:00.000Z");
  assert.equal(fixtures.merchant_notifications[1].read_at, null, "merchant A must not mark merchant B's notice read");
  await api.markAllMerchantNotificationsRead(client, "merchant-A", "2026-12-11T11:00:00.000Z");
  assert.equal(fixtures.merchant_notifications[1].read_at, null, "mark-all must remain scoped to the signed-in merchant");
  await api.markMerchantNotificationsReadByIds(client, "merchant-A", ["m1"], "2026-12-11T12:00:00.000Z");

  const adminUnread = await api.fetchAdminUnreadCount(client);
  assert.equal(adminUnread.count, 1);
  const adminRows = await api.fetchAdminNotifications(client, 50);
  assert.equal(adminRows.data[0].id, "a1");
  await api.markAdminNotificationRead(client, "a1", "2026-12-11T13:00:00.000Z");
  await api.markAllAdminNotificationsRead(client, "2026-12-11T14:00:00.000Z");
  const adminBox = await api.fetchAdminNotificationBox(client, 30);
  assert.equal(adminBox.data.length, 1);

  const push = { endpoint: "https://push.example/sub-1", keys: { p256dh: "p256dh", auth: "auth" } };
  await api.upsertPushSubscription(client, "auth-A", push, "test-agent", "2026-12-11T15:00:00.000Z");
  assert.equal(fixtures.push_subscriptions[0].user_id, "auth-A");
  assert.equal(fixtures.push_subscriptions[0].p256dh, "p256dh");
  await api.deletePushSubscription(client, "auth-A", push.endpoint);
  assert.equal(fixtures.push_subscriptions.length, 0);

  const localDb = { notifications: [
    { id: 1, user_id: 10, title: "Mine", is_read: false },
    { id: 2, user_id: 11, title: "Other", is_read: false }
  ] };
  assert.equal(api.countLocalUnreadNotifications(localDb, 10), 1);
  const mine = api.getLocalNotificationsForUser(localDb, 10);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].id, 1);
  api.createLocalNotification(localDb, { id: 3, user_id: 10, title: "New", is_read: false });
  api.markLocalNotificationsRead(localDb, 10);
  assert.equal(localDb.notifications.find(x => x.id === 1).is_read, true);
  assert.equal(localDb.notifications.find(x => x.id === 2).is_read, false, "local read state must be scoped to the current user");

  const once = api.createLocalNotificationIfMissing(localDb, { id: 4, user_id: 10, sub_key: "sub-7", title: "Renew" });
  const twice = api.createLocalNotificationIfMissing(localDb, { id: 5, user_id: 10, sub_key: "sub-7", title: "Renew" });
  assert.equal(once.created, true);
  assert.equal(twice.created, false);
  assert.equal(localDb.notifications.filter(x => x.sub_key === "sub-7").length, 1, "repeat refreshes must not duplicate subscription notices");

  const failed = await api.fetchMerchantNotifications(makeClient({ fail: true }), "merchant-A", 50);
  assert.equal(failed.error.message, "offline", "network errors must be returned to existing UI error handling");

  console.log("PASS: create, list, unread count, mark-one and mark-all flows use existing notification tables");
  console.log("PASS: merchant notification reads and updates remain scoped to the signed-in merchant");
  console.log("PASS: local notifications are isolated by user and preserve read state");
  console.log("PASS: subscription reminders are idempotent across repeated refreshes");
  console.log("PASS: push subscription upsert/delete preserve user association and existing payload fields");
  console.log("PASS: connection failures are propagated for existing UI handling");
})().catch(error => { console.error(error); process.exitCode = 1; });
