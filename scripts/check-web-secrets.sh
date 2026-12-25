#!/bin/bash
# Fails if any secret from .env appears in the built web app. Run after `npm run build` in web/.
cd "$(dirname "$0")/.." || exit 1
[ -d web/dist ] || { echo "Build the web app first"; exit 1; }
found=0
while IFS='=' read -r name value; do
  case "$name" in GEMINI_API_KEY | E2B_API_KEY | SUPABASE_SECRET_KEY | CLOUDFLARE_API_TOKEN | CLOUDFLARE_ACCOUNT_ID | ANTHROPIC_API_KEY)
    if [ -n "$value" ] && grep -rqF -- "$value" web/dist; then echo "FOUND $name in web/dist"; found=1; fi ;;
  esac
done < <(cat .env .env.local 2>/dev/null)
[ $found = 0 ] && echo "No secrets in web/dist"
exit $found
