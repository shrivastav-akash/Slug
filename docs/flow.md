# Flow

_Last updated: 2026-12-26 · claude-opus-5-6 · names are added as each part is built; the rest is planned_

## Inside one turn (built)
`runTurn` in `server/src/agent/turn.ts`:
1. `conversation.load()` reads the history. `unansweredCalls()` answers any tool request a crash left open.
2. `model.reply()` in `model.ts` streams from Gemini and rebuilds complete steps. `replyWithRetries()` handles busy errors.
3. The steps are saved, then `runTool()` in `tools.ts` checks and runs each request through a `Workspace`.
4. It repeats until there are no tool requests, or a cap ends the turn.

The parts around it, in `server/src/`:
- `app.ts`: routes, login and ownership checks. It calls `store.startTurn()`, then `runner.startChat()` and replies at once.
- `runner.ts`: `runChat()` opens the sandbox, runs the turn, checks, saves a version and always calls `finish()`. `openBox()` connects to a sandbox or rebuilds it. `recover()` settles turns left by a crash.
- `store.ts`: every database and storage call. `boxes.ts` and `sandbox.ts`: E2B.
- `codes.ts`: every error code and its message.

**Repair:** after each reply, `findErrors()` in `runner.ts` runs the build and adds errors the browser reported. While there are some, the loop asks the model again, up to three times. The reporter script is in `template/vite.config.ts` and exists only in the preview; `Preview.tsx` checks where each message came from before sending it to the API.

**Restore:** `runRestore()` in `runner.ts` replaces the files with an old snapshot, then `addVersion()` records them as the newest version. `prune()` removes the oldest versions past the limit.

**Recovery:** `openBox()` calls `recoverFiles()`. Files from an unsaved chat turn become a "Recovered work" version. After an interrupted restore, the sandbox is deleted and rebuilt.

**Publish:** `app.ts` refuses if Cloudflare isn't set up, starts a `publish` turn and reserves the name. `runPublish()` calls `buildFiles()` in `sandbox.ts`, then `deploy()` in `cloudflare.ts`, then records the address. A first publish that fails gives the name back.

**Delete a project:** `deleteProject()` hides it, then `cleanUp()` removes its Worker, sandbox, snapshots and row. A clean-up that fails is repeated at the next start.

In the web app, `web/src/`: `pages/Workspace.tsx` loads the project, and `lib/api.ts` `follow()` reads the live stream and reconnects. Every connection starts with the full state, which replaces what is on screen. `request()` waits for a sleeping API and refreshes an expired login.

Path and package rules are in `paths.ts`. `server/src/cli.ts` runs a turn from a terminal; `evals/run.ts` runs the test prompts.

## A user sends a message
1. Web posts the message to the API with the login token.
2. API checks the login, ownership and message length.
3. `start_turn` takes one prompt and creates the running turn. If it refuses, nothing else happens.
4. API replies with the turn ID straight away. The turn continues in the background.
5. Web opens the stream for that turn.
6. The runner resumes or rebuilds the sandbox, then loops:
   1. Call Gemini with the stored messages.
   2. Save the complete reply and its usage.
   3. Run the requested tools and save the results.
   4. Stop when no tool is requested or a cap is reached.
7. Checks run. Errors go back into the loop as a repair round.
8. Save the snapshot, then the version, then call `finish_turn`.

Failure handling: every exit, including Stop and errors, goes through step 8. If the snapshot can't be saved, the turn fails with a message and the sandbox is kept.

## The page reconnects
1. Web loads saved messages and the turn's status.
2. If the turn is running, it reopens the stream.
3. The stream first sends the current unfinished text from memory, then new events.

## The API starts up
1. Find turns still marked running.
2. Mark each one interrupted through `finish_turn`, which gives the prompt back. Take a first publish that never recorded its address offline.
3. When the project is next opened:
   - If the sandbox is alive, save its files as a "recovered" version.
   - If it's gone, rebuild from the last version and tell the agent in the next message.

## A user publishes
1. Start a `publish` turn, so no edits can happen during it.
2. Check the name and the app limit.
3. Build in the sandbox. On failure, stop here.
4. Copy the output as plain files, checking size, count and paths.
5. Upload to the project's Worker, then save the publication and finish the turn.
