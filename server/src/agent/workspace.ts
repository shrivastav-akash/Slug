// Where the agent's files live: a local folder here, an E2B sandbox in production.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import { ToolError } from './paths.ts'

/** Paths given to a workspace have already passed the rules in paths.ts. */
export type Workspace = {
  list: () => Promise<string[]>
  read: (path: string) => Promise<string>
  write: (path: string, content: string) => Promise<void>
  remove: (path: string) => Promise<void>
  rename: (from: string, to: string) => Promise<void>
  addPackages: (names: string[], signal: AbortSignal) => Promise<string>
  /** Returns an empty string when there are no errors. */
  errors: (signal: AbortSignal) => Promise<string>
}

/**
 * Runs a command without a shell and without Slug's secrets: generated projects must never see them.
 */
export function run(cwd: string, command: string, args: string[], signal?: AbortSignal) {
  return new Promise<{ code: number; output: string }>((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      signal,
      env: { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, npm_config_userconfig: '/dev/null' },
    })
    let output = ''
    child.stdout.on('data', (data) => (output += data))
    child.stderr.on('data', (data) => (output += data))
    child.on('error', reject)
    child.on('close', (code) => resolve({ code: code ?? 1, output }))
  })
}

export function localWorkspace(root: string): Workspace {
  /** Follows symlinks on the part of the path that exists, then checks it is still inside the project. */
  async function locate(path: string) {
    const base = await realpath(root)
    const target = join(base, path)
    let existing = target
    while (!existsSync(existing)) existing = dirname(existing)
    const real = await realpath(existing)
    if (real !== base && !real.startsWith(base + sep)) throw new ToolError(`"${path}" is outside the project.`)
    // A link inside the project could still lead from src/ to a config file.
    if (real !== existing) throw new ToolError(`"${path}" is a link, which is not supported.`)
    return target
  }
  const missing = (path: string) => (error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') throw new ToolError(`"${path}" doesn't exist. Use list_files to see what does.`)
    if (['EISDIR', 'ERR_FS_EISDIR', 'ENOTDIR', 'EEXIST'].includes(error.code ?? '')) throw new ToolError(`"${path}" can't be used as a file. Use list_files to see the files.`)
    throw error
  }

  return {
    async list() {
      const entries = await readdir(root, { recursive: true, withFileTypes: true })
      return entries
        .filter((entry) => entry.isFile())
        .map((entry) => relative(root, join(entry.parentPath, entry.name)))
        // The same paths that cleanPath() refuses to read, because search_files reads everything listed here.
        .filter((path) => !/(^|\/)((node_modules|dist|\.git)\/|\.env)/.test(path))
        .sort()
    },
    read: async (path) => readFile(await locate(path), 'utf8').catch(missing(path)),
    async write(path, content) {
      const target = await locate(path)
      await mkdir(dirname(target), { recursive: true }).catch(missing(path))
      await writeFile(target, content).catch(missing(path))
    },
    remove: async (path) => rm(await locate(path)).catch(missing(path)),
    async rename(from, to) {
      const [source, target] = [await locate(from), await locate(to)]
      if (existsSync(target)) throw new ToolError(`"${to}" already exists.`)
      await mkdir(dirname(target), { recursive: true }).catch(missing(to))
      await rename(source, target).catch(missing(from))
    },
    async addPackages(names, signal) {
      const { code, output } = await run(root, 'npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--', ...names], signal)
      if (code !== 0) throw new ToolError(`npm could not add these packages:\n${output.slice(-2_000)}`)
      return `Added ${names.join(', ')}.`
    },
    async errors(signal) {
      // The same command as a real build, because the type check alone misses CSS mistakes.
      const { code, output } = await run(root, 'npm', ['run', 'build'], signal)
      return code === 0 ? '' : output
    },
  }
}
