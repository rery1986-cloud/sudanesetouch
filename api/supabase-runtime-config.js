'use strict';

// Preview-only Supabase configuration. Never return the production project's URL or key.
module.exports = function supabaseRuntimeConfig(req, res) {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');

  const empty = 'window.__SUDANESE_TOUCH_PREVIEW_SUPABASE__ = null;';
  if (process.env.VERCEL_ENV !== 'preview') {
    res.statusCode = 200;
    res.end(empty);
    return;
  }

  const url = String(process.env.SALES_TEST_SUPABASE_URL || '').trim();
  const anonKey = String(process.env.SALES_TEST_SUPABASE_ANON_KEY || '').trim();
  let parsed;
  try {
    parsed = new URL(url);
  } catch (_) {
    res.statusCode = 200;
    res.end(empty);
    return;
  }

  if (
    parsed.protocol !== 'https:' ||
    !/^[a-z0-9-]+\.supabase\.co$/i.test(parsed.hostname) ||
    parsed.hostname === 'gjoybqpjmiobsoskzlgf.supabase.co' ||
    !anonKey
  ) {
    res.statusCode = 200;
    res.end(empty);
    return;
  }

  res.statusCode = 200;
  res.end('window.__SUDANESE_TOUCH_PREVIEW_SUPABASE__ = ' + JSON.stringify({ url, anonKey }) + ';');
};
