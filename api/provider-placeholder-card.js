"use strict";

const { Resvg } = require("@resvg/resvg-js");

function escapeXml(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, ch =>
    ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"})[ch]);
}
module.exports = function handler(req, res) {
  const method = String(req.method || "").toUpperCase();
  if (method !== "GET" && method !== "HEAD") { res.setHeader("Allow", "GET, HEAD"); res.statusCode = 405; return res.end(); }
  const name = String((req.query && req.query.name) || "مقدمة خدمة").trim().slice(0, 48) || "مقدمة خدمة";
  const safeName = escapeXml(name);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">'
    + '<rect width="1200" height="630" fill="#FBF7F2"/>'
    + '<circle cx="600" cy="250" r="155" fill="#6D1A36"/>'
    + '<circle cx="600" cy="250" r="170" fill="none" stroke="#C89D54" stroke-width="5"/>'
    + '<text x="600" y="475" text-anchor="middle" direction="rtl" unicode-bidi="plaintext" font-family="Cairo, Noto Sans Arabic, sans-serif" font-size="54" font-weight="700" fill="#4A332A">' + safeName + '</text>'
    + '<text x="600" y="535" text-anchor="middle" font-family="sans-serif" font-size="25" fill="#735447">سودانيز تاتش</text>'
    + '</svg>';
  try {
    const png = Buffer.from(new Resvg(svg, { fitTo: { mode: "original" } }).render().asPng());
    res.statusCode = 200;
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Content-Length", String(png.length));
    res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=3600");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.end(method === "HEAD" ? undefined : png);
  } catch (_) { res.statusCode = 500; return res.end(); }
};
