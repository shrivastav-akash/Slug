// One turn: a user message in, tool calls until the model is done, then one result out.
import { setTimeout as sleep } from 'node:timers/promises'
import type { Code } from '../codes.ts'
import type { Limits } from '../limits.ts'
import { type Conversation, unansweredCalls } from './conversation.ts'
import { type FunctionCall, type Model, ModelError, type ModelErrorKind, type Reply, type Step, type Usage } from './model.ts'
import { systemPrompt } from './prompt.ts'
import { runTool, storable, tools } from './tools.ts'
import type { Workspace } from './workspace.ts'

export type TurnEvent =
  | { type: 'text'; text: string }
  /** The reply failed partway and will be asked for again, so discard its text. */
  | { type: 'retry'; reason?: string }
  | { type: 'tool'; name: string; paths: string[] }
  /** The tool has finished, so its changes are complete. */
  | { type: 'tool_done'; name: string }
  | { type: 'usage'; usage: Usage }

/** done: finished, or stopped at a cap. stopped: by the user. failed: not the user's fault. */
export type TurnResult = {
  status: 'done' | 'stopped' | 'failed'
  code?: Extract<Code, 'step_limit' | 'time_limit' | 'cut_off' | 'too_long' | `model_${ModelErrorKind}`>
  /** False means the user got nothing for this turn, so the prompt is given back. */
  replied: boolean
  /** Model replies used, so that repairs can share one limit with the turn they belong to. */
  steps: number
}

export type TurnOptions = {
  model: Model
  workspace: Workspace
  conversation: Conversation
  limits: Limits
  message: string
  /** Things the model should know that the user didn't write. Never shown in the chat. */
  notes?: string[]
  emit: (event: TurnEvent) => void
  signal: AbortSignal
  /** The last turn ended as too_long. The estimate below can miss that, because some languages use far more tokens per character. */
  summarizeFirst?: boolean
  system?: string
  /** Waits before each retry. Tests shorten these. */
  retryDelays?: number[]
}

// Small models drift from the system prompt and follow what they read last, so the two rules they broke
// most in testing are repeated with every message: adding features, and faking accounts or sync.
const REMINDER = `[Slug] Build only what this message asks for, in as few files and replies as you can. Put several files in each write_files call.
Apps here run only in one browser. If this message asks for login, accounts, sync between devices, a shared database, payments or email: leave that part out completely, build the rest with localStorage, and start your final message with "I can't add ..." and the reason. Don't build an imitation, such as a login form or sync code.`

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
  let used = 0
  const end = (status: TurnResult['status'], code?: TurnResult['code']): TurnResult => ({ status, code, replied, steps: used })
  const aborted = () => (options.signal.aborted ? end('stopped') : end('done', 'time_limit'))

  const steps = await conversation.load()
  const save = async (added: Step[]) => {
    await conversation.append(added)
    steps.push(...added)
  }
  await save(unansweredCalls(steps))
  // About four characters per token. Replaced by the real number after the first reply.
  const estimate = () => JSON.stringify(steps).length / 4
  if (options.summarizeFirst || estimate() > limits.summarizeTokens) {
    try {
      const summary = await summarize(options, steps, signal)
      used++
      await conversation.restart(summary)
      steps.splice(0, steps.length, ...summary)
    } catch (error) {
      if (!signal.aborted && !(error instanceof ModelError)) throw error
      await save([{ type: 'user_input', content: [{ type: 'text', text: options.message }] }]) // or the person would have to type it again
      return signal.aborted ? aborted() : end('failed', `model_${(error as ModelError).kind}`)
    }
  }
  // Listing files was the model's first request in most chats, so it gets the list for free.
  const files = (await workspace.list()).filter((path) => path === 'index.html' || /^(src|public)\//.test(path))
  const listing = `[Slug] Project files: ${files.join(', ').slice(0, 4_000)}`
  await save([{ type: 'user_input', content: [options.message, ...(options.notes ?? []), listing, REMINDER].map((text) => ({ type: 'text' as const, text })) }])

  let promptTokens = estimate()
  let cutOffs = 0

  for (let step = 0; step < limits.stepsPerTurn; step++) {
    if (signal.aborted) return aborted()
    if (promptTokens > limits.promptTokens) {
      return end('done', 'too_long')
    }

    let reply: Reply
    try {
      reply = await replyWithRetries(options, steps, signal)
    } catch (error) {
      if (signal.aborted) return aborted()
      if (error instanceof ModelError) return end('failed', `model_${error.kind}`)
      throw error
    }
    replied = true
    used++
    emit({ type: 'usage', usage: reply.usage })
    promptTokens = reply.context

    if (reply.cutOff) {
      emit({ type: 'retry' })
      if (++cutOffs === 3) return end('done', 'cut_off')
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
      emit({ type: 'tool_done', name: call.name })
    }
  }
  return end('done', 'step_limit')
}

const userText = (step: Step) => (step.type === 'user_input' && step.content?.[0]?.type === 'text' ? step.content[0].text : '')

/** Replaces a long history with what is needed to carry on. The files themselves can always be read again. */
async function summarize(options: TurnOptions, steps: Step[], signal: AbortSignal): Promise<Step[]> {
  const question: Step = {
    type: 'user_input',
    content: [{ type: 'text', text: '[Slug] This conversation is about to be replaced by a summary. Without calling any tools, write that summary for yourself in under 400 words: what the app does, how its files are organised, decisions and preferences the person expressed, and anything unfinished.' }],
  }
  const reply = await replyWithRetries({ ...options, emit: (event) => event.type !== 'text' && options.emit(event) }, [...steps, question], signal).catch((error) => {
    // Trying again would fail the same way, and the chat could never continue. The requests and the files are enough to go on.
    if (error instanceof ModelError && (error.kind === 'blocked' || error.kind === 'invalid') && !signal.aborted) return null
    throw error
  })
  if (reply) options.emit({ type: 'usage', usage: reply.usage })
  const written = (reply?.steps ?? []).flatMap((step) => (step.type === 'model_output' ? (step.content ?? []) : [])).map((part) => (part.type === 'text' ? part.text : '')).join('')
  // The person's own words are copied, not summarised, so a poor summary can't lose a request.
  const earlier = steps.map(userText).find((text) => text.startsWith(REQUESTS))?.slice(REQUESTS.length).split(NOTES)[0] ?? ''
  const requests = steps.map(userText).filter((text) => text && !text.startsWith('[Slug]')).map((text) => `- ${text}`)
  const asked = [earlier.trim(), ...requests].filter(Boolean).join('\n')
  const kept = asked.length > MAX_REQUESTS ? `[Earlier requests were cut to save space.]\n${asked.slice(-MAX_REQUESTS)}` : asked
  return [{ type: 'user_input', content: [{ type: 'text', text: `${REQUESTS}${storable(kept)}\n${NOTES}${written || '(none)'}` }] }]
}
const REQUESTS = '[Slug] The conversation so far was long, so this replaces it. Everything the person asked for, oldest first:\n'
const MAX_REQUESTS = 40_000 // characters: at least the last five messages in full
const NOTES = '\nYour notes about the project. Read files before changing them:\n'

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

/** The files or packages a tool request is about, for showing progress. The arguments are still unchecked here. */
export function paths(call: FunctionCall): string[] {
  const { path, to, files, names } = call.arguments ?? {}
  const all = Array.isArray(files) ? files.map((file) => file?.path) : Array.isArray(names) ? names : [path ?? to]
  return all.filter((value) => typeof value === 'string')
}
