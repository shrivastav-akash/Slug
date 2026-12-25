# App flow: Slug

_Last updated: 2026-12-26 · claude-opus-5-6_

`F` numbers refer to the failure modes in [TRD.md](TRD.md).

## Screens
- **Landing (`/`)**, public and static: what Slug is, a recorded build, example apps, sign in.
- **Projects (`/projects`)**: prompt box, project list, prompts left. Leads to a workspace.
- **Workspace (`/p/:id`)**: chat, preview, versions, publish.
- **No prompts**: shown inside Projects when none are left. Explains that building is by invitation and links to the examples.

## User journeys

### Sign in
1. The visitor chooses Google or GitHub on the landing page.
2. Supabase signs them in and returns them to Projects.
3. The first API call creates their profile with 0 prompts.

Edge cases:
- Cancelled or failed sign-in: back to Landing with a message.
- API asleep: "Waking up, about a minute", with automatic retries (F28).

### Build an app
1. The user describes an app and sends it.
2. The API checks the balance, daily cap and free slots, then creates the project and starts the turn.
3. The workspace opens. Steps appear as they happen ("Editing `src/App.tsx`").
4. The preview loads when the dev server is ready, and updates as files change.
5. Checks run. Errors go back to the agent for repair.
6. The version is saved, and the chat shows a summary and the prompts left.

Edge cases:
- Refresh or closed tab: the turn continues and the page catches up (F24).
- Stop: files so far are kept as a version (F26).
- Still broken after repair: the version is saved and marked "has errors", with a "Try again" button.
- Limits reached, or all slots busy: plain message, nothing charged (F1, F18, F22).
- A second message during a turn: the input is disabled until the turn ends (F23).
- A request for login or a database: the agent explains what it can do instead (F9).

### Return to a project
1. Chat and versions load from the database straight away.
2. The API resumes the sandbox, or rebuilds it from the last snapshot (F16).
3. The preview shows "Starting preview" until it's ready.

Edge cases:
- The preview pauses after 10 idle minutes: a "Resume preview" button covers the frame, so no raw error page shows (F15).
- No free slot: chat and history still work, and the preview says "busy" (F18).

### Restore a version
1. The user picks a version and confirms.
2. Its files replace the current ones and are saved as a **new** version. Nothing is deleted.
3. The next message tells the agent what changed.

Edge cases:
- During a turn: Restore is disabled (F36).
- The version was pruned: it isn't listed.

### Publish
1. The user picks a name. Format and availability are checked.
2. Slug builds the current version, uploads it and shows the link.
3. Publishing again updates the same link. Unpublish removes it.

Edge cases:
- Build fails: the old site stays live, with a "Fix with Slug" button (F37).
- Name taken or reserved: an inline message (F38).
- App limit reached: a clear refusal (F41).

### Portfolio visit
1. The visitor watches the recorded build and opens an example app.
2. No API call is made, so this works while everything else is asleep (F42).

## Navigation map
```mermaid
flowchart LR
  Landing --> SignIn[Sign in] --> Projects
  Landing --> Examples[Example apps]
  Projects --> Workspace
  Projects --> NoPrompts[No prompts] --> Examples
  Workspace --> Versions --> Workspace
  Workspace --> Publish --> Live[Published app]
```
