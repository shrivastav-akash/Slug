# Slug - Proj plan

Archive: No
Date: December 25, 2026
Favorite: No

### **Build plan: a Lovable clone you can build solo**

Build the core loop first (prompt, agent writes files, preview updates, errors get fixed, version saved, publish) and copy Lovable’s best early decision: one fixed stack for every generated app. Everything in this section is my recommendation based on the research above.

### **MVP scope**

In: sign-up, projects list, chat per project, one AI agent with tools, a cloud sandbox per project, live preview, automatic error fixing, version history with restore, one-click publish to slug.yourapp.dev, a simple credit counter.

Out for now: visual edits, GitHub sync, custom domains, teams, connectors, mobile apps, a backend for generated apps (add Supabase in phase 4).

### Suggested stack

| Part | Choice | Why |
| --- | --- | --- |
| Builder frontend | React + Vite + Tailwind + shadcn/ui | Same stack you will generate; you already know React |
| Builder backend | Node.js + Express (or Fastify), TypeScript | Your MERN strength; handles streaming and tool execution |
| Platform database | Postgres on Supabase (users, projects, messages, versions) | Free tier, auth included; MongoDB also works if you prefer |
| Auth | Supabase Auth with Google and GitHub sign-in | Saves building login |
| LLM | Anthropic API with native tool use and streaming; a mid-tier model for building, a small model for summaries and titles | Tool calling is now reliable, so skip XML parsing |
| Sandbox | E2B (or Daytona) with a custom template | Real Linux per project, per-second billing, no WebContainer licence question |
| Generated app template | Vite + React + TypeScript + Tailwind + shadcn/ui, `node_modules` pre-installed in the template image | Fast boot, one stack to teach the model |
| Live updates to the UI | Server-Sent Events or WebSockets | Stream tokens and tool progress |
| File storage | Git inside the sandbox + a copy of each version in Supabase Storage or S3 | Rebuild any sandbox from storage |
| Hosting published apps | Cloudflare R2 or Pages (or Netlify’s deploy API) + wildcard DNS | Static files, near-free |
| Payments (later) | Razorpay or Stripe for credit packs | Matches Lovable’s credit model |

### **The agent’s tools**

Start with six and add more only when the model clearly needs them:

- `list_files()` and `read_file(path)`
- `write_file(path, content)` for new or small files
- `edit_file(path, old_text, new_text)` exact-match replace, returning a clear error if old_text is not found
- `run_command(cmd)` limited to `npm install <pkg>` and a few safe commands
- `get_errors()` returning type-check output, the dev server log and browser console errors from the preview

### **Build order**

1. **Week 1, LLM loop in a terminal.** A Node script that sends a prompt plus tools to the API, runs tool calls against a local folder and loops until done. Get “build a todo app” working with full-file writes.
2. **Week 2, sandbox and preview.** Create an E2B template with the Vite starter pre-installed. On project creation, boot a sandbox, start `npm run dev`, and show the sandbox’s port URL in an iframe. Point the tools at the sandbox instead of a local folder.
3. **Week 3, the web app.** Auth, projects table, chat UI that streams the agent’s text and tool steps over SSE, messages saved to the database.
4. **Week 4, self-repair.** After each turn run `tsc --noEmit` and collect console errors (inject a small script into the template’s `index.html` that posts `window.onerror` and failed fetches to the parent window). Feed errors back automatically, capped at 3 rounds.
5. **Week 5, versions.** `git commit` after each turn; store the commit list in the database; “Restore” checks out a commit. Save a file snapshot to storage so an expired sandbox can be rebuilt.
6. **Week 6, publish.** Run `npm run build` in the sandbox, upload `dist/` to R2 or Pages under the project slug, and serve `generatedApp.slug.dev` through a wildcard DNS record.
7. **Week 7, context and cost.** Prompt caching on the system prompt and tool list; send the file tree plus only relevant files; summarise long chats with the small model; count tokens per user and enforce a credit limit.
8. **Week 8, knowledge files.** Every time a generated app breaks the same way, write a short rule (“use only lucide-react icons that exist”) and inject the relevant rules by keyword or embedding match. This is Lovable’s cheapest big win.
9. **Later:** Supabase backend for generated apps (the agent writes migrations and RLS), visual edits with a Vite plugin that tags JSX, GitHub sync, custom domains, payments.

### **Hard parts to expect**

- **Making edits reliable on big files.** Exact-match replace fails when the model misquotes; return the nearest match in the error so it can retry.
- **Keeping the preview alive.** Dev servers crash on bad code; restart them automatically and show a clear state in the UI.
- **Sandbox lifecycle.** Pause or kill idle sandboxes after a few minutes, and restore from git and storage on the next visit, or the bill grows.
- **Context growth.** Large apps blow past what you want to send; pick files carefully and summarise.
- **Security.** Never put your API keys inside the sandbox; the LLM call happens on your server and only tool results go in. Block sandbox access to your internal network.
- **Streaming UX.** Show each tool step (“Editing src/App.tsx”) so a 30-second turn does not feel frozen.

### **Rough monthly cost while building and demoing**

Assuming about 300 prompts a month at around $0.20 each and 20 sandbox-hours: roughly $60 for LLM tokens and under $5 for sandboxes. Supabase, Cloudflare and E2B all have free tiers or starter credits that cover early testing; check each one’s current limits before you rely on them. Using a small model for simple edits and keeping prompt caching on are the two biggest savings.