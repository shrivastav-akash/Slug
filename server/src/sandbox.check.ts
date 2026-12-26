// Live checks against a real sandbox (F10, F12, F13, F14 and memory). Uses E2B credit, so run it by hand:
//   node --env-file=../.env src/sandbox.check.ts [--keep]
// With --keep the sandbox stays up for a browser check, and its preview address is printed.
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import type { FunctionCall } from './agent/model.ts'
import { call } from './agent/testing.ts'
import { runTool } from './agent/tools.ts'
import { createSandbox, exec, LOG, previewUrl, sandboxWorkspace, STOP_VITE } from './sandbox.ts'

const started = Date.now()
const sandbox = await createSandbox()
const workspace = sandboxWorkspace(sandbox)
const signal = new AbortController().signal
const url = previewUrl(sandbox)
console.log(`Sandbox ${sandbox.sandboxId} ready in ${Date.now() - started} ms\nPreview: ${url}`)

async function use(name: string, args: Record<string, unknown> = {}) {
  const result = await runTool(call(name, args) as FunctionCall, workspace, signal)
  return { error: result.is_error, text: (result.result as { text: string }[])[0]!.text }
}
async function check(name: string, body: () => Promise<string | void>) {
  try {
    console.log(`ok    ${name} ${(await body()) ?? ''}`)
  } catch (error) {
    process.exitCode = 1
    console.log(`FAIL  ${name}\n      ${(error as Error).message}`)
  }
}

try {
  await check('F10: the preview answers publicly and allows framing', async () => {
    const response = await fetch(url)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('x-frame-options'), null)
    assert.match(await response.text(), /<div id="root">/)
  })
  await check('files can be written, read, listed, moved and deleted', async () => {
    assert.ok(!(await use('write_files', { files: [{ path: 'src/deep/a.ts', content: 'export const a = 1\n' }] })).error)
    assert.equal((await use('read_file', { path: 'src/deep/a.ts' })).text, 'export const a = 1\n')
    assert.ok(!(await use('rename_file', { from: 'src/deep/a.ts', to: 'src/b.ts' })).error)
    assert.ok((await use('list_files')).text.split('\n').includes('src/b.ts'))
    assert.match((await use('search_files', { query: 'CONST A' })).text, /src\/b\.ts:1/)
    assert.ok(!(await use('delete_file', { path: 'src/b.ts' })).error)
    assert.ok((await use('delete_file', { path: 'src/b.ts' })).error)
    assert.match((await use('read_file', { path: 'src/none.ts' })).text, /doesn't exist/)
  })
  await check('mistaken paths are explained to the model, not thrown', async () => {
    for (const path of ['src', 'src/App.tsx/x.ts']) assert.match((await use('read_file', { path })).text, /can't be used as a file/, path)
    await use('write_files', { files: [{ path: 'src/dir/a.ts', content: '' }] })
    assert.match((await use('write_files', { files: [{ path: 'src/dir', content: '' }] })).text, /can't be used as a file/)
    assert.match((await use('write_files', { files: [{ path: 'src/App.tsx/x.ts', content: '' }] })).text, /can't be used as a file/)
    assert.match((await use('rename_file', { from: 'src/main.tsx', to: 'src/App.tsx/x.ts' })).text, /can't be used as a file/)
    assert.match((await use('delete_file', { path: 'src/dir' })).text, /is a folder/)
    assert.ok(!(await use('delete_file', { path: 'src/dir/a.ts' })).error)
  })
  await check('F12: a server on localhost is not reachable from outside', async () => {
    await sandbox.commands.run("node -e \"require('http').createServer((q,s)=>s.end('inside')).listen(4000,'127.0.0.1')\"", { background: true })
    await sleep(1_000)
    assert.match((await exec(sandbox, 'curl -s http://127.0.0.1:4000')).output, /inside/)
    const outside = await fetch(`https://${sandbox.getHost(4000)}`)
    assert.doesNotMatch(await outside.text(), /^inside$/)
    return `(outside gets ${outside.status})`
  })
  await check('F13: the sandbox reaches npm and nothing else', async () => {
    assert.equal((await exec(sandbox, 'curl -s -m 8 -o /dev/null https://registry.npmjs.org/react')).code, 0)
    assert.notEqual((await exec(sandbox, 'curl -s -m 5 -o /dev/null https://example.com')).code, 0)
    assert.notEqual((await exec(sandbox, 'curl -s -m 5 -o /dev/null http://1.1.1.1')).code, 0)
  })
  await check('F13: real packages install, made-up ones are explained, install scripts do not run', async () => {
    assert.ok(!(await use('add_packages', { names: ['date-fns'] })).error)
    assert.ok((await use('add_packages', { names: ['slug-no-such-package-9f3c1'] })).error)
    // esbuild has an install script; with scripts off, npm records that it was skipped by never running it.
    await exec(sandbox, `mkdir -p /tmp/evil && echo '{"name":"evil","version":"1.0.0","scripts":{"postinstall":"touch /tmp/pwned"}}' > /tmp/evil/package.json && cd /tmp/evil && npm pack --silent`)
    await exec(sandbox, 'mkdir -p /tmp/t && cd /tmp/t && npm init -y && npm install --ignore-scripts /tmp/evil/evil-1.0.0.tgz')
    assert.notEqual((await exec(sandbox, 'test -e /tmp/pwned')).code, 0)
  })
  await check('no Slug secrets are in the sandbox', async () => {
    assert.doesNotMatch((await exec(sandbox, 'env')).output, /GEMINI|SUPABASE|CLOUDFLARE|E2B_API_KEY/)
  })
  await check('type errors and CSS errors are both reported', async () => {
    assert.equal((await use('get_errors')).text, 'No errors.')
    await use('write_files', { files: [{ path: 'src/bad.ts', content: 'export const n: number = "x"\n' }] })
    assert.match((await use('get_errors')).text, /src\/bad\.ts.*TS2322/)
    await use('delete_file', { path: 'src/bad.ts' })
    await use('write_files', { files: [{ path: 'src/index.css', content: '@import "tailwindcss";\n.x { @apply no-such-class; }\n' }] })
    assert.match((await use('get_errors')).text, /no-such-class/)
    await use('write_files', { files: [{ path: 'src/index.css', content: '@import "tailwindcss";\n' }] })
  })
  await check('memory with Vite and a full check running together', async () => {
    const watch = exec(sandbox, `low=999999; for i in $(seq 1 60); do a=$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo); [ $a -lt $low ] && low=$a; sleep 0.1; done; echo $low`)
    await Promise.all([use('get_errors'), use('get_errors')])
    const total = (await exec(sandbox, `awk '/MemTotal/{print int($2/1024)}' /proc/meminfo`)).output.trim()
    const low = Number((await watch).output)
    assert.ok(low > 200, `only ${low} MB left`)
    return `(lowest free: ${low} of ${total} MB)`
  })
  await check('F14: a killed preview server comes back', async () => {
    await exec(sandbox, STOP_VITE)
    for (let i = 0; i < 30; i++) {
      await sleep(500)
      if ((await fetch(url)).status === 200) return `(after ${(i + 1) / 2} s; log: ${(await exec(sandbox, `grep -c restarting ${LOG}`)).output.trim()} restart)`
    }
    throw new Error('it never came back')
  })
} finally {
  if (!process.argv.includes('--keep')) await sandbox.kill()
}
