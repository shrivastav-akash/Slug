# Implementation plan: Slug

_Last updated: 2026-12-25 · claude-opus-5-6_

- Each part is small enough to review in one sitting and ends in something that runs.
- `F` numbers are the failure modes in [TRD.md](TRD.md). A part is done when its checks pass.
- Each part gets its own commit and tag (such as `phase-1a`). **Default rollback:** revert that part's commit. Extra undo steps are listed where needed.

## Phase 0: Docs and setup
- Goal: agreed docs and a clean repository.
- Test checklist:
  - [x] Planning and living docs written
  - [x] Git started; `.env` ignored
  - [ ] You approve this plan
  - [ ] You create the accounts listed in [handover.md](handover.md) (Claude is needed for 1a, E2B for 2a, the rest later)
- Status: waiting for approval

## Phase 1a: Agent loop in a terminal
- Goal: one command turns a prompt into files in a temporary folder.
- Changes: `server/` project, starter app in `template/`, file tools, conversation storage as a local file, caps, usage log, prompt caching.
- Test checklist:
  - [ ] "Build a todo app" produces an app that type-checks and builds
  - [ ] F1: a tiny step cap and a tiny cost cap each end the turn cleanly
  - [ ] F2: kill the process mid-tool, restart, and the next message works
  - [ ] F3: simulated 429 and overload responses are retried
  - [ ] F4: a very low output limit never runs a cut-off tool request
  - [ ] F5: edits with no match and with two matches return useful errors
  - [ ] F6: `../x`, an absolute path, a symlink and `vite.config.ts` are all rejected
  - [ ] F7: an old conversation still works after the system prompt changes
  - [ ] The usage log shows cache reads from the second step on
- Status: not started

## Phase 1b: Test prompts and model choice
- Goal: choose the model with evidence.
- Changes: `evals/` with 10 prompts and a script that runs them and records pass or fail, steps, time and cost.
- Test checklist:
  - [ ] F8: Haiku 5.5 and Sonnet 5.6 are both scored (about $2.50 for one run of each)
  - [ ] Rule: use Haiku if at least 8 of 10 pass. Otherwise, decide together on quality against cost
  - [ ] F9: "add login" gets an honest answer and no fake login
  - [ ] The cost table in the TRD is updated with real numbers
- Status: not started

## Phase 2a: Sandbox and live preview
- Goal: the agent edits a sandbox, and a browser page shows the result.
- Changes: E2B template, sandbox version of the tools, `add_packages`, dev server control, a bare test page.
- Test checklist:
  - [ ] F10: the preview loads in an iframe from another site
  - [ ] F11: an edit appears without a full reload
  - [ ] F12: a second server bound to localhost isn't reachable from outside
  - [ ] F13: `--flag`, a git URL and a made-up package are refused; install scripts don't run; another website can't be reached from the sandbox
  - [ ] F14: a killed dev server restarts
  - [ ] Memory is recorded while Vite and the type check run together
- Status: not started

## Phase 2b: Snapshots and sandbox lifecycle
- Goal: no finished work is lost when a sandbox goes away.
- Changes: `.tar.gz` snapshots in Supabase Storage, pause, resume, rebuild, slot limit.
- Test checklist:
  - [ ] F15: an idle sandbox pauses, then resumes with its files
  - [ ] F16: a killed sandbox is rebuilt and the preview works
  - [ ] F17: with uploads forced to fail, the turn isn't marked finished
  - [ ] F18: with the limit set to 1, a second project gets the busy message
  - [ ] F19: a sandbox past the cycle age is paused and resumed before a turn
- Status: not started

## Phase 3a: Database, login and access
- Goal: accounts, projects and safe spending.
- Changes: first migration, API login check, project endpoints, `start_turn` and `finish_turn`.
- Test checklist:
  - [ ] F20: user A gets "not found" for user B's project on every endpoint
  - [ ] F21: the browser key can't read or write any table, or run either function
  - [ ] F22: 20 parallel starts can't take a balance below zero or pass the daily cap
  - [ ] Finishing a turn twice refunds only once
- Rollback: this is a new database, so reset it and revert the commit.
- Status: not started

