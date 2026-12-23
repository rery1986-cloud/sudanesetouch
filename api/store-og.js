"use strict";

const SUPABASE_URL = "https://gjoybqpjmiobsoskzlgf.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_mtkJj_XSu4GhwQWUII1YYw_w51HcU_R";
const PRODUCTION_SITE = "https://www.sudanesetouch.com";
function siteOrigin() {
  if (process.env.VERCEL_ENV === "production") return PRODUCTION_SITE;
  const host = String(process.env.VERCEL_URL || "");
  if (/^[a-z0-9.-]+\.vercel\.app$/i.test(host)) return "https://" + host;
  return PRODUCTION_SITE;
}
const FALLBACK_IMAGE = PRODUCTION_SITE + "/assets/logo.jpg";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function escapeHtml(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
    return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch];
  });
}
function publicImage(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const u = new URL(value.trim());
    if (u.protocol !== "https:" || u.username || u.password) return "";
    return u.href;
  } catch (_) { return ""; }
}
function send(res, status, body, method) {
  res.statusCode = status;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(method === "HEAD" ? "" : body);
}
function page(title, description, image, url, storeId, site) {
  const t = escapeHtml(title), d = escapeHtml(description), im = escapeHtml(image), u = escapeHtml(url);
  const target = escapeHtml(site + "/#store=" + storeId);
  return "<!doctype html><html lang=\"ar\" dir=\"rtl\"><head><meta charset=\"utf-8\">" +
    "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" +
    "<title>" + t + "</title><meta name=\"description\" content=\"" + d + "\">" +
    "<meta property=\"og:type\" content=\"website\"><meta property=\"og:site_name\" content=\"سودانيز تاتش\">" +
    "<meta property=\"og:title\" content=\"" + t + "\"><meta property=\"og:description\" content=\"" + d + "\">" +
    "<meta property=\"og:image\" content=\"" + im + "\"><meta property=\"og:image:alt\" content=\"شعار " + t + "\">" +
    "<meta property=\"og:url\" content=\"" + u + "\">" +
    "<meta name=\"twitter:card\" content=\"summary\"><meta name=\"twitter:title\" content=\"" + t + "\">" +
    "<meta name=\"twitter:description\" content=\"" + d + "\"><meta name=\"twitter:image\" content=\"" + im + "\">" +
    "</head><body><main><h1>" + t + "</h1><p>" + d + "</p><a href=\"" + target + "\">افتح المتجر</a></main>" +
    "<script>location.replace(" + JSON.stringify(target) + ");</script></body></html>";
}

module.exports = async function handler(req, res) {
  const method = String(req.method || "").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return send(res, 405, "<!doctype html><title>Method Not Allowed</title>", method);
  }
  const id = String((req.query && req.query.id) || "");
  if (!UUID_RE.test(id)) return send(res, 404, "<!doctype html><title>غير موجود</title><p>المتجر غير موجود.</p>", method);

  let response;
  try {
    const endpoint = new URL(SUPABASE_URL + "/rest/v1/merchants");
    endpoint.searchParams.set("select", "id,business_name,display_name,avatar_url,cover_url");
    endpoint.searchParams.set("id", "eq." + id);
    endpoint.searchParams.set("verification_status", "eq.approved");
    endpoint.searchParams.set("limit", "1");
    response = await fetch(endpoint.toString(), {
      method: "GET",
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Accept: "application/json" },
      signal: AbortSignal.timeout(7000)
    });
  } catch (_) {
    return send(res, 503, "<!doctype html><title>تعذّر مؤقت</title><p>تعذّر تحميل المتجر مؤقتاً. حاولي مرة أخرى.</p>", method);
  }
  if (!response.ok) return send(res, 503, "<!doctype html><title>تعذّر مؤقت</title><p>تعذّر تحميل المتجر مؤقتاً. حاولي مرة أخرى.</p>", method);
  let rows;
  try { rows = await response.json(); } catch (_) {
    return send(res, 503, "<!doctype html><title>تعذّر مؤقت</title><p>تعذّر تحميل المتجر مؤقتاً. حاولي مرة أخرى.</p>", method);
  }
  if (!Array.isArray(rows) || !rows.length || String(rows[0].id).toLowerCase() !== id.toLowerCase()) {
    return send(res, 404, "<!doctype html><title>غير موجود</title><p>المتجر غير موجود.</p>", method);
  }
  const store = rows[0];
  const name = String(store.business_name || store.display_name || "متجر سودانيز تاتش").trim().slice(0, 120);
  const image = publicImage(store.avatar_url) || publicImage(store.cover_url) || FALLBACK_IMAGE;
  const site = siteOrigin();
  const url = site + "/s/" + id;
  const description = "تصفّحي منتجات وخدمات " + name + " في سودانيز تاتش.";
  return send(res, 200, page(name, description, image, url, id, site), method);
};
