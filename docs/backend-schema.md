# Backend schema: Slug

_Last updated: 2026-12-26 · claude-opus-5-6_

## Access model
- The browser uses Supabase for **login only**. All data goes through the API.
- RLS is on for every table with **no client policies**, so browser keys can't read or write anything.
- The API uses the secret key, which bypasses RLS. Every query must therefore filter by the signed-in user.
- Database functions can be run only by the server role.
- Usage is limited by counting prompts, not money. The rules are in [TRD.md](TRD.md).

Every table has `created_at timestamptz not null default now()`.

## Tables

### profiles
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| user_id | uuid | no | | primary key, references `auth.users`, cascade delete |
| prompts_left | int | no | 0 | check `>= 0`; you grant prompts in the Supabase dashboard |
| blocked | boolean | no | false | stops building and publishing |

### projects
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | no | gen_random_uuid() | primary key |
| user_id | uuid | no | | references `profiles`, cascade delete |
| name | text | no | | from the first prompt; editable |
| sandbox_id | text | yes | | null when there is no sandbox |
| current_version_id | uuid | yes | | references `versions` |
| deleting_at | timestamptz | yes | | set first, so a failed cleanup can be retried |

- Index: `(user_id, created_at desc)`

### turns
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | no | gen_random_uuid() | primary key |
| project_id | uuid | yes | | references `projects`, set null on delete, so that deleting a project doesn't lower the daily count |
| kind | text | no | | `chat`, `restore` or `publish` |
| status | text | no | 'running' | `running`, `done`, `stopped`, `failed`, `interrupted` |
| prompts_used | int | no | 0 | 1 for a chat turn; set back to 0 when the prompt is returned |
| error_code | text | yes | | shown as a plain message |
| finished_at | timestamptz | yes | | |

- **Unique index on `project_id` where `status = 'running'`.** This enforces one turn at a time, and covers restore and publish too.

### messages
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | bigint | no | identity | primary key; gives the order |
| project_id | uuid | no | | references `projects`, cascade delete |
| turn_id | uuid | no | | references `turns` |
| role | text | no | | `user` or `assistant` |
| content | jsonb | no | | the exact API steps, including `thought` steps |
| starts_context | boolean | no | false | a summary: the model is sent this row and later ones only |

- Index: `(project_id, id)`
- **Never updated.** Rows are only added, or deleted with the project.

### versions
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | no | gen_random_uuid() | primary key |
| project_id | uuid | no | | references `projects`, cascade delete |
| number | int | no | | unique with `project_id` |
| turn_id | uuid | yes | | references `turns` |
| restored_from | int | yes | | source version number |
| label | text | no | | short summary |
| snapshot_path | text | no | | file in the private `snapshots` bucket, named by a hash of its contents. Versions can share one |
| size_bytes | int | no | | |
| checks_passed | boolean | no | false | |

### publications
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| project_id | uuid | no | | primary key, references `projects`, restrict delete |
| worker_name | text | no | | unique; `slug-` plus the chosen name |
| version_id | uuid | no | | references `versions` |
| url | text | no | | empty while the name is reserved but nothing is live |

- Restricting deletes means a project can't disappear while its app is still live.

### usage_events
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | bigint | no | identity | primary key |
| user_id | uuid | yes | | set null if the user is deleted |
| turn_id | uuid | yes | | set null if the turn is deleted |
| model | text | no | | |
| input_tokens, cached_tokens, thought_tokens, output_tokens | int | no | 0 | one row per model request |

- Rows survive project deletion, so usage totals stay correct.

## Database functions
- **`start_turn(user, project, kind, daily_cap, max_running)`**, in one transaction:
  1. Take one global lock, so two users can't both pass the daily cap.
  2. Check that the user owns the project and isn't blocked.
  3. For a chat turn, check today's prompts (since midnight Pacific) against the cap.
  4. For a chat turn, take one prompt from the balance. Insert the running turn.
- **`create_project(user, name, max)`**: refuses past the project limit.
- **`add_version(...)`**: adds the next numbered version and makes it current, in one step.
- **`finish_turn(turn, status, error, refund)`**: only acts on a running turn. Sets the status, and gives the prompt back if the turn failed, was interrupted or got no model reply. Calling it twice changes nothing.

## Relationships
```mermaid
erDiagram
  PROFILES ||--o{ PROJECTS : owns
  PROJECTS ||--o{ TURNS : runs
  PROJECTS ||--o{ VERSIONS : has
  PROJECTS ||--o| PUBLICATIONS : "published as"
  TURNS ||--o{ MESSAGES : contains
  TURNS ||--o{ USAGE_EVENTS : uses
```

## Clean-up order
- **Delete a project:** set `deleting_at`, delete its Worker and publication, kill the sandbox, delete snapshot files, then delete the row. Any step can be retried.
- **Prune versions:** delete the file first, then the row. Never prune the current or published version.

## Migrations
- SQL files live in `supabase/migrations/`, one per change, and are never edited once applied.
- Test on a local Supabase database before applying to the real one.
- Undo with a new migration. Supabase's free plan doesn't list backups, so export the data before any destructive change.
