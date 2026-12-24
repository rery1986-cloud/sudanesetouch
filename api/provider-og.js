"use strict";

const SUPABASE_URL = "https://gjoybqpjmiobsoskzlgf.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_mtkJj_XSu4GhwQWUII1YYw_w51HcU_R";
const PRODUCTION_HOSTS = new Set(["www.sudanesetouch.com", "sudanesetouch.com"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function escapeHtml(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, ch =>
    ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[ch]);
}
function requestOrigin(req) {
  const rawHost = String((req.headers && req.headers.host) || "").toLowerCase();
  if (!rawHost || rawHost.includes("@") || rawHost.includes("/") || rawHost.includes("\\") || rawHost.includes(",")) return null;
  let host;
  try { host = new URL("https://" + rawHost).host.toLowerCase(); } catch (_) { return null; }
  const hostname = host.replace(/:\d+$/, "");
  if (PRODUCTION_HOSTS.has(hostname)) return "https://" + hostname;
  const preview = String(process.env.VERCEL_URL || "").toLowerCase();
  if (process.env.VERCEL_ENV !== "production" && preview && host === preview) return "https://" + host;
  return null;
}
function send(res, status, body, method) {
  res.statusCode = status;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("X-Content-Type-Options", "nosniff");
  return res.end(method === "HEAD" ? "" : body);
}
function safeImage(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const u = new URL(value.trim());
    if (u.protocol !== "https:" || u.username || u.password || /\/assets\/hero\.jpg$/i.test(u.pathname)) return "";
    return u.href;
  } catch (_) { return ""; }
}
function page(provider, image, url, origin) {
  const name = escapeHtml(provider.name);
  const description = escapeHtml(provider.description);
  const safeImageUrl = escapeHtml(image);
  const safeUrl = escapeHtml(url);
  const target = origin + "/#provider=" + encodeURIComponent(provider.id);
  const safeTarget = escapeHtml(target);
  const redirect = "<script>location.replace(" + JSON.stringify(target) + ");</script>";
  return '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<title>' + name + '</title><meta name="description" content="' + description + '">'
    + '<link rel="canonical" href="' + safeUrl + '">'
    + '<meta property="og:type" content="profile"><meta property="og:title" content="' + name + '">'
    + '<meta property="og:description" content="' + description + '"><meta property="og:url" content="' + safeUrl + '">'
    + '<meta property="og:image" content="' + safeImageUrl + '"><meta property="og:image:alt" content="' + name + '">'
    + '<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="' + name + '">'
    + '<meta name="twitter:description" content="' + description + '"><meta name="twitter:image" content="' + safeImageUrl + '">'
    + '</head><body><a href="' + safeTarget + '">افتحي ملف مقدمة الخدمة</a>' + redirect + '</body></html>';
}
module.exports = async function handler(req, res) {
  const method = String(req.method || "").toUpperCase();
  if (method !== "GET" && method !== "HEAD") { res.setHeader("Allow", "GET, HEAD"); return send(res, 405, "<!doctype html><title>Method Not Allowed</title>", method); }
  const origin = requestOrigin(req);
  if (!origin) return send(res, 421, "<!doctype html><title>Misdirected Request</title>", method);
  const id = String((req.query && req.query.id) || "");
  if (!UUID_RE.test(id)) return send(res, 404, "<!doctype html><title>غير موجود</title><p>ملف مقدمة الخدمة غير موجود.</p>", method);
  let response;
  try {
    const endpoint = new URL(SUPABASE_URL + "/rest/v1/service_providers");
    endpoint.searchParams.set("select", "id,display_name,service_categories,city,avatar_url,verification_status,subscription_paused");
    endpoint.searchParams.set("id", "eq." + id);
    endpoint.searchParams.set("verification_status", "eq.approved");
    endpoint.searchParams.set("subscription_paused", "eq.false");
    endpoint.searchParams.set("limit", "1");
    response = await fetch(endpoint.toString(), { method: "GET", headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Accept: "application/json" }, signal: AbortSignal.timeout(7000) });
  } catch (_) { return send(res, 503, "<!doctype html><title>تعذّر مؤقت</title>", method); }
  if (!response.ok) return send(res, 503, "<!doctype html><title>تعذّر مؤقت</title>", method);
  let rows;
  try { rows = await response.json(); } catch (_) { return send(res, 503, "<!doctype html><title>تعذّر مؤقت</title>", method); }
  if (!Array.isArray(rows) || !rows.length || String(rows[0].id).toLowerCase() !== id.toLowerCase()) return send(res, 404, "<!doctype html><title>غير موجود</title><p>ملف مقدمة الخدمة غير موجود.</p>", method);
  const row = rows[0];
  const name = String(row.display_name || "مقدمة خدمة في سودانيز تاتش").trim().slice(0, 120);
  const categories = Array.isArray(row.service_categories) ? row.service_categories : [];
  const category = categories.map(x => String(x || "").trim()).filter(Boolean).slice(0, 2).join("، ");
  const city = String(row.city || "").trim();
  const description = [category, city].filter(Boolean).join(" · ").slice(0, 180) || "ملف مقدمة خدمة في سودانيز تاتش";
  const image = safeImage(row.avatar_url) || origin + "/api/provider-placeholder-card?name=" + encodeURIComponent(name);
  const url = origin + "/p/" + id;
  return send(res, 200, page({ id, name, description }, image, url, origin), method);
};
