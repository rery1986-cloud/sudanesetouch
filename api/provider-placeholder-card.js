"use strict";
const { Resvg } = require("@resvg/resvg-js");
function xml(v){return String(v||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]));}
module.exports = function handler(req,res) {
  const method=String(req.method||"").toUpperCase();
  if(method!=="GET"&&method!=="HEAD"){res.setHeader("Allow","GET, HEAD");res.statusCode=405;return res.end();}
  const name=String(req.query&&req.query.name||"مقدمة الخدمة").trim().slice(0,48)||"مقدمة الخدمة";
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630"><rect width="1200" height="630" fill="#FAF7F2"/><circle cx="600" cy="270" r="172" fill="#6D1A36"/><text x="600" y="505" text-anchor="middle" font-family="Arial, sans-serif" font-size="54" font-weight="700" fill="#4A332A">'+xml(name)+'</text><text x="600" y="565" text-anchor="middle" font-family="Arial, sans-serif" font-size="25" fill="#735447">سودانيز تاتش</text></svg>';
  try {
    const png=Buffer.from(new Resvg(svg,{fitTo:{mode:"original"}}).render().asPng());
    res.statusCode=200;res.setHeader("Content-Type","image/png");res.setHeader("Content-Length",String(png.length));
    res.setHeader("Cache-Control","public, max-age=300, s-maxage=300");res.setHeader("X-Content-Type-Options","nosniff");
    return res.end(method==="HEAD"?undefined:png);
  } catch(_){res.statusCode=500;return res.end();}
};