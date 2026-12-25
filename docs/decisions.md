# Decisions

_Newest first. Log the why, not just the what._

All entries below were made on 2026-12-25 by claude-opus-5-6, from your instruction to keep this a portfolio project at almost zero cost. They become final when you approve the implementation plan.

### 2026-12-25 · Slug has its own identity
- Context: the starting idea was "a clone of Lovable".
- Decision: build the same kind of product with an original name, look, copy and prompts.
- Why: it's safer to publish, and original work is stronger in a portfolio.
- Made by: claude-opus-5-6

### 2026-12-25 · Haiku 5.5 first, chosen by test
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

### 2026-12-25 · Credits double as invitations
- Decision: anyone can sign in, but the starting balance is $0 and you grant credit.
- Why: one mechanism covers both access and spending, with no invite system to build.
- Made by: claude-opus-5-6

### 2026-12-25 · Browser never touches the database
- Decision: Supabase in the browser is for login only; the API handles all data.
- Why: one place for access checks, and users can't change their own balance.
- Made by: claude-opus-5-6
