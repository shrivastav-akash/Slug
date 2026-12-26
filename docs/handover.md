# Handover

## Current state

_Rewrite this section each time. Last updated: 2026-12-26 · claude-opus-5-6_

- **State:** every phase is built and works on this machine. The code is on GitHub (`origin`, a public repository). **Nothing is online yet.**
- **Not proven, because it needs the steps below:** publishing to Cloudflare, Google and GitHub sign-in, the hosted database, and Render (waking up, 5-minute streams, keep-alive).
- **Next step:** the user works through "What you need to do", then tick what is left in phases 3d and 6a.
- **Run it locally:** start Docker, run `npx supabase start`, then `npm run dev` in both `server/` and `web/`, and open http://localhost:5173. `.env.local` holds the local database settings and overrides `.env`.
- **Tests:** in `server/`, `npm test` (no services), `npm run test:api` (local database), and the `*.check.ts` files (real E2B and Gemini, run by hand).
- After changing `template/`, run `node --env-file=../.env src/build-template.ts` in `server/`.
- **How to work:** build every phase in order without stopping, update docs, then one commit and tag per phase. Push only when the user says so.
- **Gotchas:**
  - `.env` still names a Claude model. `.env.local` overrides it for local runs.
  - `supabase migration new` waits for input. Add `< /dev/null`.
  - Google reports a used-up daily quota as `too_many_requests`; only the text says "per day".
  - The connected Supabase tool is signed in to a **different account**. Never run migrations through it: it only shows unrelated projects.
  - E2B kills sandboxes after 5 minutes by default, and new E2B projects make previews private.
  - `tsc --noEmit` checks nothing in Vite's starter. Use `tsc -b`.
  - Gemini's `thought` steps must be sent back unchanged.
  - Gemini's daily quota is per project, not per key, and resets at midnight Pacific.
  - `npm run test:api` marks every running turn in the local database as interrupted. Don't run it during a local build.
  - Its leftover rows count towards the local daily limit. Clear them with `delete from turns where project_id is null`.
  - A pattern such as `pkill -f vite` can match the shell that runs it. See `STOP_VITE` in `server/src/sandbox.ts`.
  - `docs/` is in `.gitignore`, but files from the first commit are still tracked. New docs need `git add -f`.
  - `Slug.md` is the original idea, now in `docs/`. Where it differs, the other docs win.

## What you need to do

In this order. Details for each are in [DEPLOY.md](../DEPLOY.md). Checked against your accounts on 2026-12-26.

**1. Settings in `.env`** (Claude may not edit this file)
- [ ] `BUILD_MODEL=gemini-3.5-flash-lite` (it still names a Claude model, so the API won't start with `.env` alone)
- [ ] Add `BUILD_THINKING=medium`
- [ ] Remove `ANTHROPIC_API_KEY`; nothing uses it

**2. Database (Supabase)**
- [ ] Run the three files in `supabase/migrations/`, oldest first, in the SQL editor. The hosted project has no tables yet
- [ ] Turn on Google sign-in, which needs a Google OAuth client. GitHub is already on
- [ ] Turn **off** Email sign-in. It is on, and Slug doesn't use it

**3. Cloudflare**
- [ ] Make a new token with **Workers Scripts: Edit** and **Cloudflare Pages: Edit**. The current one gets 403. Until then, leave `CLOUDFLARE_API_TOKEN` empty when running Slug: a refused upload keeps its reserved name, and that project can't be deleted

**4. API (Render)** (automatic deploys are off, so later updates need **Manual Deploy**, when nobody is building)
- [ ] Create the account, choose **New → Blueprint**, pick the GitHub repository, and enter the secrets
- [ ] Set `WEB_ORIGIN` to the web app's exact address, without a slash at the end

**5. Web app (Cloudflare Pages)**
- [ ] Create `.env.production.local` with the live `VITE_API_URL`, `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`
- [ ] Build, run `scripts/check-web-build.sh`, then deploy
- [ ] In Supabase, set the site URL and redirect URL to the web app's address

**6. Daily keep-alive**
- [ ] Put the Render address in `keepalive/wrangler.jsonc`, then deploy it

**7. After it is online**
- [ ] Sign in once, then set your own `prompts_left` in the `profiles` table
- [ ] Go through "Checks after deploying" in DEPLOY.md
- [ ] Publish a real app, and refresh a deep link in it (F39)

**8. Decisions**
- [ ] OK to stop giving a prompt back when the model already replied and files were kept? Today someone with a prompt could use failed turns to build for free. `constraints.md` protects these limits. Decide before inviting anyone
- [ ] OK to change the login check in `store.ts`, so that a short Supabase outage isn't shown as "Your sign-in has expired"? `constraints.md` protects it
- [ ] Your commits show your personal email on the public repository. To hide it in future commits, turn on **Keep my email addresses private** in GitHub and use the noreply address in git. Hiding it in old commits means rewriting the history
- [ ] Read `constraints.md`, edit it, and remove the "Proposed" note
- [ ] Look up the free daily request limit for Flash-Lite in AI Studio. The cap of 30 prompts a day needs about 180 requests
- [ ] Look at the ten test apps by eye. "Pass" only means that they build

## Session log

_Newest first. One short entry per session._

### 2026-12-26 · claude-opus-5-6 (review)

- What changed: reviewed the whole project twice, fixed 36 bugs, and pushed to GitHub. See [the trail](bugs/2026-12-26-full-review.md).
- Why: user asked for a review, fixes, and a list of manual steps.
- Left unfinished: the manual steps above.

### 2026-12-26 · claude-opus-5-6

- What changed: plan approved, then phases 1a to 8 built and tested, one commit and tag each.
- Why: user asked for the whole project without stopping between phases.
- Left unfinished: going online (3d) and trying real publishing (6a). Both need accounts and permissions.

### 2026-12-25 · claude-opus-5-6 (second entry)

- What changed: moved the plan from Claude to Gemini's free tier and recorded the user's answers.
- Why: user's decision; Claude Pro has no API credits.
- Left unfinished: approval of the new limits and the plan.

### 2026-12-25 · claude-opus-5-6

- What changed: reviewed `Slug.md`, checked vendor limits, wrote all docs, started the repository.
- Why: to settle risks and cost before writing code.
- Left unfinished: plan approval and account setup.
