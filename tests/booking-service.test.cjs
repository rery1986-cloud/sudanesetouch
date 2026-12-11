"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const servicePath = path.join(root, "assets/js/services/booking-service.js");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const source = fs.readFileSync(servicePath, "utf8");

new vm.Script(source, { filename: "booking-service.js" });
const tag = '<script src="assets/js/services/booking-service.js"></script>';
assert.ok(html.includes(tag), "booking service must be loaded by the app");
assert.ok(html.indexOf(tag) < html.indexOf("<script>"), "booking service must load before app inline code");
assert.match(html, /BookingService\.fetchDashboardBookings/);
assert.match(html, /BookingService\.createBookingOnServer/);
assert.match(html, /BookingService\.persistBookingStatus/);
assert.match(html, /BookingService\.updateBookingStatus/);
assert.doesNotMatch(source, /createClient\s*\(/, "booking service must reuse the shared Supabase client");

const calls = [];
const client = {
  from(table) {
    const state = { table, action: "select", payload: null, columns: null, filters: [], order: null };
    const result = () => {
      calls.push({ ...state, filters: state.filters.slice() });
      if (state.table === "customers" && state.action === "select") return { data: { id: "customer-1" }, error: null };
      if (state.table === "bookings" && state.action === "select") return { data: [{ id: "booking-1", status: "pending" }], error: null };
      if (state.table === "bookings" && state.action === "insert") return { data: { id: "booking-2", booking_number: "B-2", total_amount: 125, currency: "SAR", status: "pending" }, error: null };
      return { data: null, error: null };
    };
    const builder = {
      select(columns) { state.columns = columns; return builder; },
      eq(column, value) { state.filters.push([column, value]); return builder; },
      order(column, options) { state.order = [column, options]; return builder; },
      insert(payload) { state.action = "insert"; state.payload = payload; return builder; },
      update(payload) { state.action = "update"; state.payload = payload; return builder; },
      maybeSingle() { return Promise.resolve(result()); },
      single() { return Promise.resolve(result()); },
      then(resolve, reject) { return Promise.resolve(result()).then(resolve, reject); }
    };
    return builder;
  }
};

const window = {};
const context = { window, globalThis: {} };
vm.createContext(context);
vm.runInContext(source, context, { filename: "booking-service.js" });
const api = window.BookingService;

(async () => {
  const sync = await api.fetchDashboardBookings(client, "auth-1");
  assert.equal(sync.customerId, "customer-1");
  assert.equal(sync.rows[0].id, "booking-1");
  assert.deepEqual(calls[0].filters, [["user_id", "auth-1"]]);
  assert.equal(calls[1].table, "bookings");
  assert.equal(calls[1].order[0], "created_at");
  assert.equal(calls[1].order[1].ascending, false);

  const form = new Map([
    ["booking_date", "2026-12-20"], ["booking_time", "17:30"],
    ["notes", "ملاحظة"], ["location_type", "home"], ["address", "جدة"],
    ["discount_code", " save10 "]
  ]);
  const created = await api.createBookingOnServer(client, { auth_user_id: "auth-1" }, { supabase_id: "offer-1" }, { get: key => form.get(key) });
  assert.equal(created.data.id, "booking-2");
  const insert = calls.find(x => x.table === "bookings" && x.action === "insert");
  assert.equal(insert.payload.customer_id, "customer-1");
  assert.equal(insert.payload.offer_id, "offer-1");
  assert.equal(insert.payload.discount_code, "SAVE10");
  assert.equal(insert.payload.location_type, "home");
  assert.equal(new Date(insert.payload.scheduled_at).toISOString(), insert.payload.scheduled_at);

  const invalid = await api.createBookingOnServer(client, { auth_user_id: "auth-1" }, { supabase_id: "offer-1" }, { get: key => key === "booking_date" ? "not-a-date" : "xx" });
  assert.equal(invalid.reason, "invalid_datetime");
  assert.equal(calls.filter(x => x.table === "bookings" && x.action === "insert").length, 1);

  const persisted = await api.persistBookingStatus(client, { supabase_id: "booking-1", status: "confirmed" });
  assert.equal(persisted.ok, true);
  const update = calls.find(x => x.table === "bookings" && x.action === "update");
  assert.equal(update.payload.status, "confirmed");
  assert.deepEqual(update.filters, [["id", "booking-1"]]);

  const noop = await api.persistBookingStatus(null, { status: "cancelled" });
  assert.equal(noop.ok, true);
  const direct = await api.updateBookingStatus(client, "booking-1", "rejected");
  assert.equal(direct.error, null);
  console.log("PASS: dashboard booking reads preserve customer lookup and descending created_at ordering");
  console.log("PASS: booking creation preserves customer lookup, payload normalization and response contract");
  console.log("PASS: invalid booking date is rejected before a booking insert");
  console.log("PASS: booking status persistence and provider popup status updates use the shared client");
})().catch(error => { console.error(error); process.exitCode = 1; });
