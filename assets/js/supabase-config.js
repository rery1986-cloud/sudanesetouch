"use strict";
/*
 * Fail-closed Supabase environment resolution (P3).
 *
 * Rules:
 * - Production hostnames may ONLY use the explicit production config.
 * - Any other hostname (Vercel Preview, localhost, unknown) may ONLY use an
 *   explicitly injected non-production config (window.__ST_SUPABASE_CONFIG__
 *   in the browser, ST_SUPABASE_* env vars on the server / at build time).
 * - Missing, malformed, or production-pointing config outside production
 *   BLOCKS the connection. There is never a fallback to production.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.STSupabaseConfig = api;
})(typeof window !== "undefined" ? window : null, function () {
  // Exact production domains only, including this project's production
  // Vercel aliases. Preview deployment hostnames (with a deployment hash or
  // a non-main branch) are deliberately absent and remain fail-closed.
  const PRODUCTION_HOSTS = new Set([
    "sudanesetouch.com",
    "www.sudanesetouch.com",
    "sudanesetouch.vercel.app",
    "sudanesetouch-rery1986-2759.vercel.app",
    "sudanesetouch-git-main-rery1986-2759.vercel.app"
  ]);
  const PRODUCTION_REF = "gjoybqpjmiobsoskzlgf";
  const NON_PROD_ENVS = new Set(["preview", "development", "test", "local"]);

  function parseUrl(value) {
    try {
      const u = new URL(String(value || ""));
      if (u.protocol !== "https:" && u.protocol !== "http:") return null;
      if (u.username || u.password) return null;
      return u;
    } catch (_) { return null; }
  }
  function isProductionUrl(value) {
    const u = parseUrl(value);
    return !!u && u.hostname === PRODUCTION_REF + ".supabase.co";
  }
  function isPublishableKey(value) {
    return typeof value === "string" && /^sb_publishable_[A-Za-z0-9_-]+$/.test(value);
  }
  function blocked(reason) { return { ok: false, blocked: true, reason }; }

  /*
   * input: { hostname, injected: {env,url,key}|null, production: {url,key} }
   * returns { ok:true, env, url, key } or { ok:false, blocked:true, reason }
   */
  function resolveSupabaseConfig(input) {
    const hostname = String((input && input.hostname) || "").toLowerCase().replace(/:\d+$/, "");
    const injected = (input && input.injected) || null;
    const production = (input && input.production) || null;

    if (PRODUCTION_HOSTS.has(hostname)) {
      // Production domain: explicit production config only. An injected
      // non-production config here is a misconfiguration -> fail closed.
      if (injected && injected.env && injected.env !== "production") {
        return blocked("non_production_config_on_production_host");
      }
      const cfg = injected && injected.env === "production" ? injected : production;
      if (!cfg || !isProductionUrl(cfg.url) || !isPublishableKey(cfg.key)) {
        return blocked("production_config_missing_or_invalid");
      }
      return { ok: true, env: "production", url: cfg.url, key: cfg.key };
    }

    // Preview / localhost / unknown host: never production.
    if (!injected || !injected.env) return blocked("non_production_config_missing");
    if (injected.env === "production") return blocked("production_config_on_non_production_host");
    if (!NON_PROD_ENVS.has(injected.env)) return blocked("unknown_environment");
    const u = parseUrl(injected.url);
    if (!u) return blocked("non_production_url_invalid");
    if (isProductionUrl(injected.url)) return blocked("production_url_in_non_production");
    if (!isPublishableKey(injected.key)) return blocked("non_production_key_invalid");
    return { ok: true, env: injected.env, url: injected.url, key: injected.key };
  }

  /* Server-side (Vercel functions): env vars + request host. */
  function resolveServerConfig(env, hostname, production) {
    const vercelEnv = String((env && env.VERCEL_ENV) || "");
    const injected = env && (env.ST_SUPABASE_ENV || env.ST_SUPABASE_URL || env.ST_SUPABASE_PUBLISHABLE_KEY)
      ? { env: env.ST_SUPABASE_ENV || "", url: env.ST_SUPABASE_URL || "", key: env.ST_SUPABASE_PUBLISHABLE_KEY || "" }
      : null;
    // A production deployment must also be on a production host to use prod.
    if (vercelEnv === "production" && !PRODUCTION_HOSTS.has(String(hostname || "").toLowerCase())) {
      return blocked("production_deployment_on_non_production_host");
    }
    if (vercelEnv && vercelEnv !== "production" && PRODUCTION_HOSTS.has(String(hostname || "").toLowerCase())) {
      return blocked("non_production_deployment_on_production_host");
    }
    return resolveSupabaseConfig({ hostname, injected, production });
  }

  return { PRODUCTION_HOSTS, PRODUCTION_REF, NON_PROD_ENVS, isProductionUrl, isPublishableKey, resolveSupabaseConfig, resolveServerConfig };
});
