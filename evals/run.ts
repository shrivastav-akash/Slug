// Usage, from server/: BUILD_MODEL=gemini-helium node --env-file=../.env ../evals/run.ts [prompt id ...]
// Runs the test prompts one at a time and adds a line per prompt to evals/results/<model>.jsonl.
// Prompts that already have a result are skipped, so a run can continue on another day when the quota runs out.
import { existsSync } from 'node:fs'
import { appendFile, mkdir, mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fileConversation } from '../server/src/agent/conversation.ts'
import { geminiModel } from '../server/src/agent/model.ts'
import { repairMessage } from '../server/src/agent/repair.ts'
import { runTurn } from '../server/src/agent/turn.ts'
import { localWorkspace } from '../server/src/agent/workspace.ts'
import { limits } from '../server/src/limits.ts'
import { buildErrors, ensureProject } from '../server/src/project.ts'
import { prompts } from './prompts.ts'

const thinking = process.env.BUILD_THINKING
const model = geminiModel({ apiKey: process.env.GEMINI_API_KEY ?? '', model: process.env.BUILD_MODEL ?? 'gemini-helium', thinking })
const name = thinking ? `${model.name}-${thinking}` : model.name
const results = fileURLToPath(new URL('results/', import.meta.url))
const file = `${results}${name}.jsonl`
await mkdir(results, { recursive: true })

const finished = new Set(existsSync(file) ? (await readFile(file, 'utf8')).split('\n').filter(Boolean).map((line) => JSON.parse(line).id) : [])
const only = process.argv.slice(2)
const root = await mkdtemp(join(tmpdir(), 'slug-evals-'))
console.log(`Projects: ${root}`)

for (const { id, messages } of prompts) {
  if (finished.has(id) || (only.length > 0 && !only.includes(id))) continue
  const folder = join(root, id)
  await ensureProject(folder)
  const total = { requests: 0, retries: 0, input: 0, cached: 0, thought: 0, output: 0 }
  const start = Date.now()
  let answer = ''
  let status = ''
  let code: string | undefined
  const send = async (message: string) => {
    const result = await runTurn({
      model,
      workspace: localWorkspace(folder),
      conversation: fileConversation(`${folder}.jsonl`),
      limits,
      message,
      signal: new AbortController().signal,
      emit(event) {
        if (event.type === 'text') answer += event.text
        if (event.type === 'retry') { total.retries++; answer = '' }
        if (event.type === 'tool') answer = ''
        if (event.type === 'usage') {
          total.requests++
          for (const key of ['input', 'cached', 'thought', 'output'] as const) total[key] += event.usage[key]
        }
      },
    })
    ;({ status, code } = result)
    return status === 'done' && !code
  }
  let repairs = 0
  let errors = ''
  for (const message of messages) {
    if (!(await send(message))) break
    // Slug's own repair loop (runner.ts): the build decides, and three rounds is the limit.
    errors = await buildErrors(folder)
    for (let round = 0; errors && round < limits.repairRounds; round++) {
      repairs++
      if (!(await send(repairMessage(errors)))) break
      errors = await buildErrors(folder)
    }
  }
  // An unavailable model says nothing about quality, so leave the prompt for a later run.
  if (status === 'failed') {
    console.log(`${id}: not scored (${code})`)
    if (code === 'model_quota') break
    continue
  }
  errors = await buildErrors(folder)
  const pass = !errors && !code
  const line = { id, pass, code, seconds: Math.round((Date.now() - start) / 1000), ...total, repairs, files: (await localWorkspace(folder).list()).filter((p) => p.startsWith('src/')).length, answer: answer.trim().slice(0, 600), errors: errors.slice(-600) || undefined, at: new Date().toISOString() }
  await appendFile(file, `${JSON.stringify(line)}\n`)
  console.log(`${id}: ${pass ? 'pass' : 'FAIL'} ${code ?? ''} ${line.seconds}s ${total.requests} requests, ${repairs} repairs, ${total.input} in`)
}
