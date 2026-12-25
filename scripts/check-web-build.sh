#!/bin/bash
# Run after `npm run build` in web/ and before deploying it.
# Fails if a secret is in the built web app, or if it points at this machine instead of the live services.
cd "$(dirname "$0")/.." || exit 1
[ -d web/dist ] || { echo "Build the web app first"; exit 1; }
found=0
while IFS='=' read -r name value; do
  case "$name" in GEMINI_API_KEY | E2B_API_KEY | SUPABASE_SECRET_KEY | CLOUDFLARE_API_TOKEN | CLOUDFLARE_ACCOUNT_ID | ANTHROPIC_API_KEY)
    if [ -n "$value" ] && grep -rqF -- "$value" web/dist; then echo "FOUND $name in web/dist"; found=1; fi ;;
  esac
done < <(cat .env .env.local .env.production.local 2>/dev/null)
if grep -rqE 'https?://(localhost|127\.0\.0\.1):(3000|54321)' web/dist; then echo "web/dist points at this machine. Put the live VITE_ values in .env.production.local and build again"; found=1; fi
[ $found = 0 ] && echo "web/dist is ready to deploy"
exit $found
