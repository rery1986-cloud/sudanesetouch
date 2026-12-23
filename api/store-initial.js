"use strict";

const path = require("path");
const { Resvg } = require("@resvg/resvg-js");

const FONT_DIR = path.join(process.cwd(), "node_modules", "@fontsource", "cairo", "files");
const FONT_FILES = [
  path.join(FONT_DIR, "cairo-arabic-700-normal.woff2"),
  path.join(FONT_DIR, "cairo-latin-700-normal.woff2")
];

const FONT_OPTIONS = Object.freeze({
  fontFiles: FONT_FILES,
  loadSystemFonts: false,
  defaultFontFamily: "Cairo"
});

function escapeXml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&apos;"
  })[char]);
}

function makeSvg(letter) {
  const safeLetter = escapeXml(letter.normalize("NFC"));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
    <circle cx="128" cy="128" r="122" fill="#FAF7F2"/>
    <text x="128" y="130" text-anchor="middle" dominant-baseline="central"
      direction="rtl" unicode-bidi="plaintext"
      font-family="Cairo" font-size="142" font-weight="700"
      fill="#6D1A36">${safeLetter}</text>
  </svg>`;
}

function makePng(letter) {
  const svg = makeSvg(letter);
  return new Resvg(svg, {
    fitTo: { mode: "original" },
    font: FONT_OPTIONS
  }).render().asPng();
}

module.exports = function handler(req, res) {
  const method = String(req.method || "").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    res.statusCode = 405;
    return res.end();
  }

  const raw = String((req.query && req.query.letter) || "").trim();
  const firstCharacter = Array.from(raw.normalize("NFC"))[0] || "م";
  const letter = /^[a-z]$/i.test(firstCharacter) ? firstCharacter.toUpperCase() : firstCharacter;

  let png;
  try {
    png = makePng(letter);
  } catch (error) {
    console.error("store-initial render failed:", error && error.message ? error.message : "unknown error");
    res.statusCode = 500;
    return res.end("Image rendering failed");
  }

  res.statusCode = 200;
  res.setHeader("Content-Type", "image/png");
  res.setHeader("Content-Length", String(png.length));
  res.setHeader("Cache-Control", "public, max-age=300, s-maxage=300");
  res.setHeader("X-Content-Type-Options", "nosniff");
  return res.end(method === "HEAD" ? undefined : png);
};
