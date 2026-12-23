"use strict";

const SUPABASE_URL = "https://gjoybqpjmiobsoskzlgf.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_mtkJj_XSu4GhwQWUII1YYw_w51HcU_R";
const PRODUCTION_HOSTS = new Set(["www.sudanesetouch.com","sudanesetouch.com"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const richCardsEnabled = require("../assets/js/store-rich-cards-config.js");

function escapeHtml(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, ch =>
    ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[ch]);
}
function requestOrigin(req) {
  const rawHost=String((req.headers&&req.headers.host)||"").toLowerCase();
  if(!rawHost || rawHost.includes("@") || rawHost.includes("/") || rawHost.includes("\\") || rawHost.includes(",")) return null;
  let host;
  try { host=new URL("https://"+rawHost).host.toLowerCase(); } catch (_) { return null; }
  const hostname=host.replace(/:\\d+$/,"");
  if(PRODUCTION_HOSTS.has(hostname)) return "https://"+hostname;
  const preview=String(process.env.VERCEL_URL||"").toLowerCase();
  if(process.env.VERCEL_ENV!=="production" && preview && host===preview) return "https://"+host;
  return null;
}
function send(res,status,body,method,contentType) {
  res.statusCode=status;
  res.setHeader("Content-Type",contentType||"text/html; charset=utf-8");
  res.setHeader("Cache-Control","no-store, no-cache, must-revalidate, max-age=0");
  res.setHeader("Pragma","no-cache");
  res.setHeader("X-Content-Type-Options","nosniff");
  return res.end(method==="HEAD"?"":body);
}
function page(name,image,url,id,origin,enabled) {
  const safeName=escapeHtml(name);
  const safeImage=escapeHtml(image);
  const safeUrl=escapeHtml(url);
  const target=origin+"/#store="+id;
  const safeTarget=escapeHtml(target);
  const fallbackLink=`<a href="${safeTarget}" style="display:inline-block;margin:16px;padding:10px 18px;border-radius:10px;background:#4A332A;color:#FBF7F2;text-decoration:none;font:700 16px Cairo,sans-serif">افتح المتجر</a>`;
  const redirect=`<script>location.replace(${JSON.stringify(target)});</script>`;
  if(!enabled) {
    return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeName}</title><meta name="description" content="${safeName}"></head><body>${fallbackLink}${redirect}</body></html>`;
  }
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeName}</title><meta name="description" content="${safeName}"><meta property="og:type" content="website"><meta property="og:title" content="${safeName}"><meta property="og:description" content="${safeName}"><meta property="og:url" content="${safeUrl}"><meta property="og:image" content="${safeImage}"><meta name="twitter:card" content="summary"><meta name="twitter:title" content="${safeName}"><meta name="twitter:image" content="${safeImage}"></head><body>${fallbackLink}${redirect}</body></html>`;
}
function isBadLogo(value) {
  try {
    const path=new URL(value).pathname;
    return path.endsWith("/logo1797648882600.jpg") || path.endsWith("/logo1797461410354.jpg");
  } catch (_) { return true; }
}
function publicLogo(value) {
  if(typeof value!=="string"||!value.trim()||isBadLogo(value)) return "";
  try {
    const u=new URL(value.trim());
    if(u.protocol!=="https:"||u.username||u.password) return "";
    return u.href;
  } catch (_) { return ""; }
}
module.exports = async function handler(req,res) {
  const method=String(req.method||"").toUpperCase();
  if(method!=="GET"&&method!=="HEAD"){res.setHeader("Allow","GET, HEAD");return send(res,405,"<!doctype html><title>Method Not Allowed</title>",method);}
  const origin=requestOrigin(req);
  if(!origin) return send(res,421,"<!doctype html><title>Misdirected Request</title>",method);
  const id=String((req.query&&req.query.id)||"");
  if(!UUID_RE.test(id)) return send(res,404,"<!doctype html><title>غير موجود</title><p>المتجر غير موجود.</p>",method);
  let response;
  try {
    const endpoint=new URL(SUPABASE_URL+"/rest/v1/merchants");
    endpoint.searchParams.set("select","id,business_name,display_name,avatar_url");
    endpoint.searchParams.set("id","eq."+id);
    endpoint.searchParams.set("verification_status","eq.approved");
    endpoint.searchParams.set("limit","1");
    response=await fetch(endpoint.toString(),{method:"GET",headers:{apikey:SUPABASE_PUBLISHABLE_KEY,Accept:"application/json"},signal:AbortSignal.timeout(7000)});
  } catch (_) { return send(res,503,"<!doctype html><title>تعذّر مؤقت</title>",method); }
  if(!response.ok) return send(res,503,"<!doctype html><title>تعذّر مؤقت</title>",method);
  let rows;
  try { rows=await response.json(); } catch (_) { return send(res,503,"<!doctype html><title>تعذّر مؤقت</title>",method); }
  if(!Array.isArray(rows)||!rows.length||String(rows[0].id).toLowerCase()!==id.toLowerCase()) return send(res,404,"<!doctype html><title>غير موجود</title><p>المتجر غير موجود.</p>",method);
  const store=rows[0];
  const name=String(store.business_name||store.display_name||"متجر سودانيز تاتش").trim().slice(0,120);
  const image=publicLogo(store.avatar_url)||origin+"/api/store-placeholder-card?v=2";
  const url=origin+"/s/"+id;
  return send(res,200,page(name,image,url,id,origin,richCardsEnabled),method);
};
