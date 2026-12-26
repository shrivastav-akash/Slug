# Bug: findings from the full project review

_Opened 2026-12-26 · claude-opus-5-6 · Status: fixed, except the two under "Left open"_

One trail for the whole review, because the bugs were found and fixed together. Each has a test whose name starts with "review", unless noted.

| # | Symptom | Cause | Fix |
|---|---|---|---|
| 1 | One database error at the start of a publish could stop the whole API | A lookup outside the `try` in `runPublish()` | `app.ts` passes the answer in |
| 2 | Reading a folder, or a slow npm install, ended the turn as "couldn't save". Deleting a folder removed everything in it | `sandbox.ts` explained only one kind of E2B error | The model is told what went wrong. Proof: `sandbox.check.ts` |
| 3 | Work from an unsaved turn could be lost after a second failure | `recoverFiles()` looked only at the last turn | It looks at every turn since the newest version |
| 4 | A restore that failed late or was interrupted could become the current files | The sandbox was kept | The sandbox is dropped and rebuilt |
| 5 | Publishing could record the wrong version | The version was read before recovery | It is read after the sandbox opens |
| 6 | A message was lost if its turn could not start, or its summary failed | It was stored too late | It is stored in both cases |
| 7 | A first turn with no reply saved the blank starter as "Version 1 passed" | The save ran anyway | Skipped when the model never replied |
| 8 | An app taken down during a publish could come back online | Nothing noticed that its row was gone | The upload is removed again; `takedown.ts` blocks the owner first |
| 9 | An interrupted first publish could stay online, unlisted | `recover()` ignored it | It is taken offline at the next start |
| 10 | Without Cloudflare settings, publishing left a reserved name that blocked deleting the project. A wrong account ID looked like "already deleted" | Every 404 was trusted | Publishing is refused first; code 7003 is an error |
| 11 | Deleting a project while its preview opened left a sandbox behind | Clean-up ignored the project lock | It waits for the lock |
| 12 | `@plug/**/in` got around the ban on `@plugin` | Tailwind drops comments first | The check allows for comments. Test: F6 |
| 13 | Long requests were cut to 300 characters in a summary | A small fixed limit | Kept whole, up to 40,000 characters together. Test: F43 |
| 14 | A chat in a language with many tokens per character could stay "too long" | The estimate assumes four characters per token | The turn after a "too long" one always summarises. Test: F43 covers the summary, not the trigger in `runner.ts` |
| 15 | "Has errors" stayed after a later check passed | Unchanged files skipped the update | A passed check clears it |
| 16 | An error from half-written files started a needless repair | Errors were cleared before the tool ran | They are cleared after it finishes |
| 17 | A busy model during a repair removed the earlier answer from the live chat | Retry removed the last text, whoever wrote it | Only text from the failed attempt is removed |
| 18 | The terminal command could search `.env` in its folder | The file list included it | It is left out. Test: `tools.test.ts` |
| 19 | `check-web-build.sh` missed quoted secrets, and those on a last line without a newline | It compared the raw line | Both are handled. Tried by hand with fake secrets |

Also: the "waking up" wait now really stops after 100 seconds, a failed publish offers "Fix with Slug", and the "no prompts" box links to the example builds.

## Second round
`/code-review` and `/security-review` were run again on the pushed code. Some findings were gaps in the fixes above.

| # | Symptom | Fix |
|---|---|---|
| 20 | Work was still lost after two bad turns in a row (gap in 3) | Turns are matched to versions by ID, not by time |
| 21 | A failed restore kept its sandbox if the database was down (gap in 4) | The sandbox is deleted first |
| 22 | Restoring the oldest version could lose its files to pruning | The snapshot is stored again |
| 23 | Files that couldn't be saved locked the whole project | Only publishing is refused |
| 24 | The model wasn't told about a restore if the next message failed | Notes go back to the last turn that reached the model |
| 25 | A packing error could save an incomplete version | The command now fails if any part fails |
| 26 | A short database outage left a project "busy" until a restart | Finishing is retried in the background |
| 27 | Deploying could run two servers on one project | Automatic deploys are off in `render.yaml` |
| 28 | A blank "Recovered work" version after an early interruption (gap in 7) | Skipped unless a file was changed |
| 29 | A refusal from Cloudflare looked like an expired sign-in | It is reported as a server problem, and logged |
| 30 | The `@plugin` check could freeze the server for over 40 seconds (caused by 12) | Rewritten to take time in proportion to the file |
| 31 | Encoded text in `index.html`, in a `style` attribute or a `<style>` inside an SVG, got around the same check. Confirmed with real builds | HTML is decoded before it is checked, also when renaming |
| 32 | A long reply could end a turn as "too long" too early | Only the last request counts |
| 33 | A chat that the model refused to summarise was stuck | It continues with the copied requests |
| 34 | Renaming onto a path inside a file ended the turn (gap in 2) | Explained to the model |
| 35 | The secret check missed comments, `export` and spaces (gap in 19) | Node reads the files |
| 36 | Example apps could send a form to another site | `form-action 'none'` |

A package's own build language, such as Stylus with `use()`, was not tried. It would be the same accepted risk as a package's CSS: code runs only inside that project's sandbox.

Not covered by an automatic test: 25, 27, 35 (tried by hand) and 36.

## Left open
- **Free prompts:** a turn that fails after files were written still gives the prompt back, and the files are kept. Someone could trigger that on purpose, for example with a message that Google's filter blocks, to build without using prompts or the daily cap. The fix changes the refund rules in `TRD.md`, which `constraints.md` protects.
- A short Supabase login outage shows "Your sign-in has expired" (`user()` in `store.ts`). `constraints.md` protects login checks, so this needs the user's OK.

## Rollback
Revert the review commits. No database change was made.
