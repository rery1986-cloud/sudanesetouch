"use strict";
const fs = require("fs");
const path = require("path");
const {resolveServerConfig,PRODUCTION_HOSTS}=require("../assets/js/supabase-config.js");
const PRODUCTION_CONFIG={url:"https://gjoybqpjmiobsoskzlgf.supabase.co",key:"sb_publishable_mtkJj_XSu4GhwQWUII1YYw_w51HcU_R"};
const UUID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// All official production hosts (incl. Vercel aliases), same list as the
// fail-closed environment guard; preview hosts stay rejected.
const HOSTS=PRODUCTION_HOSTS;
const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function originFor(req){const h=String(req.headers.host||"").toLowerCase();try{const u=new URL("https://"+h);if(HOSTS.has(u.hostname))return u.origin;const v=String(process.env.VERCEL_URL||"").toLowerCase();if(process.env.VERCEL_ENV!=="production"&&v&&u.host===v)return u.origin;}catch(_){}return null;}
function setMeta(html,selector,tag,attrs,value){const re=new RegExp("<"+tag+"\\b(?=[^>]*"+selector+")[^>]*>","i");const safe=esc(value);if(re.test(html))return html.replace(re, m=>m.replace(/content="[^"]*"/i,'content="'+safe+'"').replace(/content='[^']*'/i,'content="'+safe+'"'));return html.replace("</head>",'<'+tag+' '+selector+' content="'+safe+'"></head>');}
module.exports=async function(req,res){
 const method=String(req.method||"GET").toUpperCase();if(method!=="GET"&&method!=="HEAD"){res.setHeader("Allow","GET, HEAD");res.statusCode=405;return res.end();}
 const origin=originFor(req),id=String(req.query&&req.query.id||"");if(!origin||!UUID_RE.test(id)){res.statusCode=404;return res.end("Not found");}
 const cfg=resolveServerConfig(process.env,new URL(origin).hostname,PRODUCTION_CONFIG);if(!cfg.ok){res.statusCode=503;res.setHeader("Cache-Control","no-store");return res.end("Environment not configured");}
 try{
  const u=new URL(cfg.url+"/rest/v1/service_providers");u.searchParams.set("select","id,display_name,service_categories,city,avatar_url,verification_status,subscription_paused");u.searchParams.set("id","eq."+id);u.searchParams.set("verification_status","eq.approved");u.searchParams.set("subscription_paused","eq.false");u.searchParams.set("limit","1");
  const rr=await fetch(u,{headers:{apikey:cfg.key,Accept:"application/json"},signal:AbortSignal.timeout(7000)});if(!rr.ok)throw new Error("provider lookup failed");const rows=await rr.json();if(!Array.isArray(rows)||!rows.length||String(rows[0].id).toLowerCase()!==id.toLowerCase()){res.statusCode=404;return res.end("Not found");}
  const p=rows[0],name=String(p.display_name||"مقدمة خدمات سودانيز تاتش").trim().slice(0,120),cats=Array.isArray(p.service_categories)?p.service_categories.filter(Boolean).slice(0,2).join("، "):String(p.service_categories||"").slice(0,80),city=String(p.city||"").slice(0,80),desc=[cats,city].filter(Boolean).join(" · ")||"ملف مقدمة خدمات على سودانيز تاتش";
  let image="";try{const x=new URL(String(p.avatar_url||""));if(x.protocol==="https:"&&!x.username&&!x.password)image=x.href;}catch(_){}
  if(!image)image=origin+"/api/provider-placeholder-card?name="+encodeURIComponent(name);
  const pageUrl=origin+"/p/"+id;
  const shellPath=path.join(process.cwd(),"index.html");let html=fs.readFileSync(shellPath,"utf8");
  html=html.replace(/<head\b[^>]*>/i,m=>m+'\n<base href="/">');
  html=html.replace(/<title>[^<]*<\/title>/i,"<title>"+esc(name)+" | سودانيز تاتش</title>");
  html=setMeta(html,'property="og:title"',"meta",'property="og:title"',name);
  html=setMeta(html,'property="og:description"',"meta",'property="og:description"',desc);
  html=setMeta(html,'property="og:url"',"meta",'property="og:url"',pageUrl);
  html=setMeta(html,'property="og:image"',"meta",'property="og:image"',image);
  html=setMeta(html,'name="description"',"meta",'name="description"',desc);
  html=setMeta(html,'name="twitter:title"',"meta",'name="twitter:title"',name);
  html=setMeta(html,'name="twitter:description"',"meta",'name="twitter:description"',desc);
  html=setMeta(html,'name="twitter:image"',"meta",'name="twitter:image"',image);
  html=html.replace(/<link\b(?=[^>]*rel="canonical")[^>]*>/i,'<link rel="canonical" href="'+esc(pageUrl)+'">');
  html=html.replace("</head>",'<script>window.__PROVIDER_PUBLIC_ID='+JSON.stringify(id)+'</script></head>');
  res.statusCode=200;res.setHeader("Content-Type","text/html; charset=utf-8");res.setHeader("Cache-Control","public, s-maxage=300, stale-while-revalidate=600");res.setHeader("X-Content-Type-Options","nosniff");return res.end(method==="HEAD"?undefined:html);
 }catch(e){res.statusCode=503;res.setHeader("Cache-Control","no-store");return res.end("Temporarily unavailable");}
};