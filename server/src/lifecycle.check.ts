// Live checks of snapshots and the sandbox lifecycle (F15, F16, F18, F19, F35). Run by hand:
//   node --env-file=../.env src/lifecycle.check.ts
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { Sandbox } from 'e2b'
import { connectSandbox, createSandbox, cycleIfOld, exec, packFiles, previewUrl, sandboxWorkspace, SlotsBusyError, unpackFiles } from './sandbox.ts'

const signal = new AbortController().signal
const ids: string[] = []
const make = async () => { const s = await createSandbox(); ids.push(s.sandboxId); return s }
const app = (text: string) => `export default function App() { return <h1>${text}</h1> }\n`
async function served(sandbox: Sandbox, text: string) {
  for (let i = 0; i < 40; i++) {
    const response = await fetch(`${previewUrl(sandbox)}/src/App.tsx`)
    if (response.status === 200 && (await response.text()).includes(text)) return
    await sleep(500)
  }
  throw new Error(`The preview never showed "${text}"`)
}
async function check(name: string, body: () => Promise<string | void>) {
  const start = Date.now()
  try {
    console.log(`ok    ${name} ${(await body()) ?? ''} [${((Date.now() - start) / 1000).toFixed(1)}s]`)
  } catch (error) {
    process.exitCode = 1
    console.log(`FAIL  ${name}\n      ${(error as Error).stack}`)
  }
}

try {
  await Promise.all([
    check('F15: an idle sandbox pauses by itself, then resumes with its files and preview', async () => {
      const sandbox = await make()
      await sandboxWorkspace(sandbox).write('src/App.tsx', app('kept'))
      await sandbox.setTimeout(3_000)
      let state = ''
      for (let i = 0; i < 40 && state !== 'paused'; i++) { await sleep(1_000); state = (await Sandbox.getInfo(sandbox.sandboxId)).state }
      assert.equal(state, 'paused')
      const start = Date.now()
      const again = await connectSandbox(sandbox.sandboxId)
      assert.ok(again)
      await served(again, 'kept')
      return `(resumed in ${Date.now() - start} ms)`
    }),
    check('F19: an old sandbox is paused and resumed, which resets its clock', async () => {
      const sandbox = await make()
      const before = (await sandbox.getInfo()).startedAt
      assert.equal(await cycleIfOld(sandbox), sandbox)
      const cycled = await cycleIfOld(sandbox, 0)
      const after = (await cycled.getInfo()).startedAt
      assert.ok(after > before, `clock did not move: ${before.toISOString()} -> ${after.toISOString()}`)
      await served(cycled, 'Your app will appear here')
    }),
    check('F16/F35: a lost sandbox is rebuilt from its snapshot, packages included', async () => {
      const first = await make()
      const files = sandboxWorkspace(first)
      await files.write('src/App.tsx', `import { format } from 'date-fns'\nexport default function App() { return <h1>rebuilt {format(0, 'yyyy')}</h1> }\n`)
      await files.addPackages(['date-fns'], signal)
      const saved = await packFiles(first)
      assert.equal((await packFiles(first)).hash, saved.hash, 'packing twice should give the same hash')
      await files.write('src/later.ts', 'export {}')
      const later = await packFiles(first)
      assert.notEqual(later.hash, saved.hash)
      await first.kill()
      assert.equal(await connectSandbox(first.sandboxId), null)

      const second = await make()
      await unpackFiles(second, later.bytes)
      await unpackFiles(second, saved.bytes) // going back must remove src/later.ts
      const restored = sandboxWorkspace(second)
      assert.ok(!(await restored.list()).includes('src/later.ts'))
      assert.equal(await restored.errors(signal), '')
      await served(second, 'rebuilt')
      assert.equal((await packFiles(second)).hash, saved.hash, 'the restored files should be identical')
      return `(${saved.bytes.length} bytes)`
    }),
  ])
  await check('F18: with every slot taken, a new sandbox is refused', async () => {
    await assert.rejects(createSandbox(1), SlotsBusyError)
  })
  await check('no links can be made through the workspace', async () => {
    const sandbox = await connectSandbox(ids.at(-1)!)
    assert.equal((await exec(sandbox!, 'find . -type l -not -path "./node_modules/*" | wc -l')).output.trim(), '0')
  })
} finally {
  await Promise.all(ids.map((id) => Sandbox.kill(id)))
}
