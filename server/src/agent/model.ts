// The only file that knows about Gemini. Everything else uses the types exported here.
import { GoogleGenAI, type Interactions } from '@google/genai'

export type Step = Interactions.Step
export type FunctionCall = Extract<Step, { type: 'function_call' }>
export type FunctionResult = Extract<Step, { type: 'function_result' }>
export type Tool = Extract<Interactions.Tool, { type: 'function' }>

export type Usage = { input: number; cached: number; thought: number; output: number }
/** `context` is how long the conversation now is, in tokens. `usage` can be higher, because a long reply takes several requests. */
export type Reply = { steps: Step[]; cutOff: boolean; usage: Usage; context: number }
export type ReplyRequest = {
  system: string
  tools: Tool[]
  steps: Step[]
  maxOutputTokens: number
  silenceMs: number
  signal: AbortSignal
  onText: (text: string) => void
}
export type Model = { name: string; reply: (request: ReplyRequest) => Promise<Reply> }

/**
 * - quota: today's free requests are used up. Retrying can't help until midnight Pacific.
 * - busy: rate limit, overload, network trouble or a garbled reply. Worth retrying.
 * - blocked: a content policy stopped the request.
 * - invalid: our request was wrong, or the key was refused.
 */
export type ModelErrorKind = 'quota' | 'busy' | 'blocked' | 'invalid'

export class ModelError extends Error {
  kind: ModelErrorKind
  /** How long Google asked us to wait, or 0. */
  retryAfterMs: number
  constructor(kind: ModelErrorKind, message: string, cause?: unknown) {
    super(message, { cause })
    this.name = 'ModelError'
    this.kind = kind
    this.retryAfterMs = Number(/retry in (\d+(?:\.\d+)?)s/i.exec(message)?.[1] ?? 0) * 1000
  }
}

// Codes from https://ai.google.dev/gemini-api/docs/api-errors
const BLOCKED = new Set(['safety', 'recitation', 'language', 'prohibited_content', 'spii', 'blocklist', 'content_blocked'])
const GARBLED = new Set(['malformed_function_call', 'malformed_tool_call'])

export function classify(status: number | undefined, body: unknown): ModelErrorKind {
  const error = (body as { error?: unknown } | undefined)?.error ?? body
  const code = String((error as { code?: unknown } | undefined)?.code ?? '').toLowerCase()
  if (code === 'quota_exceeded') return 'quota'
  // In practice Google sends a used-up daily quota as "too_many_requests", and only the text says "per day".
  if (status === 429 && /per[ _]?day/i.test(JSON.stringify(body ?? ''))) return 'quota'
  if (BLOCKED.has(code)) return 'blocked'
  if (GARBLED.has(code)) return 'busy'
  if (status === undefined || status === 408 || status === 429 || status >= 500) return 'busy'
  return 'invalid'
}

const count = (n: number | undefined) => n ?? 0

