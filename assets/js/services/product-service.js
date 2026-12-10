/* Merchant product data access; reuses the shared application Supabase client. */
async function fetchMerchantProductDashboard(user) {
  let merchantResult = await supabaseClient.from("merchants").select("id, business_name").eq("user_id", user.auth_user_id).maybeSingle();
  if (!merchantResult.data) merchantResult = await supabaseClient.rpc("ensure_my_merchant", { p_business_name: user.store_name || user.full_name || "", p_city: user.city || "" });
  const merchant = Array.isArray(merchantResult.data) ? merchantResult.data[0] : merchantResult.data;
  if (merchantResult.error || !merchant) return { merchantResult, merchant, error: "تعذر تجهيز حساب التاجر: " + (merchantResult.error ? merchantResult.error.message : "") };
  const [productsResult, profileResult, contactResult] = await Promise.all([
    supabaseClient.from("products").select("id, name, description, category, audience, price, currency, image_url, status, created_at").eq("merchant_id", merchant.id).order("created_at", { ascending: false }).limit(200),
    supabaseClient.from("merchants").select("business_name, description, city, district, avatar_url, cover_url, store_email, social_links, qr_url, verification_status").eq("id", merchant.id).maybeSingle(),
    supabaseClient.rpc("get_merchant_contact", { p_merchant_id: merchant.id })
  ]);
  const rows = productsResult.data || [];
  const moderationResult = rows.length ? await supabaseClient.from("product_moderation_log").select("product_id, decision, reason, note, created_at").in("product_id", rows.map(x => x.id)).order("created_at", { ascending: false }).limit(500) : { data: [], error: null };
  const moderationLatest = {};
  (moderationResult.data || []).forEach(x => { if (!moderationLatest[x.product_id]) moderationLatest[x.product_id] = x; });
  return { merchantResult, merchant, productsResult, profileResult, contactResult, moderationResult, moderationLatest };
}
async function insertMerchantProduct(payload) { return supabaseClient.from("products").insert(payload); }
async function updateProductById(id, payload) { return supabaseClient.from("products").update(payload).eq("id", id); }
async function deleteProductById(id) { return supabaseClient.from("products").delete().eq("id", id); }
async function updateMerchantByUser(userId, payload) { return supabaseClient.from("merchants").update(payload).eq("user_id", userId); }
async function updateProductCategory(id, category) { return updateProductById(id, { category }); }
async function updateProductStatus(id, status) { return updateProductById(id, { status }); }

/* Product detail rating data access; UI rendering stays in product-page.js. */
async function fetchProductRatingSummary(merchantId, productId) {
  try {
    const response = await supabaseClient.rpc("products_rating_summary", { p_merchant_id: merchantId });
    return response && response.data ? response.data[String(productId)] || null : null;
  } catch (error) {
    return null;
  }
}
