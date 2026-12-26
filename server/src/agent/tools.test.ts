import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { FunctionCall } from './model.ts'
import { call, memoryWorkspace } from './testing.ts'
import { runTool } from './tools.ts'
import { localWorkspace, run, type Workspace } from './workspace.ts'

const signal = new AbortController().signal
async function use(workspace: Workspace, name: string, args: Record<string, unknown>) {
  const result = await runTool(call(name, args) as FunctionCall, workspace, signal)
  return { error: result.is_error, text: (result.result as { text: string }[])[0]!.text }
}

test('F5: edits need exactly one match and explain a miss', async () => {
  const workspace = memoryWorkspace({ 'src/a.tsx': 'const a = 1\nconst total = price * count\nconst a = 1\n' })
  const miss = await use(workspace, 'edit_file', { path: 'src/a.tsx', old_text: 'const total = price*quantity', new_text: 'x' })
  assert.ok(miss.error)
  assert.match(miss.text, /closest text is:\nconst total = price \* count/)
  const twice = await use(workspace, 'edit_file', { path: 'src/a.tsx', old_text: 'const a = 1', new_text: 'x' })
  assert.ok(twice.error)
  assert.match(twice.text, /appears 2 times/)
  assert.ok(!(await use(workspace, 'edit_file', { path: 'src/a.tsx', old_text: 'price * count', new_text: "'$&'" })).error)
  assert.match(workspace.files['src/a.tsx']!, /const total = '\$&'/)
})

test('F6: paths outside the allow-list are refused', async () => {
  const workspace = memoryWorkspace({ 'src/a.txt': '@plugin "./x.js";', 'src/ok.ts': '' })
  for (const path of ['../x', 'src/../../x', '/etc/passwd', 'C:/x', 'src\\..\\x', 'vite.config.ts', 'package.json', 'src/../vite.config.ts', 'src', 'src/', 'src/node_modules/a.js', '.env', 'public/.env.local', '', 'src/a\0.ts']) {
    assert.ok((await use(workspace, 'write_files', { files: [{ path, content: '' }] })).error, path)
    assert.ok((await use(workspace, 'rename_file', { from: 'src/ok.ts', to: path })).error, `rename to ${path}`)
  }
  assert.ok((await use(workspace, 'read_file', { path: '../../.env' })).error)
  assert.ok(!(await use(workspace, 'write_files', { files: [{ path: './src/deep/b.ts', content: '' }] })).error)
})

test('F6: Tailwind directives that load code are refused in every kind of file', async () => {
  const workspace = memoryWorkspace({ 'src/b.css': 'a{}' })
  // CSS can import any of these, so the ending doesn't matter. This got through until 2026-12-26.
  for (const path of ['src/c.css', 'src/a.ts', 'src/a.tsx', 'src/a.txt', 'public/a', 'index.html']) {
    // Tailwind drops comments before it reads the name, so "@plug/**/in" loads code too.
    for (const content of ['@plugin "./x.js";', '/* */ @config "./x.js"', '@plug/**/in "./x.js";', '@/*a*//* * */c/**/onfig "./x.js"']) assert.ok((await use(workspace, 'write_files', { files: [{ path, content }] })).error, path)
  }
  assert.ok((await use(workspace, 'edit_file', { path: 'src/b.css', old_text: 'a{}', new_text: '@config "x";' })).error)
})

test('F6: the check stays fast on text made to slow it down', async () => {
  const start = Date.now()
  for (const content of ['@/*'.repeat(60_000), `${'@/*'.repeat(60_000)}*/`, '@/**/'.repeat(40_000), '/*@*/'.repeat(40_000)]) await use(memoryWorkspace(), 'write_files', { files: [{ path: 'src/a.css', content }] })
  for (const content of ['&#'.repeat(90_000), '&commat;/*'.repeat(18_000)]) await use(memoryWorkspace(), 'write_files', { files: [{ path: 'index.html', content }] })
  assert.ok(Date.now() - start < 1_000, `took ${Date.now() - start} ms`)
  assert.ok((await use(memoryWorkspace(), 'write_files', { files: [{ path: 'src/a.css', content: 'a{content:"/*"} @plugin "./x.js"; /* */' }] })).error)
})

