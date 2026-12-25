// A real build through the real API: Gemini, E2B and the local database. Uses quota, so run it by hand:
//   node --env-file=../.env --env-file=../.env.local src/live.check.ts
// It also kills the API mid-turn (F25) and checks that the work survives.
import assert from 'node:assert/strict'
import { type ChildProcess, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { createClient } from '@supabase/supabase-js'

const { SUPABASE_URL: url = '', SUPABASE_SECRET_KEY: secret = '', VITE_SUPABASE_PUBLISHABLE_KEY: publishable = '' } = process.env
assert.match(url, /127\.0\.0\.1|localhost/, 'Only runs against a local database')
const admin = createClient(url, secret, { auth: { persistSession: false } })
const email = `${randomUUID()}@example.com`
const userId = (await admin.auth.admin.createUser({ email, password: 'local-test-1', email_confirm: true })).data.user!.id
await admin.from('profiles').insert({ user_id: userId, prompts_left: 3 })
const { data } = await createClient(url, publishable, { auth: { persistSession: false } }).auth.signInWithPassword({ email, password: 'local-test-1' })
const token = data.session!.access_token

const base = 'http://127.0.0.1:3999'
async function boot(): Promise<ChildProcess> {
  const child = spawn(process.execPath, ['src/index.ts'], { env: { ...process.env, PORT: '3999' }, stdio: ['ignore', 'pipe', 'inherit'] })
  child.stdout!.on('data', (line) => process.stdout.write(`  api: ${line}`))
  for (let i = 0; i < 50; i++) {
    if (await fetch(`${base}/health`).then((r) => r.ok, () => false)) return child
    await sleep(200)
  }
  throw new Error('The API did not start')
}
const send = async (method: string, path: string, body?: object) => {
  const response = await fetch(base + path, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
  assert.ok(response.ok, `${method} ${path}: ${response.status} ${await response.clone().text()}`)
  return response.status === 204 ? null : response.json()
}
async function follow(turn: string, until: (event: any) => boolean = () => false) {
  const response = await fetch(`${base}/turns/${turn}/stream`, { headers: { authorization: `Bearer ${token}` } })
  let buffer = ''
  for await (const chunk of response.body!.pipeThrough(new TextDecoderStream())) {
    buffer += chunk
    const parts = buffer.split('\n\n')
    buffer = parts.pop()!
    for (const part of parts.filter((p) => p.startsWith('data: '))) {
      const event = JSON.parse(part.slice(6))
      if (event.type === 'end' || until(event)) return event
    }
  }
}

let server = await boot()
let project = ''
try {
  const start = Date.now()
  const at = () => `${((Date.now() - start) / 1000).toFixed(1)}s`
  const created = await send('POST', '/projects', { message: 'Build a small unit converter for kilometres and miles' })
  project = created.project_id
  await follow(created.turn_id, (event) => event.type === 'state' && event.state.entries.length > 0)
  console.log(`First visible step after ${at()}`)
  await follow(created.turn_id, (event) => event.type === 'state' && event.state.entries.some((e: any) => e.name === 'write_files'))
  await sleep(1_500)
  server.kill('SIGKILL')
  console.log(`Killed the API at ${at()}`)
  server = await boot()
  let state = await send('GET', `/projects/${project}`)
  assert.equal(state.turns[0].status, 'interrupted')
  assert.equal((await send('GET', '/me')).prompts_left, 3)
  const { url: preview } = await send('POST', `/projects/${project}/preview`)
  assert.equal((await fetch(preview)).status, 200)
  state = await send('GET', `/projects/${project}`)
  console.log(`Recovered versions: ${state.versions.map((v: any) => v.label)}`)

  const next = await send('POST', `/projects/${project}/turns`, { message: 'Carry on and finish it' })
  const end = await follow(next.turn_id)
  state = await send('GET', `/projects/${project}`)
  console.log(`Finished at ${at()}: ${end.status} ${end.code ?? ''}; versions: ${state.versions.map((v: any) => `${v.number} ${v.checks_passed ? 'passed' : 'has errors'}`).join(', ')}`)
  console.log(state.turns.at(-1).entries.at(-1).text)
  assert.equal(end.status, 'done')
  assert.ok(state.versions.at(-1).checks_passed)
  assert.equal((await send('GET', '/me')).prompts_left, 2)
  const usage = await admin.from('usage_events').select('input_tokens').eq('user_id', userId)
  console.log(`${usage.data!.length} model requests recorded`)
  assert.ok(usage.data!.length > 0)
} finally {
  server.kill()
  const { data: row } = await admin.from('projects').select('sandbox_id').eq('id', project).maybeSingle()
  if (row?.sandbox_id) await (await import('e2b')).Sandbox.kill(row.sandbox_id)
  await admin.auth.admin.deleteUser(userId)
}
