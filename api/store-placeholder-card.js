"use strict";

const { Resvg } = require("@resvg/resvg-js");

module.exports = function handler(req, res) {
  const method = String(req.method || "").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    res.statusCode = 405;
    return res.end();
  }

  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630"><rect width="1200" height="630" fill="#FAF7F2"/><circle cx="600" cy="315" r="252" fill="#6D1A36"/></svg>';
  try {
    const png = Buffer.from(new Resvg(svg, { fitTo: { mode: "original" } }).render().asPng());
    res.statusCode = 200;
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Content-Length", String(png.length));
    res.setHeader("Cache-Control", "public, max-age=31536000, s-maxage=31536000, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.end(method === "HEAD" ? undefined : png);
  } catch (_) {
    res.statusCode = 500;
    return res.end();
  }
};
