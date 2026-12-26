# Implementation plan: Slug

_Last updated: 2026-12-26 · claude-opus-5-6_

- Each part is small enough to review in one sitting and ends in something that runs.
- `F` numbers are the failure modes in [TRD.md](TRD.md). A part is done when its checks pass.
- Each part gets its own commit and tag (such as `phase-1a`). **Default rollback:** revert that part's commit. Extra undo steps are listed where needed.

## Phase 0: Docs and setup

- Goal: agreed docs and a clean repository.
- Test checklist:
  - [x] Planning and living docs written
  - [x] Git started; `.env` ignored
  - [x] You approve this plan (2026-12-26: build every phase without stopping, one commit per phase)
  - [ ] You create the accounts listed in [handover.md](handover.md) (Gemini is needed for 1a, E2B for 2a, the rest later)
- Status: done, apart from the accounts later phases need

## Phase 1a: Agent loop in a terminal

- Goal: one command turns a prompt into files in a temporary folder.
- Changes: `server/` project, starter app in `template/`, file tools, conversation storage as a local file, caps, usage log, prompt caching. Also a 60-second limit on a silent model, and waiting as long as Google asks after a rate limit.
- Test checklist:
  - [x] "Build a todo app" produces an app that type-checks and builds
  - [x] F1: a tiny step cap and a tiny time cap each end the turn cleanly
  - [x] F2: kill the process mid-tool, restart, and the next message works
  - [x] F3: simulated 429 and 503 responses are retried
  - [x] F4: a very low output limit never runs a cut-off tool request
  - [x] F5: edits with no match and with two matches return useful errors
  - [x] F6: `../x`, an absolute path, a symlink and `vite.config.ts` are all rejected
  - [x] F7: an old conversation still works after the system prompt changes
  - [x] F44: a used-up daily quota gives a clear message with the reset time, and isn't retried
  - [x] The usage log records input, cached, thinking and output tokens (caching starts at 4,096 tokens)
- Status: done 2026-12-26. F1 to F7 and F44 are covered by `npm test` in `server/`; F2 and F7 were also checked against the real Gemini API. A real daily-quota error has not been seen yet, so F44 relies on Google's documented error code.

## Phase 1b: Test prompts and model choice

- Goal: choose the model with evidence.
- Changes: `evals/` with 10 prompts and a script that runs them and records pass or fail, requests, tokens and time.
- Test checklist:
  - [ ] F8: Gemini Helium and 3.5 Flash-Lite are both scored. **Flash-Lite: 10 of 10 build.** Helium is not scored: its free tier allows 20 requests a day, which is less than two prompts
  - [x] Rule: use the best free model if at least 8 of 10 pass. Otherwise, decide together on quality against price
  - [x] F9: "add login" gets an honest answer and no fake login
  - [x] The TRD is updated with requests and tokens per prompt, and prompts possible per day
- Status: done 2026-12-26 with Flash-Lite chosen. "Pass" means that the app type-checks and builds; nobody has judged the ten apps by eye. The login prompt failed F9 at first with an invented sync feature, and passed after a stronger rule was added to every message

## Phase 2a: Sandbox and live preview

- Goal: the agent edits a sandbox, and a browser page shows the result.
- Changes: E2B template, sandbox version of the tools, `add_packages`, dev server control, a bare test page.
- Test checklist:
  - [x] F10: the preview loads in an iframe from another site
  - [x] F11: an edit appears without a full reload
  - [x] F12: a second server bound to localhost isn't reachable from outside
  - [x] F13: `--flag`, a git URL and a made-up package are refused; install scripts don't run; another website can't be reached from the sandbox
  - [x] F14: a killed dev server restarts
  - [x] Memory is recorded while Vite and the type check run together
- Status: done 2026-12-26. Re-run the checks with `node --env-file=../.env src/sandbox.check.ts` in `server/`. Lowest free memory was 1,487 of 1,982 MB. Hot reload kept the page's state in a real browser, inside a frame on another origin

