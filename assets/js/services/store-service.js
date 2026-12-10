/* Store catalog reads; presentation, sorting and filters stay in index.html. */
async function fetchPublicShopCatalog() {
  const [productsResult, merchantsResult] = await Promise.all([
    supabaseClient.from("products").select("id, merchant_id, name, description, category, audience, price, currency, image_url, status").in("status", ["published", "sold"]).order("created_at", { ascending: false }).limit(200),
    supabaseClient.from("merchants").select("id, business_name, display_name, city, district, description, avatar_url, cover_url").eq("verification_status", "approved").order("is_featured", { ascending: false }).order("created_at", { ascending: false }).limit(200)
  ]);
  return { productsResult, merchantsResult };
}
async function fetchHomeShopData() {
  const productsResult = await supabaseClient.from("products").select("id, merchant_id, name, price, currency, image_url, created_at, status, audience").in("status", ["published", "sold"]).order("created_at", { ascending: false }).limit(150);
  if (productsResult.error || !(productsResult.data || []).length) return { productsResult, merchantsResult: { data: [], error: null }, ratings: {} };
  const ids = Array.from(new Set(productsResult.data.map(p => p.merchant_id)));
  const merchantsResult = await supabaseClient.from("merchants").select("id, business_name, display_name, city, is_featured, featured_until, cover_url, avatar_url").in("id", ids);
  let ratings = {};
  try { const ratingResult = await supabaseClient.rpc("stores_rating_summary", { p_merchant_ids: ids }); if (ratingResult.data) ratings = ratingResult.data; } catch (e) {}
  return { productsResult, merchantsResult, ratings };
}
async function fetchHomeBrandsData() {
  const merchantsResult = await supabaseClient.from("merchants").select("id, business_name, display_name, city, district, description, avatar_url, cover_url").eq("verification_status", "approved").order("is_featured", { ascending: false }).order("created_at", { ascending: false }).limit(200);
  let ratings = {};
  if (!merchantsResult.error && merchantsResult.data?.length) {
    try { const ratingResult = await supabaseClient.rpc("stores_rating_summary", { p_merchant_ids: merchantsResult.data.map(m => m.id) }); if (ratingResult.data) ratings = ratingResult.data; } catch (e) {}
  }
  return { merchantsResult, ratings };
}

/* Storefront search and filters; DOM rendering stays in index.html. */
function filterShopProducts(products, options) {
  const { merchantId, category, countryCode, queryTokens, categoryOf, countryCodeOf, normalize, countryNameOf } = options;
  return (products || []).filter(p =>
    (!merchantId || p.merchant_id === merchantId) &&
    (!category || categoryOf(p) === category) &&
    (!countryCode || countryCodeOf(p) === countryCode) &&
    (!(queryTokens || []).length || (hay => queryTokens.every(token => hay.includes(token)))(
      normalize([p.name, p.category, p.description, p.merchantName, p.merchantCity, p.merchantDistrict, countryNameOf(countryCodeOf(p))].join(" "))
    ))
  );
}
