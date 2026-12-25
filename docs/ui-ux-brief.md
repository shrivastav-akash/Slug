# UI/UX brief: Slug

_Last updated: 2026-12-26 · claude-opus-5-6_

## Idea
In letterpress printing, a **slug** is one line of type cast in metal. Lines are stacked in a tray, proofed, corrected and printed. Slug builds apps the same way: a line at a time, with proofs as you go.

The theme stays in the structure and a few labels. No vintage textures, wood type or fake paper.

## Feel
Precise, calm, tactile, quick. A workbench, not a magic trick.

## Users and context
- Building: desktop, sessions of 10 to 30 minutes.
- Portfolio visits: often on a phone, for a minute or two. Landing must work well there.

## Signature element: the galley
A narrow vertical rail holds every version as a solid bar, like stacked lines of type.
- Each bar shows its number. Its length reflects how much changed.
- The current version is filled blue. A version with errors has a red end cap **and** an icon.
- A new bar slides in when a turn finishes. This is the one showpiece animation.
- Selecting a bar shows its summary, time and Restore.

## Visual direction
- **Colors** (contrast checked for each pairing listed):

| Name | Hex | Use |
|---|---|---|
| Bench | `#E3E7E8` | App background |
| Proof | `#FBFCFB` | Panels, inputs |
| Ink | `#15191D` | Text, primary buttons (Proof text on Ink, 17.2:1) |
| Lead | `#515A62` | Secondary text (5.6:1 on Bench) |
| Layout blue | `#9ED7EA` | Active and selected fills, with Ink text (11.2:1) |
| Correction red | `#A8231B` | Errors, destructive actions (5.8:1 on Bench) |
| Passed green | `#1C6342` | Checks passed (5.8:1 on Bench) |

- Layout blue is too light for text or thin lines on Proof (1.5:1). Use it only as a fill, and pair it with an Ink edge.
- **Typography:** Archivo for everything, using its wide style for large headings and normal width for the interface. IBM Plex Mono for code, file paths and version numbers. Both are self-hosted.
- **Density and spacing:** 4 px grid. Compact workspace, roomy landing page. Corners at most 3 px, borders instead of shadows.
- **Light / dark mode:** light only in v1.
- **Components:** Slug's own, in `web/src/parts/`. shadcn/ui was planned, but the few controls needed were smaller to write than to restyle.
- **Motion:** 120 to 200 ms, and none when the user prefers reduced motion.

## Key screens
| Screen | Purpose | Main actions |
|---|---|---|
| Landing | Show what Slug does in under a minute | Play recorded build, open an example, sign in |
| Projects | Start or resume | Write a prompt, open, rename, delete |
| Workspace | Build | Send, Stop, preview, restore, publish |

**Workspace layout, left to right:** chat (about 380 px), preview (the rest), galley (about 72 px). The top bar holds the project name, prompts left and Publish. Below 900 px it becomes three tabs: Chat, Preview, Versions.

## Free-tier notice
Show this beside the first prompt box: "Slug uses Google's free Gemini tier. Google may use what you type to improve its products, so don't enter private information."

## States to design
- **Turn:** starting, thinking, editing a file, checking, repairing (1 of 3), done, done with errors, stopped, interrupted.
- **Preview:** starting, live, restarting, paused, busy, failed.
- **System:** API waking up, connection lost, no prompts left, daily limit reached (with the reset time).

Never show a spinner alone. Say what is happening.

## Words
- Buttons say what happens: "Publish", "Restore version 4", "Stop".
- Errors say what happened and what to do next: "The build failed, so your live app hasn't changed. Ask Slug to fix it."
- Use "version", "preview" and "publish". Keep printing terms out of buttons and errors.

## Accessibility
- WCAG AA contrast, full keyboard use, visible focus (2 px Ink outline).
- Status is never shown by color alone.
- Announce step changes politely to screen readers, not every streamed word.
- The preview frame has a title, and keyboard users can skip past it.

## Don'ts
- Don't copy another app builder's layout details, text, logo, colors or gradients.
- No purple gradients, sparkle icons or glowing prompt boxes.
- No chat bubbles with avatars. The chat reads as a work log.
