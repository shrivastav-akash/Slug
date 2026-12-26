# Decisions

_Newest first. Log the why, not just the what._

Entries dated 2026-12-25 were made by claude-opus-5-6, from your instruction to keep this a portfolio project at almost zero cost, unless an entry says otherwise. You approved the plan on 2026-12-26.

### 2026-12-26 · Deploy the API by hand
- Context: Render runs the old and new server together for about a minute. The new one marks the old one's builds as interrupted.
- Decision: turn automatic deploys off, and deploy when nobody is building.
- Why: a setting instead of coordination code. Revisit if deploys become frequent.
- Made by: claude-opus-5-6

### 2026-12-26 · The sandbox is dropped whenever its files are in doubt
- Context: a restore can fail or be interrupted after some files were replaced.
- Decision: delete the sandbox and rebuild from the current version, instead of trying to repair it.
- Why: saved versions are the source of truth. A rebuild takes seconds; saving half-replaced files would damage the project.
- Made by: claude-opus-5-6

### 2026-12-26 · Publishing is refused when Cloudflare isn't set up
- Decision: refuse before a name is reserved, and never treat a missing setting as "already offline".
- Why: forgetting a live app is worse than an error message.
- Made by: claude-opus-5-6

### 2026-12-26 · Limits count prompts, not dollars
- Context: Gemini's free tier has a request quota and no price, so dollar caps don't fit.
- Decision: 0 prompts for new users, 30 a day for everyone together, 1 per chat turn. Given back when the failure isn't the user's.
- Why: simple to explain and to enforce in one database call. Token counts are still recorded for each request.
- Made by: user (approved), claude-opus-5-6 (refund rules)

### 2026-12-26 · Rules come from counted failures
- Context: across 19 recorded chats, the common problems were strict type imports, components disagreeing about shared types, extra features, and requests spent on listing files or self-checking.
- Decision: relax the starter's strict import setting, send the file list with each message, let Slug do the checking, and keep one short rule per remaining failure.
- Why: requests per prompt fell from 12 to 6 with the same pass rate. That matters most, because the free tier limits requests.
- Made by: claude-opus-5-6

### 2026-12-26 · Recorded builds are data, not video
- Decision: record a real build's live events, and play them back through the workspace's own chat and version parts. The finished apps are served as static files under `/examples/`.
- Why: always sharp, small, readable by screen readers, and it can't drift from the real design. No published Workers are needed for the page to work.
- Risk handled: the examples are generated code on Slug's address. A `sandbox` header gives each its own origin and blocks outgoing requests. Examples therefore can't use browser storage.
- Made by: claude-opus-5-6

### 2026-12-26 · No component library or router in the web app
- Decision: write the few controls and the three-page routing directly, instead of adding shadcn/ui and a router.
- Why: the design uses about six controls and restyles all of them. Fewer packages to update. Revisit if the app grows past a handful of pages.
- Made by: claude-opus-5-6

### 2026-12-26 · Snapshots are named by a hash of their contents
- Decision: pack files so that the same files always give the same archive, and use its SHA-256 as the file name.
- Why: a turn that changed nothing needs no new version, and restoring an old version needs no new upload. Several versions can share one file, so pruning must check that no other version uses it.
- Made by: claude-opus-5-6

### 2026-12-26 · Flash-Lite, not Helium
- Context: Helium's free tier allows 20 requests a day, and one prompt needs about 10 to 16. It was also overloaded for much of the day.
- Decision: use `gemini-3.5-flash-lite` with medium thinking.
- Why: it is the only free model with enough requests. It answers in about a second. Revisit if Google raises Helium's free limit.
- Result: 10 of 10 test prompts built, above the target of 8.
- Made by: claude-opus-5-6

### 2026-12-26 · The sandbox can reach only the npm registry
- Decision: block all other outgoing traffic, start Vite from the template, and restart it with a shell loop.
- Why: nothing in the sandbox needs the internet, because generated apps call out from the visitor's browser. A malicious package can't send anything away. The loop replaces a supervisor.
- Made by: claude-opus-5-6

### 2026-12-26 · Local database for development
- Context: the Supabase project in `.env` isn't reachable for schema changes from this machine.
- Decision: develop phases 3a to 5 against a local Supabase started with its CLI. Apply the same migration files to the hosted project once access exists.
- Why: real Postgres, login and storage, no risk to live data, and no waiting.
- Made by: claude-opus-5-6

