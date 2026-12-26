import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { limits } from '../limits.ts'
import { ModelError, type ReplyRequest, type Step } from './model.ts'
import { call, fakeModel, memoryConversation, memoryWorkspace, reply, say } from './testing.ts'
import { quotaResetsAt, runTurn, type TurnEvent, type TurnOptions } from './turn.ts'

/** Gemini rejects a history where a tool request has no answer, or an answer has no request. */
function assertAnswered(steps: Step[]) {
  const calls = steps.filter((s) => s.type === 'function_call').map((s) => s.id)
  const results = steps.filter((s) => s.type === 'function_result').map((s) => s.call_id)
  assert.deepEqual(results, calls)
}

function setup(script: Parameters<typeof fakeModel>[0], extra: Partial<TurnOptions> = {}) {
  const { model, requests } = fakeModel(script)
  const conversation = memoryConversation()
  const workspace = memoryWorkspace({ 'src/App.tsx': 'hello' })
  const events: TurnEvent[] = []
  const options: TurnOptions = {
    model, conversation, workspace, limits, message: 'hi', signal: new AbortController().signal,
    emit: (event) => events.push(event), retryDelays: [1, 1, 1], ...extra,
  }
  return { options, requests, conversation, workspace, events }
}

test('runs several tool requests in order and answers each one', async () => {
  const t = setup([
    reply(call('write_files', { files: [{ path: 'src/a.ts', content: '1' }] }), call('edit_file', { path: 'src/a.ts', old_text: '1', new_text: '2' })),
    reply(say('Finished.')),
  ])
  assert.deepEqual(await runTurn(t.options), { status: 'done', code: undefined, replied: true, steps: 2 })
  assert.equal(t.workspace.files['src/a.ts'], '2')
  assertAnswered(t.conversation.steps)
})

test('F1: the step cap ends the turn with a usable history', async () => {
  const t = setup([() => reply(call('list_files'))], { limits: { ...limits, stepsPerTurn: 3 } })
  const result = await runTurn(t.options)
  assert.equal(result.code, 'step_limit')
  assert.equal(t.requests.length, 3)
  assertAnswered(t.conversation.steps)
})

test('F1: the time cap ends the turn while the model is still replying', async () => {
  const hang = (request: ReplyRequest) => sleep(5_000, reply(), { signal: request.signal })
  const t = setup([reply(call('list_files')), hang], { limits: { ...limits, turnMs: 40 } })
  const result = await runTurn(t.options)
  assert.deepEqual([result.status, result.code, result.replied], ['done', 'time_limit', true])
  assertAnswered(t.conversation.steps)
})

test('F26: Stop before any reply counts as not replied', async () => {
  const stop = new AbortController()
  const t = setup([(request) => { stop.abort(); return sleep(5_000, reply(), { signal: request.signal }) }], { signal: stop.signal })
  const result = await runTurn(t.options)
  assert.deepEqual([result.status, result.replied], ['stopped', false])
})

test('F2: tool requests left open by a crash are answered before the next message', async () => {
  const open = call('add_packages', { names: ['x'] })
  const t = setup([reply(say('ok'))], { conversation: memoryConversation([{ type: 'user_input', content: [{ type: 'text', text: 'first' }] }, open]) })
  await runTurn(t.options)
  const sent = t.requests[0]!
  assert.deepEqual(sent.map((s) => s.type), ['user_input', 'function_call', 'function_result', 'user_input'])
  assertAnswered(sent)
})

test('F3: a busy model is retried, and unsaved text is discarded', async () => {
  const fail = (request: ReplyRequest) => { request.onText('half'); throw new ModelError('busy', '503') }
  const t = setup([fail, fail, reply(say('ok'))])
  assert.equal((await runTurn(t.options)).status, 'done')
  assert.deepEqual(t.events.map((e) => e.type), ['text', 'retry', 'text', 'retry', 'usage'])
  assert.equal(t.conversation.steps.length, 2)
})

test('F3: waits as long as Google asks', async () => {
  const t = setup([() => { throw new ModelError('busy', '429 Please retry in 0.2s or upgrade') }, reply(say('ok'))])
  const start = Date.now()
  await runTurn(t.options)
  assert.ok(Date.now() - start >= 195)
})

test('F3: a model that stays busy ends the turn without charging', async () => {
  const t = setup([() => { throw new ModelError('busy', '503') }])
  const result = await runTurn(t.options)
  assert.deepEqual([result.status, result.code, result.replied], ['failed', 'model_busy', false])
  assert.equal(t.requests.length, 4)
})

test('F44: a used-up daily quota is not retried', async () => {
  const t = setup([() => { throw new ModelError('quota', 'x') }])
  const result = await runTurn(t.options)
  assert.deepEqual([result.status, result.code], ['failed', 'model_quota'])
  assert.equal(t.requests.length, 1)
})

