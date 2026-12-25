// Records a real build for the public page, and saves the finished app beside it. Run with the API and local database up:
//   node --env-file=../.env --env-file=../.env.local src/record-example.ts <slug> "<prompt>" <login token>
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Sandbox } from 'e2b'
import { buildFiles } from './sandbox.ts'
import { createStore } from './store.ts'

const [slug, message, token] = process.argv.slice(2)
if (!slug || !message || !token) throw new Error('Usage: record-example.ts <slug> "<prompt>" <login token>')
const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' }
const api = 'http://localhost:3000'
const created = await fetch(`${api}/projects`, { method: 'POST', headers, body: JSON.stringify({ message }) })
if (!created.ok) throw new Error(await created.text())
const { project_id, turn_id } = (await created.json()) as { project_id: string; turn_id: string }

const start = Date.now()
const events: { at: number; event: any }[] = []
let buffer = ''
const stream = await fetch(`${api}/turns/${turn_id}/stream`, { headers })
for await (const chunk of stream.body!.pipeThrough(new TextDecoderStream())) {
  buffer += chunk
  const parts = buffer.split('\n\n')
  buffer = parts.pop()!
  for (const part of parts) {
    if (!part.startsWith('data: ')) continue
    const event = JSON.parse(part.slice(6))
    if (event.type === 'state') event.state.preview = null // the page shows the saved app instead
    events.push({ at: Date.now() - start, event })
  }
}

const store = createStore(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!)
const project = await store.project(project_id)
const [version] = await store.versions(project_id)
const end = events.at(-1)?.event
console.log(`${slug}: ${end?.status} ${end?.code ?? ''} after ${Math.round((Date.now() - start) / 1000)} s, checks ${version?.checks_passed ? 'passed' : 'FAILED'}`)
// Relative addresses, because the app is served from a folder.
const files = await buildFiles(await Sandbox.connect(project!.sandbox_id!), './')
if (typeof files === 'string') throw new Error(files)
const web = fileURLToPath(new URL('../../web/', import.meta.url))
await rm(`${web}public/examples/${slug}`, { recursive: true, force: true })
for (const [path, bytes] of files) {
  const target = `${web}public/examples/${slug}/${path}`
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, bytes)
}
await mkdir(`${web}src/demo`, { recursive: true })
await writeFile(`${web}src/demo/${slug}.json`, `${JSON.stringify({ message, size: version?.size_bytes, events })}\n`)
