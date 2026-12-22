#!/bin/sh
set -e
rm -rf _site && mkdir _site
cp index.html privacy.html terms.html sw.js manifest.json apple-touch-icon.png _site/
cp -r assets _site/assets
cp robots.txt sitemap.xml _site/

# Generate a Preview-only Supabase config at build time. Production remains pinned to the official domain in index.html.
node <<'NODE'
const fs = require('node:fs');
const url = String(process.env.SALES_TEST_SUPABASE_URL || '').trim();
const anonKey = String(process.env.SALES_TEST_SUPABASE_ANON_KEY || '').trim();
let config = null;
if (process.env.VERCEL_ENV === 'preview') {
  try {
    const parsed = new URL(url);
    if (
      parsed.protocol === 'https:' &&
      parsed.hostname.endsWith('.supabase.co') &&
      parsed.hostname !== 'gjoybqpjmiobsoskzlgf.supabase.co' &&
      parsed.pathname === '/' &&
      anonKey
    ) {
      config = { url, anonKey };
    }
  } catch (_) {
    config = null;
  }
}
fs.writeFileSync(
  '_site/supabase-runtime-config.js',
  'window.__SUDANESE_TOUCH_PREVIEW_SUPABASE__ = ' + JSON.stringify(config) + ';' + String.fromCharCode(10),
  { mode: 0o644 }
);
NODE