## Phase 2b: Snapshots and sandbox lifecycle

- Goal: no finished work is lost when a sandbox goes away.
- Changes: `.tar.gz` snapshots in Supabase Storage, pause, resume, rebuild, slot limit.
- Test checklist:
  - [x] F15: an idle sandbox pauses, then resumes with its files
  - [x] F16: a killed sandbox is rebuilt and the preview works
  - [x] F17: with uploads forced to fail, the turn isn't marked finished
  - [x] F18: with the limit set to 1, a second project gets the busy message
  - [x] F19: a sandbox past the cycle age is paused and resumed before a turn
- Status: done 2026-12-26 (F17 was checked with the turn runner in 3b). Re-run with `node --env-file=../.env src/lifecycle.check.ts` in `server/`. A paused sandbox resumes in about 2 seconds

## Phase 3a: Database, login and access

- Goal: accounts, projects and a prompt balance that can't be bypassed.
- Changes: first migration, API login check, project endpoints, `start_turn` and `finish_turn`.
- Test checklist:
  - [x] F20: user A gets "not found" for user B's project on every endpoint
  - [x] F21: the browser key can't read or write any table, or run either function
  - [x] F22: 20 parallel starts can't take a balance below zero or pass the daily cap
  - [x] Finishing a turn twice gives the prompt back only once
- Rollback: this is a new database, so reset it and revert the commit.
- Status: done 2026-12-26 on a local database. Run `npx supabase start`, then `npm run test:api` in `server/`. **Not applied to the hosted project yet**, because it needs access from the user

## Phase 3b: Durable turns and streaming

- Goal: turns run independently of the browser connection.
- Changes: background turn runner, stream endpoint, Stop, start-up recovery.
- Test checklist:
  - [x] F23: two simultaneous sends start one turn
  - [x] F24: disconnect and reconnect mid-turn; nothing is missing or repeated
  - [x] F25: kill the server mid-turn; on restart the turn is marked, the prompt given back and files recovered
  - [x] F26: Stop ends the model call within 2 seconds and keeps the files
- Status: done 2026-12-26. Also checked with real Gemini and E2B by killing the API in the middle of a build: `src/live.check.ts`. First visible step after 3.8 seconds

## Phase 3c: Web app

- Goal: the real interface, following [ui-ux-brief.md](ui-ux-brief.md).
- Changes: `web/` project, sign-in, Projects, Workspace, all turn and preview states.
- Test checklist:
  - [x] The full "Build an app" journey passes in a browser test
  - [x] F27: an expired login mid-stream recovers without losing the page
  - [x] F45: the free-tier notice shows beside the first prompt box
  - [x] Keyboard only: sign in, send, stop, open a version
  - [x] Works at 390 px and 1440 px wide
- Status: done 2026-12-26, checked in a real browser with real builds. Not tested: the Google and GitHub sign-in screens, because the hosted Supabase project isn't connected yet. Browser tests put a local test user's session straight into the browser

## Phase 3d: Deploy Slug

- Goal: Slug runs online for free.
- Changes: Pages and Render setup, allowed origins, health check, daily database keep-alive.
- Test checklist:
  - [ ] F28: after 20 idle minutes, the site shows "waking up" and then works
  - [ ] F29: the keep-alive's queries show in the database logs
  - [ ] F30: the API runs locally against production data, following written steps (steps are in `DEPLOY.md`)
  - [ ] F31: a request from another origin is refused, and a 5-minute turn streams to the end
  - [x] No secret appears in the built web files
  - [x] Memory stays under 512 MB with 3 turns running (103 MB at most, measured locally with three real builds at once)
- Rollback: redeploy the previous release in each dashboard.
- Status: **files ready, not deployed.** Needs the user's accounts and an OK to push. Checked locally on 2026-12-26: the waking screen recovers by itself when the API returns, other origins are refused, quiet streams get heartbeats, and the keep-alive Worker passes a dry run

## Phase 4: Self-repair

