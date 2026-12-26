import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { geminiModel, type ModelError, type ReplyRequest } from './model.ts'

type Answer = { status?: number; body?: unknown; events?: object[]; hang?: boolean }

/** A stand-in for Gemini that plays one answer per request. */
async function against(answers: Answer[], use: (reply: (r?: Partial<ReplyRequest>) => ReturnType<ReturnType<typeof geminiModel>['reply']>, seen: any[]) => Promise<void>) {
  const seen: any[] = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    seen.push(JSON.parse(body))
    const answer = answers[seen.length - 1] ?? answers.at(-1)!
    if (answer.events) {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      for (const event of answer.events) res.write(`event: ${(event as any).event_type}\ndata: ${JSON.stringify(event)}\n\n`)
      if (!answer.hang) res.end()
    } else {
      res.writeHead(answer.status ?? 200, { 'content-type': 'application/json' }).end(JSON.stringify(answer.body))
    }
  }).listen(0)
  await once(server, 'listening')
  const model = geminiModel({ apiKey: 'test', model: 'gemini-test', baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}` })
  try {
    await use((r) => model.reply({ system: 's', tools: [], steps: [], maxOutputTokens: 9, silenceMs: 2_000, signal: new AbortController().signal, onText: () => {}, ...r }), seen)
  } finally {
    server.closeAllConnections()
    server.close()
  }
}

const created = { event_type: 'interaction.created', interaction: { id: 'i', status: 'in_progress' } }
const completed = (status: string) => ({ event_type: 'interaction.completed', interaction: { id: 'i', status, usage: { total_input_tokens: 5, total_cached_tokens: 1, total_thought_tokens: 2, total_output_tokens: 3 } } })
const toolEvents = (json: string) => [
  created,
  { event_type: 'step.start', index: 0, step: { type: 'thought' } },
  { event_type: 'step.delta', index: 0, delta: { type: 'thought_signature', signature: 'sig' } },
  { event_type: 'step.start', index: 1, step: { type: 'function_call', id: 'c', name: 'read_file', arguments: {} } },
  { event_type: 'step.delta', index: 1, delta: { type: 'arguments_delta', arguments: json.slice(0, 6) } },
  { event_type: 'step.delta', index: 1, delta: { type: 'arguments_delta', arguments: json.slice(6) } },
]

test('rebuilds thought and tool steps from the stream, and stores nothing at Google', async () => {
  await against([{ events: [...toolEvents('{"path":"a"}'), completed('requires_action')] }], async (reply, seen) => {
    const result = await reply()
    assert.deepEqual(result.steps, [
      { type: 'thought', signature: 'sig' },
      { type: 'function_call', id: 'c', name: 'read_file', arguments: { path: 'a' } },
    ])
    assert.deepEqual(result.usage, { input: 5, cached: 1, thought: 2, output: 3 })
    assert.equal(seen[0].store, false)
  })
})

test('a reply that took two requests counts both for usage, but only the last for the conversation length', async () => {
  await against([{ events: [created, completed('in_progress'), created, { event_type: 'step.start', index: 0, step: { type: 'model_output', content: [] } }, completed('completed')] }], async (reply) => {
    const result = await reply()
    assert.deepEqual([result.usage.input, result.context], [10, 10])
  })
})

test('F4: an incomplete reply is reported as cut off, with no steps', async () => {
  await against([{ events: [...toolEvents('{"path":"a'), completed('incomplete')] }], async (reply) => {
    const result = await reply()
    assert.deepEqual([result.cutOff, result.steps], [true, []])
  })
})

test('F3: a stream that ends early is an error, not a short answer', async () => {
  await against([{ events: toolEvents('{"path":"a"}') }], async (reply) => {
    await assert.rejects(reply(), (e: ModelError) => e.kind === 'busy')
  })
})

test('F3: a model that goes silent is dropped as busy', async () => {
  await against([{ events: [created], hang: true }], async (reply) => {
    await assert.rejects(reply({ silenceMs: 50 }), (e: ModelError) => e.kind === 'busy' && /stopped responding/.test(e.message))
  })
})

for (const [name, answer, kind] of [
  ['rate limit', { status: 429, body: { error: { code: 'rate_limit_exceeded', message: 'x' } } }, 'busy'],
  ['overload', { status: 503, body: { error: { code: 'service_unavailable', message: 'x' } } }, 'busy'],
  ['daily quota', { status: 429, body: { error: { code: 'quota_exceeded', message: 'x' } } }, 'quota'],
  // Copied from a real response on 2026-12-26.
  ['daily quota, as really sent', { status: 429, body: { error: { message: 'Rate limit exceeded for model gemini-helium (limit: 20 requests per day on Free Tier). Please retry in 12h56m58s or upgrade your tier at https://aistudio.google.com/rate-limit.', code: 'too_many_requests' } } }, 'quota'],
  ['per-minute limit, as really sent', { status: 429, body: { error: { message: 'Rate limit exceeded for model gemini-3.5-flash-lite (limit: 250000 input tokens per minute on Free Tier). Please retry in 55s or upgrade your tier at https://aistudio.google.com/rate-limit.', code: 'too_many_requests' } } }, 'busy'],
  ['daily quota, older body', { status: 429, body: { error: { code: 429, details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] } } }, 'quota'],
  ['bad key', { status: 403, body: { error: { code: 'permission_denied', message: 'x' } } }, 'invalid'],
  ['safety', { status: 400, body: { error: { code: 'safety', message: 'x' } } }, 'blocked'],
  ['error inside a stream', { events: [created, { event_type: 'error', error: { code: 'gateway_timeout', message: 'x' } }] }, 'busy'],
] as [string, Answer, string][]) {
  test(`F3/F44: ${name} is classified as ${kind}, with one request`, async () => {
    await against([answer], async (reply, seen) => {
      await assert.rejects(reply(), (e: ModelError) => e.kind === kind)
      assert.equal(seen.length, 1) // the SDK must not retry behind our back
    })
  })
}

test('refuses a model that is not Gemini', () => {
  assert.throws(() => geminiModel({ apiKey: 'x', model: 'claude-haiku-5-5' }), /needs a Gemini model/)
})
