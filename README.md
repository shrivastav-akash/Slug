# Slug

Describe a web app in plain words. Slug writes it, shows it running while it builds, fixes its own mistakes, lets you go back to earlier versions, and publishes it to a public link.

It's a portfolio project, built to run for $0 a month.

## How it works

```mermaid
flowchart LR
  Browser -->|requests, live stream| API
  Browser -->|iframe| Preview
  API -->|agent loop| Gemini
  API -->|files, checks| Sandbox
  subgraph Sandbox[E2B sandbox]
    Preview[Vite preview]
  end
  API --> DB[(Supabase: Postgres, login, snapshots)]
  API -->|publish| Worker[A Cloudflare Worker per app]
```

- **Agent loop** ([`server/src/agent/`](server/src/agent)): the model asks for typed actions, such as writing files or adding packages. There is no general command tool, and every path and package name is checked first.
- **Turns outlive the page** ([`runner.ts`](server/src/runner.ts)): work runs in the background. A page that reconnects gets the full state first, so nothing is missed or repeated. If the server restarts mid-turn, the files are recovered.
- **Self-repair:** after each reply Slug builds the whole app and collects errors from the preview, then asks the model to fix them, at most three times.
- **Versions** are compressed snapshots named by a hash of their contents. The sandbox is disposable, and is rebuilt from the latest version when needed.
- **Limits that can't be raced:** a database function takes each prompt under a lock, so parallel requests can't overspend.

## Things that went wrong on the way

- The strongest free model allowed 20 requests a day. One prompt needed about 12, so Slug uses a smaller one. Rules written from its actual mistakes then halved that to 6.
- Asked for a login, the model invented a "sync code" that synced nothing. The rule against faking features now travels with every message.
- Tailwind can load JavaScript from a CSS file during a build, which got around the list of files the agent may write. Those directives are now refused.
- Deleting a project also deleted its turns, which would have freed up the shared daily limit.

## Run it

You need Node 24 or later, Docker, and keys for Gemini and E2B.

```sh
cp .env.example .env              # add GEMINI_API_KEY and E2B_API_KEY
npx supabase start                # local database and login
npx supabase status -o env        # values for .env.local, below
(cd server && npm ci && node --env-file=../.env src/build-template.ts)
(cd server && npm run dev)        # http://localhost:3000
(cd web && npm ci && npm run dev) # http://localhost:5173
(cd server && npm run login)      # prints a sign-in link for this machine
```

`.env.local` points Slug at the local database:

| `.env.local` | From `supabase status` |
|---|---|
| `SUPABASE_URL` and `VITE_SUPABASE_URL` | `API_URL` |
| `SUPABASE_SECRET_KEY` | `SECRET_KEY` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | `PUBLISHABLE_KEY` |

Publishing also needs the two `CLOUDFLARE_` values in `.env`.

To put it online, follow [DEPLOY.md](DEPLOY.md).

## Tests

| Command, in `server/` | Needs | Covers |
|---|---|---|
| `npm test` | nothing | agent loop, path rules, model errors |
| `npm run test:api` | local database | access, limits, streaming, recovery, versions, publishing |
| `node --env-file=../.env src/sandbox.check.ts` | E2B | network rules, preview, memory |
| `node --env-file=../.env src/lifecycle.check.ts` | E2B | pause, resume, rebuild |

[`evals/`](evals) holds ten test prompts. All ten build with the current model.