- Goal: most errors are fixed without the user asking.
- Changes: checks after each turn, development-only browser error reporter, repair loop.
- Test checklist:
  - [x] F32: a planted type error is caught and fixed
  - [x] F33: the same works with no browser tab open
  - [x] F34: a message from another window is ignored; an error containing instructions isn't obeyed
  - [x] A repeated error stops the loop early
  - [x] The error reporter is absent from a published build
- Status: done 2026-12-26. The loop is tested with a scripted model. With the real model, a crash planted in a running app was reported by the browser, passed on as untrusted text, and repaired

## Phase 5: Versions

- Goal: history and restore.
- Changes: restore, pruning, rename a project.
- Test checklist:
  - [x] F35: restoring version 2 after version 5 creates version 6 with exactly version 2's files, and chat continues correctly
  - [x] Restoring across a package change leaves a working preview
  - [x] F36: restore during a turn is refused
  - [x] Pruning never removes the current or published version
- Status: done 2026-12-26. Also checked in a browser with a real app: a package was added in version 2, version 1 was restored as version 3, and the preview worked

## Phase 6a: Publish

- Goal: a public link for each app.
- Changes: build, upload, update, unpublish, name checks, delete a project.
- Test checklist:
  - [x] F37: a failing build leaves the live app unchanged
  - [x] F38: taken, reserved, uppercase and overlong names are handled
  - [ ] F39: refreshing a deep link works (the setting is sent, but only a real Worker can prove it)
  - [x] F40: unpublishing makes the link stop working; a blocked user can't publish
  - [x] F41: with the limit set to 1, a second app is refused
  - [x] Deleting a published project also removes its Worker
- Rollback: republish the previous version from its snapshot.
- Status: **code done 2026-12-26, not tried on Cloudflare.** The token in `.env` can list Workers but not change them. Everything else is tested against a stand-in that follows their documented API, and a real app was built and packed in 2.6 seconds

## Phase 6b: Portfolio page

- Goal: a visitor understands Slug with every backend asleep.
- Changes: landing page, three recorded builds with their finished apps, README. The recordings are data played back through the real chat and version parts, so no video is needed.
- Test checklist:
  - [x] F42: with the API stopped, the page, recording and examples all work
  - [x] Readable and usable on a phone
- Status: done 2026-12-26. Checked with the API off, on the built site served with Cloudflare's header rules, at 390 px and 1440 px

## Phase 7: Long chats

- Goal: long projects stay cheap and correct.
- Changes: above 70,000 tokens, the next message starts from a summary. The person's own requests are copied word for word; only the rest is summarized. The full chat stays stored and visible. The Gemini SDK has nothing built in for this.
- Test checklist:
  - [x] F43: a long project still edits the right files, with every request under the prompt limit. Checked over 6 real messages with a summary forced before each, not over 50 turns
  - [x] Tokens per turn are compared before and after: the largest request fell from 13,490 to about 7,000
- Status: done 2026-12-26

## Phase 8: Rules from failures

- Goal: better results at almost no cost.
- Changes: one short rules file (`server/src/agent/rules.ts`) in the system prompt, based on failures counted across the recorded builds. The file list now comes with each message, and the model no longer checks its own work, because Slug does.
- Test checklist:
  - [x] The test prompts score at least as well as in 1b, and the known failures are fixed
- Status: done 2026-12-26. 10 of 10 again, with 6 requests per prompt instead of 12, and 56,000 input tokens instead of 142,000. In the first run the recipe prompt failed on a typo, because the scoring script had no repair step. It passed when run again with one, without needing the repair

## Review: whole project

- Goal: find and fix flaws before going online.
- Test checklist:
  - [x] 36 bugs fixed over two rounds, listed in [the bug trail](bugs/2026-12-26-full-review.md)
  - [x] Unit, API, live sandbox and browser checks pass
- Status: done 2026-12-26, with two findings waiting for the user's OK: login errors and refund rules

## Out of scope for now

Supabase for generated apps, visual edits, GitHub sync, custom domains, private previews, payments, teams, dark mode.