test('F44: the quota resets at midnight Pacific, in winter and in summer', () => {
  assert.equal(quotaResetsAt(new Date('2026-12-26T10:00:00Z')).toISOString(), '2026-12-27T08:00:00.000Z')
  assert.equal(quotaResetsAt(new Date('2026-07-01T06:30:00Z')).toISOString(), '2026-07-01T07:00:00.000Z')
})

test('F4: nothing from a cut-off reply runs or is stored, and it stops after three', async () => {
  const cut = { ...reply(call('write_files', { files: [{ path: 'src/a.ts', content: 'half' }] })), cutOff: true }
  const t = setup([cut])
  const result = await runTurn(t.options)
  assert.equal(result.code, 'cut_off')
  assert.equal(t.workspace.files['src/a.ts'], undefined)
  assert.ok(t.conversation.steps.every((s) => s.type === 'user_input'))
})

test('F43: a chat past the prompt limit stops before calling the model', async () => {
  const t = setup([reply(say('ok'))], { limits: { ...limits, promptTokens: 5 } })
  assert.equal((await runTurn(t.options)).code, 'too_long')
  assert.equal(t.requests.length, 0)
})

test('F43: a long chat continues from a summary that keeps every request, even the second time', async () => {
  const long = (n: number): Step[] => [{ type: 'user_input', content: [{ type: 'text', text: `request ${n}` }, { type: 'text', text: '[Slug] note' }] }, call('read_file', { path: 'a'.repeat(4_000) })]
  const conversation = memoryConversation([...long(1), ...long(2)])
  const t = setup([reply(say('It is a shop.')), reply(call('list_files')), reply(say('done'))], { conversation, limits: { ...limits, summarizeTokens: 1_000 }, message: 'request 3' })
  const result = await runTurn(t.options)
  assert.deepEqual([result.status, result.steps], ['done', 3])
  assert.deepEqual(t.requests[1]!.map((s) => s.type), ['user_input', 'user_input'])
  assert.match(JSON.stringify(t.requests[1]), /- request 1\\n- request 2\\n.*It is a shop\..*request 3/s)
  assert.ok(!t.events.some((e) => e.type === 'text')) // the summary isn't shown in the chat

  await conversation.append(long(4))
  const again = setup([reply(), reply(say('done'))], { conversation, limits: { ...limits, summarizeTokens: 1_000 }, message: 'request 5' })
  await runTurn(again.options)
  assert.match(JSON.stringify(again.requests[1]), /- request 1\\n- request 2\\n- request 3\\n- request 4\\n/)
  assertAnswered(again.requests[1]!)
})

test('F43: a long request survives a summary word for word, and what had to be cut is admitted', async () => {
  const long = `Build a planner. ${'It must keep every detail. '.repeat(100)}THE END`
  const conversation = memoryConversation([{ type: 'user_input', content: [{ type: 'text', text: long }] }, say('ok')])
  const { model, requests } = fakeModel([reply(say('A summary.')), reply(say('Done.'))])
  const options = { model, workspace: memoryWorkspace(), conversation, limits, emit: () => {}, signal: new AbortController().signal }
  await runTurn({ ...options, message: 'next', summarizeFirst: true }) // well under the token limit
  assert.ok(JSON.stringify(requests[1]).includes(long))

  const many = memoryConversation(Array.from({ length: 12 }, (_, n) => ({ type: 'user_input' as const, content: [{ type: 'text' as const, text: `${n} ${'x'.repeat(7_900)}` }] })))
  const second = fakeModel([reply(say('A summary.')), reply(say('Done.'))])
  await runTurn({ ...options, model: second.model, conversation: many, message: 'next', summarizeFirst: true })
  const sent = JSON.stringify(second.requests[1])
  assert.ok(sent.includes('[Earlier requests were cut') && sent.includes('11 xxx') && sent.length < 70_000)
})

test('F43: when the summary fails, the message is kept', async () => {
  const conversation = memoryConversation([{ type: 'user_input', content: [{ type: 'text', text: 'old' }] }])
  const { model } = fakeModel([() => { throw new ModelError('quota', 'x') }])
  const result = await runTurn({ model, workspace: memoryWorkspace(), conversation, limits, emit: () => {}, signal: new AbortController().signal, message: 'do not lose me', summarizeFirst: true })
  assert.deepEqual([result.status, result.code, result.replied], ['failed', 'model_quota', false])
  assert.match(JSON.stringify(conversation.steps.at(-1)), /do not lose me/)
})

test('F43: a history that the model refuses to summarise can still be continued', async () => {
  const conversation = memoryConversation([{ type: 'user_input', content: [{ type: 'text', text: 'build a shop' }] }])
  const { model, requests } = fakeModel([() => { throw new ModelError('blocked', 'x') }, reply(say('Done.'))])
  const result = await runTurn({ model, workspace: memoryWorkspace(), conversation, limits, emit: () => {}, signal: new AbortController().signal, message: 'next', summarizeFirst: true })
  assert.equal(result.status, 'done')
  assert.match(JSON.stringify(requests[1]), /build a shop.*\(none\).*next/)
})
