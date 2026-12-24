"use strict";
const SUPABASE_URL = "https://gjoybqpjmiobsoskzlgf.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_mtkJj_XSu4GhwQWUII1YYw_w51HcU_R";
const PRODUCTION_HOSTS = new Set(["www.sudanesetouch.com","sudanesetouch.com"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function originFor(req) {
  const raw=String(req.headers.host||"").toLowerCase();
  if(!raw||raw.includes("@")||raw.includes("/")||raw.includes("\\")||raw.includes(",")) return "";
  let host; try { host=new URL("https://"+raw).host.toLowerCase(); } catch (_) { return ""; }
  const hostname=host.replace(/:\d+$/,"");
  if(PRODUCTION_HOSTS.has(hostname)) return "https://"+hostname;
  if(process.env.VERCEL_ENV!=="production" && process.env.VERCEL_URL && host===String(process.env.VERCEL_URL).toLowerCase()) return "https://"+host;
  return "";
}
function send(res,status,body,method) {
  res.statusCode=status; res.setHeader("Content-Type","text/html; charset=utf-8");
  res.setHeader("Cache-Control","no-store, no-cache, must-revalidate, max-age=0");
  res.setHeader("X-Content-Type-Options","nosniff"); return res.end(method==="HEAD"?"":body);
}
function safeImage(v) {
  try { const u=new URL(String(v||"")); return u.protocol==="https:"&&!u.username&&!u.password?u.href:""; } catch (_) { return ""; }
}
module.exports = async function handler(req,res) {
  const method=String(req.method||"").toUpperCase();
  if(method!=="GET"&&method!=="HEAD"){res.setHeader("Allow","GET, HEAD");return send(res,405,"",method);}
  const origin=originFor(req), id=String(req.query&&req.query.id||"");
  if(!origin) return send(res,421,"",method);
  if(!UUID_RE.test(id)) return send(res,404,"<!doctype html><title>غير موجود</title>",method);
  let response;
  try {
    const url=new URL(SUPABASE_URL+"/rest/v1/service_providers");
    url.searchParams.set("select","id,display_name,service_categories,city,avatar_url,verification_status,subscription_paused");
    url.searchParams.set("id","eq."+id); url.searchParams.set("verification_status","eq.approved"); url.searchParams.set("is_available","eq.true"); url.searchParams.set("visibility","eq.public");
    url.searchParams.set("limit","1");
    response=await fetch(url.toString(),{headers:{apikey:SUPABASE_PUBLISHABLE_KEY,Authorization:"Bearer "+SUPABASE_PUBLISHABLE_KEY,Accept:"application/json"},signal:AbortSignal.timeout(7000)});
  } catch (_) { return send(res,503,"<!doctype html><title>تعذر مؤقت</title>",method); }
  if(!response.ok) return send(res,503,"<!doctype html><title>تعذر مؤقت</title>",method);
  let rows; try { rows=await response.json(); } catch (_) { return send(res,503,"",method); }
  if(!Array.isArray(rows)||!rows.length||String(rows[0].id).toLowerCase()!==id.toLowerCase()) return send(res,404,"<!doctype html><title>غير موجود</title>",method);
  const p=rows[0]; if(p.subscription_paused===true) return send(res,404,"<!doctype html><title>غير موجود</title>",method);
  const name=String(p.display_name||"مقدمة خدمة سودانيز تاتش").trim().slice(0,120);
  const cats=Array.isArray(p.service_categories)?p.service_categories.join("، "):String(p.service_categories||"");
  const desc=[cats, String(p.city||"").trim()].filter(Boolean).join(" • ").slice(0,180) || "ملف مقدمة خدمة على سودانيز تاتش";
  const image=safeImage(p.avatar_url) || (origin+"/api/provider-placeholder-card?name="+encodeURIComponent(name));
  const canonical=origin+"/p/"+id, target=origin+"/?provider="+encodeURIComponent(id);
  const body='<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(name)+'</title><meta name="description" content="'+esc(desc)+'"><meta property="og:type" content="profile"><meta property="og:title" content="'+esc(name)+'"><meta property="og:description" content="'+esc(desc)+'"><meta property="og:url" content="'+esc(canonical)+'"><meta property="og:image" content="'+esc(image)+'"><meta property="og:image:secure_url" content="'+esc(image)+'"><meta property="og:image:type" content="'+(p.avatar_url?'image/jpeg':'image/png')+'"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="'+esc(name)+'"><meta name="twitter:description" content="'+esc(desc)+'"><meta name="twitter:image" content="'+esc(image)+'"></head><body><main><h1>'+esc(name)+'</h1><p>'+esc(desc)+'</p><a href="'+esc(target)+'">افتحي الملف العام</a></main><script>location.replace('+JSON.stringify(target)+');</script></body></html>';
  return send(res,200,body,method);
};