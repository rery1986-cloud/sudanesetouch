/* Read-only provider/service query helpers.
 * The application creates its single Supabase client in index.html.
 * Keep these global function names for existing callers.
 */
const VISITOR_PROVIDER_COLUMNS = "id, user_id, display_name, bio, service_categories, city, district, is_available, average_rating, avatar_url, verification_status, subscription_paused, created_at";
const VISITOR_SERVICE_COLUMNS = "id, provider_id, title, description, category, price, currency, duration_minutes, image_url, discount_percent, ends_at, status, audience";

async function selProv(cols) {
  let r = await supabaseClient.from("service_providers").select(cols);
  if (r.error && /permission denied/i.test(r.error.message || "")) {
    r = await supabaseClient.from("service_providers").select(VISITOR_PROVIDER_COLUMNS);
  }
  return r;
}

async function selPublishedServices() {
  let r = await supabaseClient.from("service_offers").select("*").eq("status", "published");
  if (r.error && /permission denied/i.test(r.error.message || "")) {
    r = await supabaseClient.from("service_offers").select(VISITOR_SERVICE_COLUMNS).eq("status", "published");
  }
  return r;
}
