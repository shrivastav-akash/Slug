// One turn: a user message in, tool calls until the model is done, then one result out.
import { setTimeout as sleep } from 'node:timers/promises'
import type { Limits } from '../limits.ts'
import { type Conversation, unansweredCalls } from './conversation.ts'
import { type FunctionCall, type Model, ModelError, type ModelErrorKind, type Reply, type Step, type Usage } from './model.ts'
import { systemPrompt } from './prompt.ts'
import { runTool, tools } from './tools.ts'
import type { Workspace } from './workspace.ts'

export type TurnEvent =
  | { type: 'text'; text: string }
  /** The reply failed partway and will be asked for again, so discard its text. */
  | { type: 'retry'; reason?: string }
  | { type: 'tool'; name: string; paths: string[] }
  | { type: 'usage'; usage: Usage }

/** done: finished, or stopped at a cap. stopped: by the user. failed: not the user's fault. */
export type TurnResult = {
  status: 'done' | 'stopped' | 'failed'
  code?: 'step_limit' | 'time_limit' | 'cut_off' | 'too_long' | `model_${ModelErrorKind}`
  message?: string
  /** False means the user got nothing for this turn, so the prompt is given back. */
  replied: boolean
}

export type TurnOptions = {
  model: Model
  workspace: Workspace
  conversation: Conversation
  limits: Limits
  message: string
  emit: (event: TurnEvent) => void
  signal: AbortSignal
  system?: string
  /** Waits before each retry. Tests shorten these. */
  retryDelays?: number[]
}

// Small models drift from the system prompt, and follow what they read last.
// Without this, "Build a todo app" came back with a kanban board, a calendar and a focus timer.
const REMINDER = '[Slug] Build only what this message asks for, in as few files and replies as you can. Put several files in each write_files call.'

/** Midnight in California, when Gemini's free quota resets, in the user's own terms. */
export function quotaResetsAt(now = new Date()): Date {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' }).formatToParts(now)
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value)
  const elapsed = (value('hour') * 60 + value('minute')) * 60 + value('second')
  // shortcut: an hour out on the two days a year the clocks change.
  return new Date(Math.floor(now.getTime() / 1000) * 1000 + (86_400 - elapsed) * 1000)
}

export async function runTurn(options: TurnOptions): Promise<TurnResult> {
  const { workspace, conversation, limits, emit } = options
  const timeout = AbortSignal.timeout(limits.turnMs)
  const signal = AbortSignal.any([options.signal, timeout])
  let replied = false
  const end = (status: TurnResult['status'], code?: TurnResult['code'], message?: string): TurnResult => ({ status, code, message, replied })
  const aborted = () =>
    options.signal.aborted
      ? end('stopped', undefined, 'Stopped. Your files so far are kept.')
      : end('done', 'time_limit', 'This turn reached its time limit. Your files so far are kept, so you can ask Slug to continue.')

  const steps = await conversation.load()
  const save = async (added: Step[]) => {
    await conversation.append(added)
    steps.push(...added)
  }
  await save([...unansweredCalls(steps), { type: 'user_input', content: [{ type: 'text', text: `${options.message}\n\n${REMINDER}` }] }])

  // About four characters per token. Replaced by the real number after the first reply.
  let promptTokens = JSON.stringify(steps).length / 4
  let cutOffs = 0

  for (let step = 0; step < limits.stepsPerTurn; step++) {
    if (signal.aborted) return aborted()
    if (promptTokens > limits.promptTokens) {
      return end('done', 'too_long', 'This chat has grown too long for Slug to continue. Start a new project to keep building.')
    }

    let reply: Reply
    try {
      reply = await replyWithRetries(options, steps, signal)
    } catch (error) {
      if (signal.aborted) return aborted()
      if (error instanceof ModelError) return end('failed', `model_${error.kind}`, explain(error))
      throw error
    }
    replied = true
    emit({ type: 'usage', usage: reply.usage })
    promptTokens = reply.usage.input + reply.usage.output + reply.usage.thought

    if (reply.cutOff) {
      emit({ type: 'retry' })
      if (++cutOffs === 3) return end('done', 'cut_off', 'Slug kept writing more than fits in one step. Try asking for a smaller change.')
      // Nothing from the cut-off reply is stored, because a half-written tool request must never run.
      await save([{ type: 'user_input', content: [{ type: 'text', text: '[Slug] Your last reply was cut off because it was too long, and none of it was used. Write fewer and smaller files in each call.' }] }])
      continue
    }

    await save(reply.steps)
    const calls = reply.steps.filter((item): item is FunctionCall => item.type === 'function_call')
    if (calls.length === 0) return end('done')

    // In order, because later calls often depend on earlier ones. Each answer is saved as it lands.
    for (const call of calls) {
      emit({ type: 'tool', name: call.name, paths: paths(call) })
      await save([await runTool(call, workspace, signal)])
    }
  }
  return end('done', 'step_limit', 'This turn reached its step limit. Your files so far are kept, so you can ask Slug to continue.')
}

async function replyWithRetries(options: TurnOptions, steps: Step[], signal: AbortSignal): Promise<Reply> {
  const delays = options.retryDelays ?? [2_000, 6_000, 15_000, 30_000]
  for (let attempt = 0; ; attempt++) {
    try {
      return await options.model.reply({
        system: options.system ?? systemPrompt,
        tools,
        steps,
        maxOutputTokens: options.limits.outputTokens,
        silenceMs: options.limits.silenceMs,
        signal,
        onText: (text) => options.emit({ type: 'text', text }),
      })
    } catch (error) {
      const delay = delays[attempt]
      if (!(error instanceof ModelError) || error.kind !== 'busy' || delay === undefined) throw error
      options.emit({ type: 'retry', reason: error.message })
      // Google sometimes says how long to wait. Going earlier would only fail again.
      await sleep(Math.max(delay * (0.75 + Math.random() / 2), error.retryAfterMs), undefined, { signal })
    }
  }
}

/** The files a tool request is about, for showing progress. The arguments are still unchecked here. */
function paths(call: FunctionCall): string[] {
  const { path, to, files } = call.arguments ?? {}
  const all = Array.isArray(files) ? files.map((file) => file?.path) : [path ?? to]
  return all.filter((value) => typeof value === 'string')
}

function explain(error: ModelError): string {
  switch (error.kind) {
    case 'quota':
      return `Slug has used all of today's free model requests. They reset at ${quotaResetsAt().toISOString()}. Your prompt wasn't counted.`
    case 'busy':
      return "The model is overloaded and didn't recover after several tries. Your files are kept and your prompt wasn't counted."
    case 'blocked':
      return "The model's content rules blocked this request. Try describing it differently."
    case 'invalid':
      return "Slug couldn't talk to the model because of a setup problem. Your prompt wasn't counted."
  }
}
