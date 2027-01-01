#!/bin/sh
set -e
rm -rf _site && mkdir _site
cp index.html privacy.html terms.html faq.html contact.html support.html complaints.html sw.js manifest.json apple-touch-icon.png _site/
cp -r assets _site/assets
rm -f _site/assets/js/restaurants.js _site/assets/js/live.js _site/assets/js/home-restaurants-live.js _site/assets/css/sections.css
# Platform banner ad images are stored base64-encoded in the repo
# (assets/ads/*.jpg.b64); decode them into real JPGs for the site.
for f in _site/assets/ads/*.jpg.b64; do
  [ -e "$f" ] || continue
  base64 -d "$f" > "${f%.b64}"
  rm -f "$f"
done
cp robots.txt sitemap.xml _site/

# P3 fail-closed environment injection.
# Production build (VERCEL_ENV=production): no injection; the production
# host uses the explicit production config in index.html.
# Any other build (Preview/development/local): ST_SUPABASE_ENV/URL/
# PUBLISHABLE_KEY must point at a NON-production Supabase, otherwise the
# generated config blocks the connection. A production URL in a
# non-production build fails the build outright.
PROD_REF="gjoybqpjmiobsoskzlgf"
if [ "$VERCEL_ENV" = "production" ]; then
  printf '%s\n' 'window.__ST_SUPABASE_CONFIG__ = null;' > _site/assets/js/supabase-env.js
else
  case "$ST_SUPABASE_URL" in
    *"$PROD_REF"*)
      echo "ERROR: ST_SUPABASE_URL points at production in a non-production build" >&2
      exit 1
      ;;
  esac
  # Only allow a conservative charset in injected values.
  case "$ST_SUPABASE_ENV|$ST_SUPABASE_URL|$ST_SUPABASE_PUBLISHABLE_KEY" in
    *[!A-Za-z0-9_./:\|-]*)
      echo "ERROR: invalid characters in ST_SUPABASE_* build env" >&2
      exit 1
      ;;
  esac
  if [ -n "$ST_SUPABASE_ENV" ] && [ -n "$ST_SUPABASE_URL" ] && [ -n "$ST_SUPABASE_PUBLISHABLE_KEY" ]; then
    printf 'window.__ST_SUPABASE_CONFIG__ = { env: "%s", url: "%s", key: "%s" };\n' \
      "$ST_SUPABASE_ENV" "$ST_SUPABASE_URL" "$ST_SUPABASE_PUBLISHABLE_KEY" \
      > _site/assets/js/supabase-env.js
  else
    printf '%s\n' 'window.__ST_SUPABASE_CONFIG__ = null; /* blocked: no test config */' \
      > _site/assets/js/supabase-env.js
  fi
fi
