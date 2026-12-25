// One rule per failure seen in real builds, with the reason beside it. Remove a rule when it stops earning its place.
export const rules = [
  // Asked for a todo app, it added a kanban board, a calendar and a focus timer.
  'The app has only the features the person named, plus what those need to work. Extra features count as mistakes: no statistics, streaks, sounds, confetti, themes, history, presets or modals unless asked for.',
  // Components used fields and exports that src/types.ts didn't have (the most common build error).
  'Put shared types in src/types.ts and write that file first, with every field you will use. Later files import from it with exactly those names.',
  // App.tsx was written with a named export, which main.tsx can't import.
  'src/App.tsx must have "export default function App".',
  // Slug builds and checks the app after every reply, so this spent a request for nothing.
  "Don't call get_errors when you finish. The app is checked automatically, and you will be told about any problem.",
  // Summaries listed features and praised them.
  'Your final message is one to three plain sentences without a list, bold text or praise for the app.',
].map((rule) => `- ${rule}`).join('\n')
