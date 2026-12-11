"use strict";

/* Booking data access only. UI, permissions, validation messages and local state remain in index.html. */
(function (root) {
  async function fetchDashboardBookings(client, authUserId) {
    const customerResult = await client.from("customers")
      .select("id").eq("user_id", authUserId).maybeSingle();
    const bookingsResult = await client.from("bookings")
      .select("id, booking_number, customer_id, provider_id, offer_id, scheduled_at, status, customer_notes, total_amount, currency, location_type, address, created_at")
      .order("created_at", { ascending: false });
    return {
      customerResult: customerResult,
      customerId: customerResult && customerResult.data ? customerResult.data.id || null : null,
      bookingsResult: bookingsResult,
      rows: bookingsResult && Array.isArray(bookingsResult.data) ? bookingsResult.data : [],
      error: bookingsResult ? bookingsResult.error || null : null
    };
  }

  async function createBookingOnServer(client, user, service, formData) {
    if (!client || !user || !user.auth_user_id) {
      return { data: null, error: null, reason: "not_authenticated" };
    }
    let customer = await client.from("customers").select("id")
      .eq("user_id", user.auth_user_id).maybeSingle();
    if (!customer.data || !customer.data.id) {
      customer = await client.from("customers").insert({ user_id: user.auth_user_id })
        .select("id").maybeSingle();
    }
    if (customer.error || !customer.data || !customer.data.id) {
      return { data: null, error: customer.error || null, reason: "customer_unavailable" };
    }
    const when = new Date(String(formData.get("booking_date")) + "T" + String(formData.get("booking_time")));
    if (isNaN(when.getTime())) return { data: null, error: null, reason: "invalid_datetime" };
    const result = await client.from("bookings").insert({
      customer_id: customer.data.id,
      offer_id: service.supabase_id,
      scheduled_at: when.toISOString(),
      customer_notes: String(formData.get("notes") || ""),
      location_type: formData.get("location_type"),
      address: String(formData.get("address") || ""),
      discount_code: String(formData.get("discount_code") || "").trim().toUpperCase() || null
    }).select("id, booking_number, total_amount, currency, status").single();
    return { data: result.data || null, error: result.error || null, reason: result.error ? "booking_insert_failed" : null };
  }

  async function persistBookingStatus(client, booking) {
    if (!client || !booking || !booking.supabase_id) return { ok: true, error: null };
    const result = await client.from("bookings").update({ status: booking.status }).eq("id", booking.supabase_id);
    return { ok: !result.error, error: result.error || null };
  }

  async function updateBookingStatus(client, bookingId, status) {
    return await client.from("bookings").update({ status: status }).eq("id", bookingId);
  }

  root.BookingService = {
    fetchDashboardBookings: fetchDashboardBookings,
    createBookingOnServer: createBookingOnServer,
    persistBookingStatus: persistBookingStatus,
    updateBookingStatus: updateBookingStatus
  };
})(typeof window !== "undefined" ? window : globalThis);