## Phase 3b: Durable turns and streaming
- Goal: turns run independently of the browser connection.
- Changes: background turn runner, stream endpoint, Stop, start-up recovery.
- Test checklist:
  - [ ] F23: two simultaneous sends start one turn
  - [ ] F24: disconnect and reconnect mid-turn; nothing is missing or repeated
  - [ ] F25: kill the server mid-turn; on restart the turn is marked, cost settled and files recovered
  - [ ] F26: Stop ends the model call within 2 seconds and keeps the files
- Status: not started

## Phase 3c: Web app
- Goal: the real interface, following [ui-ux-brief.md](ui-ux-brief.md).
- Changes: `web/` project, sign-in, Projects, Workspace, all turn and preview states.
- Test checklist:
  - [ ] The full "Build an app" journey passes in a browser test
  - [ ] F27: an expired login mid-stream recovers without losing the page
  - [ ] Keyboard only: sign in, send, stop, open a version
  - [ ] Works at 390 px and 1440 px wide
- Status: not started

## Phase 3d: Deploy Slug
- Goal: Slug runs online for free.
- Changes: Pages and Render setup, allowed origins, health check, daily database keep-alive.
- Test checklist:
  - [ ] F28: after 20 idle minutes, the site shows "waking up" and then works
  - [ ] F29: the keep-alive's queries show in the database logs
  - [ ] F30: the API runs locally against production data, following written steps
  - [ ] F31: a request from another origin is refused, and a 5-minute turn streams to the end
  - [ ] No secret appears in the built web files
  - [ ] Memory stays under 512 MB with 3 turns running
- Rollback: redeploy the previous release in each dashboard.
- Status: not started

## Phase 4: Self-repair
- Goal: most errors are fixed without the user asking.
- Changes: checks after each turn, development-only browser error reporter, repair loop.
- Test checklist:
  - [ ] F32: a planted type error is caught and fixed
  - [ ] F33: the same works with no browser tab open
  - [ ] F34: a message from another window is ignored; an error containing instructions isn't obeyed
  - [ ] A repeated error stops the loop early
  - [ ] The error reporter is absent from a published build
- Status: not started

## Phase 5: Versions
- Goal: history and restore.
- Changes: galley rail, restore, pruning.
- Test checklist:
  - [ ] F35: restoring version 2 after version 5 creates version 6 with exactly version 2's files, and chat continues correctly
  - [ ] Restoring across a package change leaves a working preview
  - [ ] F36: restore during a turn is refused
  - [ ] Pruning never removes the current or published version
- Status: not started

## Phase 6a: Publish
- Goal: a public link for each app.
- Changes: build, upload, update, unpublish, name checks.
- Test checklist:
  - [ ] F37: a failing build leaves the live app unchanged
  - [ ] F38: taken, reserved, uppercase and overlong names are handled
  - [ ] F39: refreshing a deep link works
  - [ ] F40: unpublishing makes the link stop working; a blocked user can't publish
  - [ ] F41: with the limit set to 1, a second app is refused
  - [ ] Deleting a published project also removes its Worker
- Rollback: republish the previous version from its snapshot.
- Status: not started

## Phase 6b: Portfolio page
- Goal: a visitor understands Slug with every backend asleep.
- Changes: landing page, recorded build, two or three example apps, README.
- Test checklist:
  - [ ] F42: with the API stopped, the page, recording and examples all work
  - [ ] Readable and usable on a phone
- Status: not started

## Phase 7: Long chats
- Goal: long projects stay cheap and correct.
- Changes: the API's threshold compaction, triggered around 70,000 tokens.
- Test checklist:
  - [ ] F43: a 50-turn project still edits the right files, with every request under the prompt limit
  - [ ] Cost per turn is compared before and after
- Status: not started

## Phase 8: Rules from failures
- Goal: better results at almost no cost.
- Changes: one short rules file in the system prompt, based on recorded failures.
- Test checklist:
  - [ ] The test prompts score at least as well as in 1b, and the known failures are fixed
- Status: not started

## Out of scope for now
Supabase for generated apps, visual edits, GitHub sync, custom domains, private previews, payments, teams, dark mode.
