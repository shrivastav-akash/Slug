# Architecture

_Last updated: 2026-12-26 · claude-opus-5-6 · everything below is built; nothing is deployed_

## Map
```mermaid
flowchart LR
  Web[Web app<br/>Cloudflare Pages] -->|requests and stream| API[API<br/>Render]
  Web -->|login only| Auth[Supabase Auth]
  Web -->|iframe| Preview[Vite dev server]
  API --> Gemini[Gemini API]
  API --> DB[(Supabase Postgres)]
  API --> Files[(Supabase Storage<br/>snapshots)]
  API -->|tools| Sandbox
  subgraph Sandbox[E2B sandbox]
    Preview
  end
  API -->|publish| Live[Published apps<br/>one Worker each]
```

## Parts
| Part | Responsibility | Lives in | Talks to |
|---|---|---|---|
| Web app | Screens, live stream, preview frame | `web/` | API, Supabase Auth, sandbox URL |
| API | Access checks, turns, prompt balance, publishing | `server/` | Everything else |
| Starter app | What every generated app begins as | `template/` | Built into the E2B template |
| Test prompts | Measure quality and requests used | `evals/` | Agent code in `server/` |
| Database changes | Tables and functions | `supabase/migrations/` | Supabase |
| Keep-alive | Wakes the database daily | `keepalive/` | API |

## Data flow
- **Build:** message → take a prompt → agent loop (Gemini, then tools in the sandbox) → checks → snapshot → finish the turn.
- **Preview:** the browser loads the sandbox URL directly. Errors come back through `postMessage`, then the API.
- **Publish:** build in the sandbox → API copies the output → Cloudflare.

## Trust boundaries
- **Trusted:** the API and its environment variables.
- **Untrusted:** the browser, user prompts, everything in a sandbox, build output, preview messages, npm packages.
- Secrets exist only in the API.

## External services
| Service | Used for | Where config and secrets live |
|---|---|---|
| Gemini API | Agent | API environment |
| E2B | Sandboxes | API environment |
| Supabase | Login, data, snapshots | API environment; public values in the web build |
| Cloudflare | Web app, published apps, keep-alive | API environment (publishing token), dashboard |
| Render | API hosting | Render dashboard |

## Where things go
- Limits: one file in `server/`, matching the table in [TRD.md](TRD.md).
- System prompt and rules: `server/`, reviewed like code.
- Tests: beside the code they test.
