// Every limit in one place. The table in docs/TRD.md must match this file.
export const limits = {
  promptsPerDay: 30, // for all users together
  turnsAtOnce: 3,
  projectsPerUser: 5,
  stepsPerTurn: 25, // repairs included
  turnMs: 10 * 60_000, // repairs included
  repairRounds: 3,
  browserErrorsMs: 2_000, // how long an open page gets to report errors after a build
  /** A model request that sends nothing for this long is dropped and retried. */
  silenceMs: 60_000,
  outputTokens: 16_000,
  promptTokens: 90_000,
  summarizeTokens: 70_000, // a turn that starts above this continues from a summary
  messageChars: 8_000,
  /** A sandbox pauses after this long with no turn and no visible preview. */
  sandboxIdleMs: 10 * 60_000,
  /** E2B stops a sandbox after 1 hour without a pause, so an older one is paused and resumed before a turn. */
  sandboxCycleMs: 45 * 60_000,
  runningSandboxes: 8,
  publishedApps: 80, // for all users; Cloudflare's free plan allows 100 Workers
  buildFiles: 500,
  buildBytes: 10 * 1024 * 1024,
  versionsKept: 20, // plus the published one
  snapshotBytes: 10 * 1024 * 1024,
}
export type Limits = typeof limits
