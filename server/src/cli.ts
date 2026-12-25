// Usage: node --env-file=../.env src/cli.ts <folder> "<message>"
// Runs one turn against a local folder. Run it again with the same folder to continue the chat.
import { appendFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileConversation } from './agent/conversation.ts'
import { geminiModel } from './agent/model.ts'
import { runTurn } from './agent/turn.ts'
import { localWorkspace } from './agent/workspace.ts'
import { codes } from './codes.ts'
import { limits } from './limits.ts'
import { buildErrors, ensureProject } from './project.ts'

const [folderArg, message] = process.argv.slice(2)
if (!folderArg || !message) {
  console.error('Usage: node --env-file=../.env src/cli.ts <folder> "<message>"')
  process.exit(1)
}
const folder = resolve(folderArg)
const model = geminiModel({ apiKey: process.env.GEMINI_API_KEY ?? '', model: process.env.BUILD_MODEL ?? 'gemini-helium', thinking: process.env.BUILD_THINKING })
await ensureProject(folder)

const stop = new AbortController()
process.once('SIGINT', () => stop.abort())

const result = await runTurn({
  model,
  workspace: localWorkspace(folder),
  // Beside the project, not in it, so the agent can't read or change its own history.
  conversation: fileConversation(`${folder}.conversation.jsonl`),
  limits,
  message,
  signal: stop.signal,
  emit(event) {
    if (event.type === 'text') process.stdout.write(event.text)
    if (event.type === 'retry') console.log(`\n[trying again] ${event.reason ?? ''}`)
    if (event.type === 'tool') console.log(`\n> ${event.name} ${event.paths.join(' ')}`)
    if (event.type === 'usage') {
      const line = { at: new Date().toISOString(), model: model.name, ...event.usage }
      void appendFile(`${folder}.usage.jsonl`, `${JSON.stringify(line)}\n`)
    }
  },
})
console.log(`\n\n[${result.status}${result.code ? `: ${result.code}` : ''}] ${result.code ? codes[result.code] : ''}`)
const errors = await buildErrors(folder)
console.log(errors ? `Build failed:\n${errors}` : 'Build passed.')
process.exit(errors || result.status === 'failed' ? 1 : 0)
