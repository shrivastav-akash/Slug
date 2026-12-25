# TRD: Slug

_Last updated: 2026-12-25 · claude-opus-5-6_

This doc is the single source for **limits** and **failure modes**. Other docs link here instead of repeating numbers.

## Tech stack
| Layer | Choice | Cost | Why | Alternatives considered |
|---|---|---|---|---|
| Web app | React, Vite, TypeScript, Tailwind, shadcn/ui on Cloudflare Pages | $0 | Same stack Slug generates; stays up when the API sleeps | Serving it from Render (landing page would sleep too) |
| API | Node, Express, TypeScript on Render free | $0 | Your strength; allows long requests | Workers (poor fit for long agent turns), a paid server |
| Database, auth, files | Supabase free (Postgres, Auth, Storage) | $0 | One service for three needs | MongoDB plus separate auth and storage |
| Model | Claude Haiku 5.5, set by `BUILD_MODEL` | about $4 per 300 prompts | 20x cheaper per token than Sonnet 5.6 | Sonnet 5.6 (about $69 per 300 prompts) |
| Sandbox | E2B Hobby, 2 vCPU, 2 GiB | $0 until the $100 credit ends | Real Linux; paused sandboxes aren't billed for compute | Daytona, WebContainers |
| Published apps | One static Cloudflare Worker per app on `workers.dev` | $0 | Free URL, own origin per app, single-page routing built in | R2 with a wildcard domain (needs a paid domain) |
| Live updates | Server-Sent Events read with `fetch` | $0 | One-way stream; `fetch` can send the auth header | `EventSource` (can't send headers), WebSockets |

Reasons are recorded in [decisions.md](decisions.md).

## System overview
The browser talks to the API. The API is the only part that holds secrets. It calls Claude, runs the requested tools inside an E2B sandbox, saves messages and file snapshots to Supabase, and publishes builds to Cloudflare. The browser loads the preview directly from the sandbox URL. Diagram: [architecture.md](architecture.md).

## Agent tools
| Tool | Rules |
|---|---|
| `list_files`, `read_file`, `search_files` | Project folder only; long output is cut with a note |
| `write_file`, `edit_file` | `edit_file` needs exactly one match; a miss returns the closest text |
| `delete_file`, `rename_file` | Same path rules as writing |
| `add_packages(names)` | npm registry names only: no URLs, flags or paths. Runs with `--ignore-scripts` |
| `get_errors` | Type check, dev server log and browser errors |

- **Writable paths are an allow-list:** `src/**`, `public/**` and `index.html`. Config files run as code during a build, so the agent can't write them.
- Paths are resolved first, then checked, so `..` and symlinks can't escape.
- There is no general shell tool.

## Conversation rules
- **Append-only.** Current Claude models tie thinking blocks to everything before them, and editing earlier messages can cause a 400.
- Store each assistant message exactly as returned, and only once it is complete. Drop half-streamed messages.
- If a turn stops after a tool request, append an error `tool_result` for it. Never leave one unanswered.
- Notes such as "the user restored version 2" are appended to the next user message.
- The file tree and file contents come from tools, not the system prompt, so the cached prefix stays stable.
- When a release changes the system prompt or tools, older chats must still work. Phase 1a tests `prefix_mismatch_behavior` for this.

## Limits
| Limit | Value | Reason |
|---|---|---|
| Claude workspace spend | $5/month, auto-reload off | Final hard stop |
| All users, per day | $0.50 | Stops a bad day using the month |
| One turn | $0.10 | Stops loops (raise it if Sonnet is chosen) |
| New user balance | $0 | Building is by invitation |
| Model steps per turn | 25 | Stops loops |
| Turn duration | 10 minutes | Below Render's 15-minute sleep |
| Repair rounds per turn | 3, or fewer if an error repeats | Stops paying for no progress |
| Output per model response | 16,000 tokens | Fits a large file |
| Prompt size | 90,000 tokens | Haiku costs 5x more above 100,000 |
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

## Failure modes
Each row is proved by a check with the same ID in [implementation-plan.md](implementation-plan.md).

### Agent and model
| ID | What breaks | What Slug does | Phase |
|---|---|---|---|
| F1 | Agent loops or spends too much | Step, time and cost caps end the turn with a clear message | 1a |
| F2 | Interrupted tool request breaks the next message | Append an error result on load | 1a |
| F3 | Rate limit, overload or network failure | Retry with backoff, then end the turn and keep the work | 1a |
| F4 | Output cut off at the token limit | Never run a cut-off tool request; tell the model to write smaller pieces | 1a |
| F5 | `edit_file` text doesn't match, or matches twice | Return the closest text or the match count | 1a |
| F6 | Path escape or config edit | Reject and explain | 1a |
| F7 | Prompt changes break old chats | Setting tested in 1a; fall back to a fresh chat with a file summary | 1a |
| F8 | Haiku isn't good enough at building | Compare on 10 prompts, then choose | 1b |
| F9 | User asks for login or a database | Say it isn't supported, offer browser storage, never fake it | 1b |

### Sandbox and preview
| ID | What breaks | What Slug does | Phase |
|---|---|---|---|
| F10 | Preview returns 403 | Create with `allowPublicTraffic: true` | 2a |
| F11 | Vite rejects the host, or hot reload fails | Set `allowedHosts` for the E2B domain; test the socket | 2a |
| F12 | Other sandbox ports are exposed | `exposeLocalhostPorts: false`; only Vite listens publicly | 2a |
| F13 | Bad package name, or a malicious package | Validate names, block install scripts, allow only the npm registry, keep secrets out | 2a |
| F14 | Dev server crashes | Restart it, show the state, pass the log to the agent | 2a |
| F15 | Sandbox times out and is killed | `onTimeout: 'pause'`; extend during a turn or while the tab is visible | 2b |
| F16 | Sandbox is lost, or won't resume | Try reboot, then rebuild from the last snapshot | 2b |
| F17 | Snapshot upload fails | Retry; don't mark the turn finished or kill the sandbox until it's saved | 2b |
| F18 | Every sandbox slot is busy | "Slug is busy" message with retry; no charge | 2b |
| F19 | Sandbox reaches the 1-hour cap mid-turn | Pause and resume before the turn starts | 2b |

### Platform
| ID | What breaks | What Slug does | Phase |
|---|---|---|---|
| F20 | One user reads another's project | Server checks ownership; RLS on with no client policies | 3a |
| F21 | User raises their own balance | Clients have no write access to any table | 3a |
| F22 | Parallel requests overspend | Reserve cost in one atomic database call | 3a |
| F23 | Double-click or two tabs start two turns | Partial unique index allows one running turn | 3b |
| F24 | Refresh or closed tab mid-turn | Turn continues; the page reloads saved messages and rejoins the stream | 3b |
| F25 | Server restarts mid-turn | On boot, mark running turns interrupted, settle cost, recover files | 3b |
| F26 | Stop pressed | Abort the model call, save files, settle cost | 3b |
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
| F34 | Fake or hostile error messages from the preview | Check source window and origin, cap length, mark as untrusted | 4 |
| F35 | Restore leaves newer files or the wrong packages | Replace the whole project, reinstall if `package.json` changed | 5 |
| F36 | Restore during a turn | Blocked by the same one-turn rule | 5 |
| F37 | Build fails while publishing | Nothing is uploaded; the old site stays live | 6a |
| F38 | Name taken, reserved or invalid | Unique database name, reserved list, format check, `slug-` prefix | 6a |
| F39 | Deep links return 404 | Single-page mode on the Worker | 6a |
| F40 | Harmful app is published | Owner can unpublish it, which deletes the Worker, and block the user | 6a |
| F41 | Published-app limit reached | Refuse with a clear message | 6a |
| F42 | Credits run out or the backend is down during a visit | Static portfolio page and example apps still work | 6b |
| F43 | Long chat passes the prompt limit | Until phase 7, stop with a message; then use the API's compaction | 7 |

## Data
Tables and access rules: [backend-schema.md](backend-schema.md). Snapshots are `.tar.gz` files in a private Storage bucket. They hold source files only.

**Snapshots are the source of truth.** The sandbox is a disposable working copy.

## APIs and integrations
| Service | Purpose | Auth |
|---|---|---|
| Claude Messages API | Agent | API key, server only |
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
Assumes 300 prompts, each with 300,000 cached tokens read, 40,000 written and 10,000 output. Phase 1b replaces this with measurements.

| Item | Haiku 5.5 | Sonnet 5.6 |
|---|---|---|
| Model | about $4 | about $69 |
| Sandboxes, 20 hours | $2.70 from the $100 credit | same |
| Hosting, database, publishing | $0 | $0 |

At $5/month, Sonnet allows only about 20 prompts. The $100 sandbox credit covers about 750 hours and doesn't renew. With no payment method, E2B blocks the workspace when it runs out instead of billing.

## Risks and unknowns
- Haiku 5.5 is positioned for high-volume tasks, not app building. Phase 1b tests it.
- Free plans can change. Each was checked on 2026-12-25.
- Not yet verified:
  - hot reload through E2B
  - 2 GiB being enough for Vite plus the type check
  - 512 MB being enough for the API
  - Cloudflare's free limits on scheduled Workers
