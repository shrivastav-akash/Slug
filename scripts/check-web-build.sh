#!/bin/bash
# Run after `npm run build` in web/ and before deploying it.
# Fails if a secret is in the built web app, or if it points at this machine instead of the live services.
cd "$(dirname "$0")/.." || exit 1
[ -d web/dist ] || { echo "Build the web app first"; exit 1; }
found=0
# Node reads the files, so that quotes, comments and spaces mean the same here as they do for Slug.
node --input-type=module -e '
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { parseEnv } from "node:util"
const secret = /^(GEMINI_API_KEY|E2B_API_KEY|SUPABASE_SECRET_KEY|CLOUDFLARE_API_TOKEN|CLOUDFLARE_ACCOUNT_ID|ANTHROPIC_API_KEY)$/
const built = readdirSync("web/dist", { recursive: true }).map((name) => `web/dist/${name}`).filter((path) => statSync(path).isFile()).map((path) => readFileSync(path, "utf8")).join("\n")
for (const file of [".env", ".env.local", ".env.production.local"].filter((path) => existsSync(path)))
  for (const [name, value] of Object.entries(parseEnv(readFileSync(file, "utf8"))))
    if (secret.test(name) && value && built.includes(value)) { console.log(`FOUND ${name} in web/dist`); process.exitCode = 1 }
' || found=1
if grep -rqE 'https?://(localhost|127\.0\.0\.1):(3000|54321)' web/dist; then echo "web/dist points at this machine. Put the live VITE_ values in .env.production.local and build again"; found=1; fi
[ $found = 0 ] && echo "web/dist is ready to deploy"
exit $found
