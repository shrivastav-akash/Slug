// Every limit in one place. The table in docs/TRD.md must match this file.
export const limits = {
  stepsPerTurn: 25,
  turnMs: 10 * 60_000,
  /** A model request that sends nothing for this long is dropped and retried. */
  silenceMs: 60_000,
  outputTokens: 16_000,
  promptTokens: 90_000,
  messageChars: 8_000,
  sandboxIdleMs: 10 * 60_000,
}
export type Limits = typeof limits