test('F6: encoded CSS, which Vite decodes and builds, is refused in HTML', async () => {
  const hidden = `<div style="&#64;plugin './src/x.js'; background:url(x)"></div>`
  const workspace = memoryWorkspace({ 'index.html': '<p>' })
  for (const content of [hidden, hidden.replace(' style="', "/STYLE = '").replace(')"', ")'").replaceAll("'./src/x.js'", 'x'), '<p style=&commat;plugin>', '<svg><style>&#64;plugin "./x";</style></svg>', '<svg><style>@&#112;lugin "./x";</style></svg>', '<svg><style>&#x40&sol;&ast;x*/config "./x";</style></svg>']) assert.ok((await use(workspace, 'write_files', { files: [{ path: 'index.html', content }] })).error, content)
  assert.ok((await use(workspace, 'edit_file', { path: 'index.html', old_text: '<p>', new_text: hidden })).error)
  assert.ok(!(await use(workspace, 'write_files', { files: [{ path: 'src/a.txt', content: hidden }] })).error)
  assert.ok((await use(workspace, 'rename_file', { from: 'src/a.txt', to: 'index.html' })).error)
  assert.ok(!(await use(workspace, 'write_files', { files: [{ path: 'index.html', content: '<p style="font-family:&quot;Arial&quot;">Fish &amp; chips &#128512; &#99999999;</p>' }, { path: 'src/A.tsx', content: 'const a = <p style={open&&big} />' }] })).error)
})

test('F6: one refused file means none are written', async () => {
  const workspace = memoryWorkspace()
  const files = [{ path: 'src/ok.ts', content: '' }, { path: 'vite.config.ts', content: '' }]
  assert.ok((await use(workspace, 'write_files', { files })).error)
  assert.deepEqual(workspace.files, {})
  for (const bad of [undefined, [], 'x', [null], ['x']]) assert.ok((await use(workspace, 'write_files', { files: bad })).error)
})

test('F6: links are refused on a real disk', async () => {
  const root = await mkdtemp(join(tmpdir(), 'slug-'))
  const outside = await mkdtemp(join(tmpdir(), 'slug-out-'))
  await mkdir(join(root, 'src'))
  await writeFile(join(root, 'vite.config.ts'), 'safe')
  await symlink(outside, join(root, 'src/out'))
  await symlink(join(root, 'vite.config.ts'), join(root, 'src/config.ts'))
  const workspace = localWorkspace(root)
  assert.ok((await use(workspace, 'write_files', { files: [{ path: 'src/out/a.ts', content: 'x' }] })).error)
  assert.ok((await use(workspace, 'write_files', { files: [{ path: 'src/config.ts', content: 'x' }] })).error)
  assert.equal(await readFile(join(root, 'vite.config.ts'), 'utf8'), 'safe')
  assert.ok(!(await use(workspace, 'write_files', { files: [{ path: 'src/new/a.ts', content: 'x' }] })).error)
  assert.equal((await use(workspace, 'read_file', { path: 'src/new/a.ts' })).text, 'x')
  assert.match((await use(workspace, 'read_file', { path: 'src/none.ts' })).text, /doesn't exist/)
  await writeFile(join(root, 'src/file.ts'), 'x')
  for (const [name, args] of [['delete_file', { path: 'src/new' }], ['read_file', { path: 'src/file.ts/x' }], ['write_files', { files: [{ path: 'src/file.ts/x.ts', content: '' }] }], ['write_files', { files: [{ path: 'src/new', content: '' }] }], ['rename_file', { from: 'src/file.ts', to: 'src/new/a.ts/b.ts' }]] as const) assert.ok((await use(workspace, name, args)).error, name)
  await writeFile(join(root, '.env.local'), 'KEY=very-secret')
  assert.doesNotMatch((await use(workspace, 'search_files', { query: 'key' })).text + (await use(workspace, 'list_files', {})).text, /secret|\.env/)
})

test('F13: only plain package names are accepted', async () => {
  const workspace = memoryWorkspace()
  for (const name of ['--registry=http://x', '-g', 'git+https://x/y', 'https://x/y.tgz', './local', '../x', 'a/b', 'a@npm:b', 'react@18', 'x y', '']) {
    assert.ok((await use(workspace, 'add_packages', { names: [name] })).error, name)
  }
  assert.ok((await use(workspace, 'add_packages', { names: 'zod' })).error)
  assert.ok(!(await use(workspace, 'add_packages', { names: ['date-fns', '@radix-ui/react-dialog'] })).error)
})

test('wrong argument types and unknown tools come back as errors', async () => {
  const workspace = memoryWorkspace()
  assert.ok((await use(workspace, 'write_files', { files: [{ path: 'src/a.ts' }] })).error)
  assert.ok((await use(workspace, 'run_command', { command: 'ls' })).error)
})

test('child processes never see Slug secrets', async () => {
  process.env.GEMINI_API_KEY ??= 'secret'
  const { output } = await run(tmpdir(), process.execPath, ['-e', 'console.log(Object.keys(process.env).join())'])
  assert.doesNotMatch(output, /GEMINI|E2B|SUPABASE|CLOUDFLARE/)
})
