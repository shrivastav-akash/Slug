# TRD: Slug

_Last updated: 2026-12-26 · claude-opus-5-6_

This doc is the single source for **limits** and **failure modes**. Other docs link here instead of repeating numbers.

## Tech stack
| Layer | Choice | Cost | Why | Alternatives considered |
|---|---|---|---|---|
| Web app | React, Vite, TypeScript, Tailwind on Cloudflare Pages | $0 | Same stack Slug generates; stays up when the API sleeps | Serving it from Render (landing page would sleep too) |
| API | Node, Express, TypeScript on Render free | $0 | Your strength; allows long requests | Workers (poor fit for long agent turns), a paid server |
| Database, auth, files | Supabase free (Postgres, Auth, Storage) | $0 | One service for three needs | MongoDB plus separate auth and storage |
| Model | Gemini 3.5 Flash-Lite with medium thinking, set by `BUILD_MODEL` and `BUILD_THINKING` | $0 on the free tier | Built 10 of 10 test prompts, at about 1 second per reply | Gemini Helium (free, but 20 requests a day), Gemini Neon (paid only), Claude (no free tier) |
| Sandbox | E2B Hobby, 2 vCPU, 2 GiB | $0 until the $100 credit ends | Real Linux; paused sandboxes aren't billed for compute | Daytona, WebContainers |
| Published apps | One static Cloudflare Worker per app on `workers.dev` | $0 | Free URL, own origin per app, single-page routing built in | R2 with a wildcard domain (needs a paid domain) |
| Live updates | Server-Sent Events read with `fetch` | $0 | One-way stream; `fetch` can send the auth header | `EventSource` (can't send headers), WebSockets |

Reasons are recorded in [decisions.md](decisions.md).

## System overview
The browser talks to the API. The API is the only part that holds secrets. It calls Gemini, runs the requested tools inside an E2B sandbox, saves messages and file snapshots to Supabase, and publishes builds to Cloudflare. The browser loads the preview directly from the sandbox URL. Diagram: [architecture.md](architecture.md).

## Agent tools
| Tool | Rules |
|---|---|
| `list_files`, `read_file`, `search_files` | Project folder only; long output is cut with a note |
| `write_files`, `edit_file` | `write_files` takes several files at once, to save requests. `edit_file` needs exactly one match; a miss returns the closest text |
| `delete_file`, `rename_file` | Same path rules as writing |
| `add_packages(names)` | npm registry names only: no URLs, flags or paths. Runs with `--ignore-scripts` |
| `get_errors` | Type check plus a full build, because the type check misses CSS mistakes. Browser errors are added by the check after each turn |

- Tailwind's `@plugin` and `@config` are refused in written files, also with comments inside the name, because they load JavaScript during a build. An npm package's own CSS isn't checked; the sandbox's limits contain that.
- **Writable paths are an allow-list:** `src/**`, `public/**` and `index.html`. Config files run as code during a build, so the agent can't write them.
- Paths are resolved first, then checked, so `..` and symlinks can't escape.
- There is no general shell tool.

## Conversation rules
- Use Gemini's Interactions API with `store: false`. Slug's database holds the history, not Google's conversation storage.
- **Append-only.** Gemini requires its `thought` steps to be sent back exactly as received. Changing earlier steps also loses the cache discount.
- Store each model response exactly as returned, and only once it is complete. Drop half-streamed responses.
- If a turn stops after a `function_call`, append an error `function_result` for it. Never leave one unanswered.
- One response can hold several tool requests. Run them in order and answer all of them.
- Notes such as "the user restored version 2" are appended to the next user message.
- Each user message carries the current file list. File contents come from tools. Neither goes in the system prompt, so the cached prefix stays stable.
- A summary starts a new history. Older rows are kept, and marked by `messages.starts_context` on the row that replaces them.
- When a release changes the system prompt or tools, older chats must still work. Phase 1a tests this with Gemini.

## Limits
| Limit | Value | Reason |
|---|---|---|
| Google project billing | off | Final hard stop: requests fail instead of costing money |
| All users, per day | 30 prompts | Shares the free daily quota; adjust once the quota is known |
| New user balance | 0 prompts | Building is by invitation; you grant prompts, such as 20 |
| Model steps per turn | 25 | Stops loops |
| Turn duration | 10 minutes | Below Render's 15-minute sleep |
| Repair rounds per turn | 3, or fewer if an error repeats. They share the turn's step and time limits | Stops paying for no progress |
| Output per model response | 16,000 tokens | Fits a large file |
| Silence from the model | 60 seconds, then retry | Seen in testing: overloaded models accept a request and never answer |
| Prompt size | 90,000 tokens | Keeps requests small; to be checked against the free per-minute token limit |
| Turns at once, per project | 1 | Prevents conflicting edits |
| Turns at once, all users | 3 | Small server memory |
| Running sandboxes | 8 | E2B Hobby allows 10 |
| Sandbox idle time | 10 minutes, then pause | Saves credit |
| Sandbox run without a pause | Cycle before a turn if past 45 minutes | Hobby's cap is 1 hour |
| Projects per user | 5 | Fits free storage |
| Snapshot size | 10 MB, without `node_modules` or `dist` | Fits free storage |
| Versions kept per project | 20, plus the published one | Fits free storage |
| Published build | 10 MB, 500 files | Small server memory |
| Published apps, all users | 80 | Cloudflare free allows 100 Workers |
| User message | 8,000 characters | Bounds cost |

### How prompts are counted
You approved counting prompts instead of dollars on 2026-12-26.

- A chat turn takes 1 prompt when it starts. Restore and publish take none.
- The prompt is given back if the turn ends as `failed` or `interrupted`, or if the model never replied. That covers a used-up Google quota, overload, a busy sandbox slot and a server restart.
- A turn that reaches a step or time cap, or that the user stops after a reply, still counts.
- The daily count resets at midnight Pacific, the same moment as Gemini's daily quota.
- **Keep billing off** on the Google project. Then a used-up quota stops requests instead of costing money.

## Failure modes
Each row is proved by a check with the same ID in [implementation-plan.md](implementation-plan.md).

### Agent and model
| ID | What breaks | What Slug does | Phase |
|---|---|---|---|
| F1 | Agent loops | Step and time caps end the turn with a clear message | 1a |
| F2 | Interrupted tool request breaks the next message | Append an error result on load | 1a |
| F3 | Rate limit, overload, network failure, or a model that goes silent | Drop a request after 60 silent seconds. Retry with backoff, waiting as long as Google asks, then end the turn and keep the work | 1a |
| F4 | Output cut off at the token limit | Never run a cut-off tool request; tell the model to write smaller pieces | 1a |
| F5 | `edit_file` text doesn't match, or matches twice | Return the closest text or the match count | 1a |
| F6 | Path escape or config edit | Reject and explain | 1a |
| F7 | Prompt changes break old chats | Tested in 1a; fall back to a fresh chat with a file summary | 1a |
| F8 | The free model isn't good enough at building | Compare on 10 prompts, then choose | 1b |
| F9 | User asks for login or a database | Say it isn't supported, offer browser storage, never fake it | 1b |
| F44 | The free daily request quota runs out | Tell it apart from a short rate limit, say when it resets (midnight Pacific), charge nothing | 1a |

### Sandbox and preview
| ID | What breaks | What Slug does | Phase |
|---|---|---|---|
| F10 | Preview returns 403 | Create with `allowPublicTraffic: true` | 2a |
| F11 | Vite rejects the host, or hot reload fails | Set `allowedHosts` for the E2B domain; test the socket | 2a |
| F12 | Other sandbox ports are exposed | `exposeLocalhostPorts: false`; only Vite listens publicly | 2a |
| F13 | Bad package name, or a malicious package | Validate names, block install scripts, allow only the npm registry, keep secrets out | 2a |
| F14 | Dev server crashes | A loop inside the sandbox restarts it within a second or two | 2a |
| F15 | Sandbox times out and is killed | `onTimeout: 'pause'`; extend during a turn or while the tab is visible | 2b |
| F16 | Sandbox is lost, or won't resume | Rebuild from the last snapshot | 2b |
| F17 | Snapshot upload fails | Retry; don't mark the turn finished or kill the sandbox until it's saved | 2b |
| F18 | Every sandbox slot is busy | "Slug is busy" message with retry; no charge | 2b |
| F19 | Sandbox reaches the 1-hour cap mid-turn | Pause and resume before the turn starts | 2b |

### Platform
| ID | What breaks | What Slug does | Phase |
|---|---|---|---|
| F20 | One user reads another's project | Server checks ownership; RLS on with no client policies | 3a |
| F21 | User raises their own balance | Clients have no write access to any table | 3a |
| F22 | Parallel requests overspend | Take the prompt in one atomic database call | 3a |
| F23 | Double-click or two tabs start two turns | Partial unique index allows one running turn | 3b |
| F24 | Refresh or closed tab mid-turn | Turn continues; the page reloads saved messages and rejoins the stream | 3b |
| F25 | Server restarts mid-turn | On boot, mark running turns interrupted, give the prompt back, recover files | 3b |
| F26 | Stop pressed | Abort the model call, save files, finish the turn | 3b |
| F27 | Login expires mid-stream | Refresh the token and reconnect | 3c |
| F28 | API is asleep (about a minute to wake) | "Waking up" state with retries | 3d |
| F29 | Supabase pauses after a quiet week | Daily scheduled Worker makes a few database queries | 3d |
| F30 | Render suspends the free service for heavy outbound traffic | Run the API locally for the demo; the portfolio page stays up | 3d |
| F31 | CORS blocks the API, or a proxy cuts the stream | Allow only the web origin; send a heartbeat every 15 seconds | 3d |

### Repair, versions, publishing
| ID | What breaks | What Slug does | Phase |
|---|---|---|---|
| F32 | `tsc --noEmit` checks nothing | Use `tsc -b` | 4 |
| F33 | No browser tab, so no browser errors | Type check and server log work alone | 4 |
| F34 | Fake or hostile error messages from the preview | Check source window and origin, cap length and number, mark as untrusted. Drop them when files change | 4 |
| F35 | Restore leaves newer files or the wrong packages | Replace the whole project, reinstall if `package.json` changed | 5 |
| F36 | Restore during a turn | Blocked by the same one-turn rule | 5 |
| F37 | Build fails while publishing | Nothing is uploaded; the old site stays live | 6a |
| F38 | Name taken, reserved or invalid | Reserve the name in the database before uploading, so no one can overwrite another app. Reserved list, format check, `slug-` prefix | 6a |
| F39 | Deep links return 404 | Single-page mode on the Worker | 6a |
| F40 | Harmful app is published | `server/src/takedown.ts` deletes the Worker and blocks its owner | 6a |
| F41 | Published-app limit reached | Refuse with a clear message | 6a |
| F45 | Users don't know Google may use free-tier prompts | Notice beside the first prompt box | 3c |
| F42 | Credits run out or the backend is down during a visit | Static portfolio page, recorded builds and example apps still work. Example apps are generated code on Slug's own address, so a header puts each in a sandbox with no access to a visitor's sign-in | 6b |
| F43 | Long chat passes the prompt limit | Above 70,000 tokens, the next message starts from a summary that keeps the requests word for word, up to 40,000 characters together. The turn after a "too long" one always does this. A single turn that grows past the limit stops with a message | 7 |

## Data
Tables and access rules: [backend-schema.md](backend-schema.md). Snapshots are `.tar.gz` files in a private Storage bucket. They hold source files only.

**Snapshots are the source of truth.** The sandbox is a disposable working copy.

## APIs and integrations
| Service | Purpose | Auth |
|---|---|---|
| Gemini Interactions API (`@google/genai`) | Agent | API key, server only |
| E2B SDK (2.67.0 or later; template with envd 0.12.0 or later) | Sandboxes | API key, server only |
| Supabase | Auth, database, files | Publishable key in the browser for login only; secret key on the server |
| Cloudflare Workers API | Publish and unpublish | Token limited to editing Workers, server only |

## Non-functional requirements
- **Performance:** first visible activity within 3 seconds of sending, when the API is awake and the sandbox is running.
- **Security:** no secrets in the sandbox, browser or generated apps. All generated text and code is untrusted.
- **Accessibility:** WCAG AA; details in [ui-ux-brief.md](ui-ux-brief.md).
- **Scale:** about 10 invited users, one API instance. Live streams are held in memory, so a second instance would need shared messaging.

## Environments and deployment
- **Local:** web and API on your machine, using real Supabase and E2B. In phase 1, generated code is only type-checked and built on your machine, never run.
- **Production:** Cloudflare Pages and Render, deployed from `main`. There is no staging.
- **Secrets:** `.env` locally (ignored by git), dashboard settings in production. Names are in `.env.example`.

## Monthly cost
| Item | Free tier | If billing were turned on |
|---|---|---|
| Model, 300 prompts | $0 | about $50 on Helium, about $14 on Flash-Lite |
| Sandboxes, 20 hours | $2.70 from E2B's one-time $100 credit | same |
| Hosting, database, publishing | $0 | $0 |

- Measured on Flash-Lite over the ten test prompts: 6 requests, 56 seconds, 56,000 input tokens (31,000 of them cached) and 11,000 output tokens each, on average. The paid figures are older estimates.
- On the free tier the limit is requests, not money. One prompt can use up to 25 requests, so the daily quota sets how many prompts are possible.
- The E2B credit covers about 750 hours and doesn't renew. With no payment method, the workspace is blocked when it runs out.

## Risks and unknowns
- **Free quota:** Helium allows 20 requests a day. Flash-Lite's daily limit hasn't been hit yet; more than 400 requests worked on 2026-12-26. 30 prompts a day need about 180.
- **Privacy:** Google may use free-tier content to improve its products. Don't enter anything private.
- **Quality:** Flash-Lite builds reliably. It sometimes still adds small features nobody asked for. Whether the apps look and work well has been judged only on a few of them.
- **Overload:** on 2026-12-26 Helium often returned 503 or took 15 to 50 seconds for a small reply. Flash-Lite took about 1 second.
- **Per-minute limit:** the free tier allows 250,000 input tokens a minute on Flash-Lite. Three long turns at once can reach it; they then wait and continue.
- Free plans can change. Each was checked on 2026-12-25.
- Cloudflare's free plan allows 5 scheduled triggers per account. Slug uses one (checked in their docs on 2026-12-26).
