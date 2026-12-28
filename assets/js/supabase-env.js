"use strict";
/*
 * Default (committed) environment injection: none.
 * build-public.sh overwrites this file in _site/ from ST_SUPABASE_* build
 * env vars. Without injection, non-production hosts fail closed and never
 * connect to production. Never put a production key for Preview here.
 */
window.__ST_SUPABASE_CONFIG__ = null;