export function geminiModel(options: { apiKey: string; model: string; thinking?: string; baseUrl?: string }): Model {
  if (!options.model.startsWith('gemini-')) {
    throw new Error(`BUILD_MODEL is "${options.model}", but Slug needs a Gemini model such as gemini-helium.`)
  }
  const client = new GoogleGenAI({
    apiKey: options.apiKey,
    ...(options.baseUrl && { httpOptions: { baseUrl: options.baseUrl } }),
  })

  async function reply(request: ReplyRequest): Promise<Reply> {
    // An overloaded model can accept a request and then say nothing for minutes.
    const silence = new AbortController()
    const timer = setTimeout(() => silence.abort(), request.silenceMs)
    try {
      return await stream({ ...request, signal: AbortSignal.any([request.signal, silence.signal]) }, () => timer.refresh())
    } catch (error) {
      if (request.signal.aborted || error instanceof ModelError) throw error
      if (silence.signal.aborted) throw new ModelError('busy', 'The model stopped responding', error)
      // A failure during a long reply is wrapped, with the real one in `cause`.
      const cause = error instanceof Error && error.name === 'ContinuationInterruptedError' ? error.cause : error
      const { status, error: body } = cause as { status?: number; error?: unknown }
      throw new ModelError(classify(status, body), String((cause as Error)?.message ?? cause), cause)
    } finally {
      clearTimeout(timer)
    }
  }

  async function stream(request: ReplyRequest, heard: () => void): Promise<Reply> {
    const events = await client.interactions.create(
      {
        model: options.model,
        store: false, // Slug's own database is the history
        system_instruction: request.system,
        tools: request.tools,
        input: request.steps,
        generation_config: { max_output_tokens: request.maxOutputTokens, thinking_level: options.thinking || undefined },
        stream: true,
      },
      // The turn loop retries, so that it can tell the user and stop when asked.
      { signal: request.signal, maxRetries: 0 },
    )

    const steps: Step[] = []
    const argumentText = new Map<number, string>()
    const usage: Usage = { input: 0, cached: 0, thought: 0, output: 0 }
    let context = 0
    let status = ''
    let offset = 0 // the SDK continues long replies in several "hops", each counting steps from 0

    for await (const event of events) {
      heard()
      if (event.event_type === 'interaction.created') {
        offset = steps.length
      } else if (event.event_type === 'step.start') {
        steps[offset + event.index] = structuredClone(event.step)
      } else if (event.event_type === 'step.delta') {
        const index = offset + event.index
        const step = steps[index]
        const delta = event.delta
        if (step?.type === 'model_output' && delta.type === 'text') {
          const last = step.content?.at(-1)
          if (last?.type === 'text') last.text += delta.text
          else (step.content ??= []).push({ type: 'text', text: delta.text })
          request.onText(delta.text)
        } else if (step?.type === 'thought' && delta.type === 'thought_signature') {
          step.signature = (step.signature ?? '') + (delta.signature ?? '')
        } else if (step?.type === 'thought' && delta.type === 'thought_summary' && delta.content) {
          ;(step.summary ??= []).push(delta.content as never)
        } else if (step?.type === 'function_call' && delta.type === 'arguments_delta') {
          argumentText.set(index, (argumentText.get(index) ?? '') + (delta.arguments ?? ''))
        }
      } else if (event.event_type === 'interaction.completed') {
        status = event.interaction.status
        const u = event.interaction.usage
        usage.input += count(u?.total_input_tokens)
        usage.cached += count(u?.total_cached_tokens)
        usage.thought += count(u?.total_thought_tokens)
        usage.output += count(u?.total_output_tokens)
        context = count(u?.total_input_tokens) + count(u?.total_thought_tokens) + count(u?.total_output_tokens)
      } else if (event.event_type === 'error') {
        throw new ModelError(classify(undefined, event.error), event.error?.message ?? 'The model stream failed')
      }
    }

    if (status === 'incomplete') return { steps: [], cutOff: true, usage, context }
    // Anything else means the connection dropped early. Nothing from it may be stored.
    if (status !== 'completed' && status !== 'requires_action') {
      throw new ModelError('busy', `The model reply ended early (${status || 'no status'})`)
    }
    for (const [index, text] of argumentText) {
      try {
        ;(steps[index] as FunctionCall).arguments = JSON.parse(text)
      } catch (cause) {
        throw new ModelError('busy', 'The model sent a tool request that could not be read', cause)
      }
    }
    // Model steps must be stored exactly as received, so one that Postgres can't hold is asked for again.
    let bad = false
    JSON.stringify(steps, (_, value) => (typeof value === 'string' && (value.includes('\0') || !value.isWellFormed()) && (bad = true), value))
    if (bad) throw new ModelError('busy', 'The model sent characters that cannot be stored')
    return { steps: steps.filter(Boolean), cutOff: false, usage, context }
  }

  return { name: options.model, reply }
}
