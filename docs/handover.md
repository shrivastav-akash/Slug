# Handover

## Current state

_Rewrite this section each time. Last updated: 2026-12-26 · claude-opus-5-6_

- **State:** every phase is built and works on this machine. **Nothing is online yet**, and nothing has been pushed.
- **Not proven, because it needs the accounts below:** publishing to Cloudflare, Google and GitHub sign-in, the hosted database, and Render (waking up, 5-minute streams, keep-alive).
- **Next step:** the user provides the items below, then follow [DEPLOY.md](../DEPLOY.md) and tick what is left in phases 3d and 6a.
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

## Needed from the user

These are all that stands between the current state and a live site.

- [ ] Set `BUILD_MODEL=gemini-3.5-flash-lite` and add `BUILD_THINKING=medium` in `.env`
- [ ] Free daily request limit for Gemini 3.5 Flash-Lite, from AI Studio (sets the daily cap)
- [ ] Database access for the hosted Supabase project, or paste the migration into its SQL editor (3a, live)
- [ ] `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env` (3c, live)
- [ ] Google sign-in in Supabase; only GitHub and email are on (3c)
- [ ] A new Cloudflare token with **Workers Scripts: Edit** and **Cloudflare Pages: Edit**. The current one is read-only for Workers, and every change returns 403 (3d, 6a)
- [ ] A GitHub repository and an OK to push, because Render deploys from one (3d)
- [ ] Render account (3d)

Keys checked on 2026-12-26: Gemini, E2B, Supabase and Cloudflare all answer.

## Session log

_Newest first. One short entry per session._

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