### 2026-12-25 · Gemini free tier instead of Claude
- Context: you're on Claude Pro, which includes no API credits, and you already have a Gemini key.
- Options: Claude Haiku (needs a $5 purchase), Gemini Helium, Gemini 3.5 Flash-Lite, Gemini Neon (paid only).
- Decision: Gemini, chosen by you. Start with `gemini-helium` and compare it with `gemini-3.5-flash-lite` in phase 1b.
- Why: $0 to run. A real tool call worked on both models with your key.
- Trade-offs: a daily quota, and Google may use free-tier content. Revisit if quality or quota gets in the way.
- Model code stays in one file so switching is easy, but there is no multi-provider layer.
- Made by: user (provider), claude-opus-5-6 (model)

### 2026-12-25 · Append-only still applies with Gemini
- Decision: keep the append-only rule below.
- Why: Gemini also requires its thought steps to be returned unchanged.
- Made by: claude-opus-5-6

### 2026-12-25 · Slug has its own identity
- Context: the starting idea was "a clone of Lovable".
- Decision: build the same kind of product with an original name, look, copy and prompts.
- Why: it's safer to publish, and original work is stronger in a portfolio.
- Made by: claude-opus-5-6

### 2026-12-25 · Haiku 5.5 first, chosen by test (replaced by the Gemini entry above)
- Context: the model is the only real running cost.
- Options: Haiku 5.5 (about $4 per 300 prompts), Sonnet 5.6 (about $69).
- Decision: start with Haiku, set by an environment variable, and confirm in phase 1b.
- Why: a large saving if quality holds. Revisit if fewer than 8 of 10 test prompts pass.
- Made by: claude-opus-5-6

### 2026-12-25 · One free Cloudflare Worker per published app
- Options: R2 with a wildcard domain; one shared Worker with apps under paths; one Worker per app.
- Decision: one Worker per app on `workers.dev`.
- Why: no domain to buy. Each app gets its own origin, so apps can't read each other's browser storage, as they could under shared paths. Revisit near 80 apps.
- Made by: claude-opus-5-6

### 2026-12-25 · Web app on Pages, API on Render free
- Options: both on Render; a paid server; the API on Workers.
- Decision: split them.
- Why: Render's free service sleeps after 15 quiet minutes. A separate static site keeps the portfolio page up. It also keeps Slug off the `workers.dev` address used by generated apps.
- Trade-off: about a minute to wake, and Render may suspend heavy outbound use. Fallback: run the API locally.
- Made by: claude-opus-5-6

### 2026-12-25 · Snapshots instead of git in the sandbox
- Context: `Slug.md` planned a git commit per turn plus a storage copy.
- Decision: one compressed file per version, and no git.
- Why: the storage copy is needed anyway to survive sandbox loss. Having one source of truth removes detached HEAD problems and mismatches. Revisit when adding GitHub sync.
- Made by: claude-opus-5-6

### 2026-12-25 · No general command tool
- Context: `Slug.md` planned `run_command` with a safe list.
- Decision: a typed `add_packages` tool, and writes limited to `src/`, `public/` and `index.html`.
- Why: command strings are hard to check safely, and package installs were the only need. Revisit if the agent clearly needs more.
- Made by: claude-opus-5-6

### 2026-12-25 · Append-only conversations
- Context: current Claude models tie thinking blocks to everything before them.
- Decision: never edit or trim stored messages; only add to them.
- Why: editing history can cause request errors, and it breaks prompt caching.
- Made by: claude-opus-5-6

### 2026-12-25 · Public preview links in v1
- Options: public link with a long random address; a login-checking proxy.
- Decision: public.
- Why: a frame can't send E2B's access header, and a proxy must also carry the hot reload connection. Revisit before opening to the public.
- Made by: claude-opus-5-6

### 2026-12-25 · Prompt balance doubles as an invitation
- Decision: anyone can sign in, but the starting balance is 0 and you grant prompts.
- Why: one mechanism covers both access and spending, with no invite system to build.
- Made by: claude-opus-5-6

### 2026-12-25 · Browser never touches the database
- Decision: Supabase in the browser is for login only; the API handles all data.
- Why: one place for access checks, and users can't change their own balance.
- Made by: claude-opus-5-6
