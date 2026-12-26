# Deploying Slug

_Last updated: 2026-12-26 · claude-opus-5-6 · **not done yet; needs the accounts listed in [handover.md](docs/handover.md)**_

Everything here fits the free plans. Skip the payment method wherever it's optional.

## 1. Database (Supabase)
1. Open the project's SQL editor. Paste each file in `supabase/migrations/`, oldest first, and run it once.
   Or, with the database password: `npx supabase db push --db-url "<connection string>"`.
2. **Authentication → Providers:** turn on GitHub and Google. **Turn off Email**, which Slug doesn't use.
3. **Authentication → URL configuration:** set the site URL to the web app's address, and add `<web address>/**` as a redirect.
4. To let someone build: **Table editor → profiles**, and set `prompts_left`. Their row appears after they first sign in.

## 2. Preview template (E2B)
From `server/`: `node --env-file=../.env src/build-template.ts`. Already done for the current key.

## 3. API (Render)
1. The repository is on GitHub. Before each push, check that `git ls-files | grep .env` shows only `.env.example`.
2. In Render: **New → Blueprint**, choose the repository, and type in the secrets it asks for.
3. `WEB_ORIGIN` is the web app's exact address, without a slash at the end.
4. Pushing doesn't deploy. Use **Manual Deploy** when nobody is building, because a deploy interrupts running builds.
5. Open `https://<api>/health`. It should answer `{"ok":true}`.

## 4. Web app (Cloudflare Pages)
1. Put the live `VITE_API_URL`, `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.production.local` (ignored by git). Without it, the build uses the local values from `.env.local`.
2. From `web/`: `npm run build`, then `../scripts/check-web-build.sh`, which refuses a build with a secret or a local address in it.
3. `npx wrangler pages deploy dist --project-name <name>`.

## 5. Daily keep-alive (Cloudflare)
Set `API_URL` in `keepalive/wrangler.jsonc`, then run `npx wrangler deploy` in `keepalive/`.

## Checks after deploying
- [ ] Sign in with GitHub and with Google
- [ ] Build an app, and keep the page open for the whole turn
- [ ] F28: after 20 idle minutes, the site says it is waking up, then works
- [ ] F29: the day after, the database logs show the keep-alive's query
- [ ] F31: a 5-minute turn streams to the end
- [ ] Memory in Render's dashboard stays under 512 MB

## If Render is down: run the API at home (F30)
1. Add the live `SUPABASE_URL` and `SUPABASE_SECRET_KEY` to `.env.production.local`, with `WEB_ORIGIN=http://localhost:5173`, `BUILD_MODEL` and `BUILD_THINKING`.
2. In `server/`: `node --env-file=../.env --env-file=../.env.production.local src/index.ts`.
3. In `web/`: run `npm run dev` with `VITE_API_URL=http://localhost:3000` and the live `VITE_SUPABASE_*` values.
4. Suspend the Render service first. Two APIs on one database would mark each other's turns as interrupted.

## Undoing a deploy
- **API:** Render → the service → Events → Rollback.
- **Web app:** Pages → Deployments → an older one → Rollback.
- **Database:** write a new migration that reverses the change. Export the data first, because the free plan has no backups.
