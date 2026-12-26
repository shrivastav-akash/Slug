// The E2B sandbox: a disposable Linux machine that holds one project and serves its live preview.
import { createHash } from 'node:crypto'
import { CommandExitError, FileNotFoundError, FileType, GuestUnresponsiveError, InvalidArgumentError, Sandbox, SandboxNotFoundError, TimeoutError } from 'e2b'
import { ToolError } from './agent/paths.ts'
import type { Workspace } from './agent/workspace.ts'
import type { AppFiles } from './cloudflare.ts'
import { limits } from './limits.ts'

export const TEMPLATE = 'slug-app'
export const APP = '/home/user/app'
export const LOG = '/tmp/vite.log'
/** Slug's own files. Not /tmp, where Linux refuses to rewrite a file that another user created. */
const WORK = '/home/user/.slug'
const PORT = 5173
/** Vite's restart loop brings it straight back. The brackets stop the pattern matching this command itself. */
export const STOP_VITE = "pkill -f 'node.*[v]ite' || true"

/** Every sandbox slot is taken. Nothing was started, so nothing is charged. */
export class SlotsBusyError extends Error {}

async function requireSlot(max: number) {
  // shortcut: two starts at the same instant could both pass, which E2B's own limit of 10 leaves room for.
  const running = await Sandbox.list({ query: { state: ['running'] } }).nextItems()
  if (running.length >= max) throw new SlotsBusyError('Every sandbox slot is busy')
}

export async function createSandbox(maxRunning = limits.runningSandboxes): Promise<Sandbox> {
  await requireSlot(maxRunning)
  return Sandbox.create(TEMPLATE, {
    timeoutMs: limits.sandboxIdleMs,
    lifecycle: { onTimeout: 'pause' }, // the default is to delete everything
    network: {
      allowPublicTraffic: true, // a frame can't send the header that private previews need
      exposeLocalhostPorts: false, // only Vite, which listens on every address, can be reached
      allowOut: ['registry.npmjs.org'],
      denyOut: ({ allTraffic }) => [allTraffic],
    },
  })
}

/** Resumes a sandbox if needed. Returns null when it's gone or broken, so the caller can rebuild it. */
export async function connectSandbox(id: string, maxRunning = limits.runningSandboxes): Promise<Sandbox | null> {
  try {
    const { state } = await Sandbox.getInfo(id)
    if (state !== 'running') await requireSlot(maxRunning)
    return await Sandbox.connect(id, { timeoutMs: limits.sandboxIdleMs })
  } catch (error) {
    if (error instanceof SandboxNotFoundError) return null
    if (error instanceof GuestUnresponsiveError) {
      await Sandbox.kill(id)
      return null
    }
    throw error
  }
}

/** Resets E2B's 1-hour clock when a turn might otherwise run into it. */
export async function cycleIfOld(sandbox: Sandbox, maxAgeMs = limits.sandboxCycleMs): Promise<Sandbox> {
  const { startedAt } = await sandbox.getInfo()
  if (Date.now() - startedAt.getTime() < maxAgeMs) return sandbox
  await sandbox.pause()
  return Sandbox.connect(sandbox.sandboxId, { timeoutMs: limits.sandboxIdleMs })
}

export type Snapshot = { hash: string; bytes: Uint8Array }

/** Packs the source files. The same files always give the same hash, so an unchanged project is easy to spot. */
export async function packFiles(sandbox: Sandbox): Promise<Snapshot> {
  const { code, output } = await exec(
    sandbox,
    `set -o pipefail; mkdir -p ${WORK} && tar --exclude=./node_modules --exclude=./dist --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner -cf - . | gzip -n > ${WORK}/snapshot.tar.gz && stat -c %s ${WORK}/snapshot.tar.gz`,
  )
  if (code !== 0) throw new Error(`Could not pack the project: ${output}`)
  if (!(Number(output) <= limits.snapshotBytes)) throw new Error(`The project is too large to save: ${output}`)
  const bytes = await sandbox.files.read(`${WORK}/snapshot.tar.gz`, { format: 'bytes' })
  return { hash: createHash('sha256').update(bytes).digest('hex'), bytes }
}

/** Replaces the whole project with a snapshot, so files added since then don't linger. */
export async function unpackFiles(sandbox: Sandbox, bytes: Uint8Array) {
  await sandbox.files.write(`${WORK}/restore.tar.gz`, new Blob([bytes as Uint8Array<ArrayBuffer>]))
  const { code, output } = await exec(
    sandbox,
    `set -e
    rm -rf ${WORK}/restore && mkdir ${WORK}/restore && tar -xzmf ${WORK}/restore.tar.gz -C ${WORK}/restore
    cmp -s package-lock.json ${WORK}/restore/package-lock.json && same=1 || same=0
    find . -mindepth 1 -maxdepth 1 ! -name node_modules -exec rm -rf {} +
    cp -a ${WORK}/restore/. .
    if [ $same = 0 ]; then npm ci --ignore-scripts --no-audit --no-fund; ${STOP_VITE}; fi`,
    { timeoutMs: 180_000 },
  )
  if (code !== 0) throw new Error(`Could not restore the project: ${output.slice(-2_000)}`)
}

/** The finished app's files, or why there are none. The sandbox is untrusted, so the API checks everything it returns. */
export async function buildFiles(sandbox: Sandbox, base = '/'): Promise<AppFiles | 'build_failed' | 'build_too_large'> {
  const { code } = await exec(sandbox, `npx --no-install tsc -b && npx --no-install vite build --base ${base} --outDir ${WORK}/dist --emptyOutDir`, { timeoutMs: 120_000 })
  if (code !== 0) return 'build_failed'
  // -type f leaves out links.
  const { output } = await exec(sandbox, `cd ${WORK}/dist && find . -type f -printf '%s\t%P\n'`)
  const list = output.split('\n').filter(Boolean).map((line) => ({ size: Number(line.split('\t')[0]), path: line.slice(line.indexOf('\t') + 1) }))
  const tooLarge = list.length > limits.buildFiles || list.reduce((sum, { size }) => sum + size, 0) > limits.buildBytes
  if (tooLarge) return 'build_too_large'
  if (!list.some(({ path }) => path === 'index.html') || list.some(({ path }) => /^\/|\.\.|[\0\\]/.test(path))) return 'build_failed'
  const files: AppFiles = new Map()
  const queue = [...list]
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let next = queue.pop(); next; next = queue.pop()) files.set(next.path, await sandbox.files.read(`${WORK}/dist/${next.path}`, { format: 'bytes' }))
    }),
  )
  if ([...files.values()].reduce((sum, bytes) => sum + bytes.length, 0) > limits.buildBytes) return 'build_too_large'
  return files
}

export const previewUrl = (sandbox: Sandbox) => `https://${sandbox.getHost(PORT)}`

/** Runs a command and returns its result, instead of throwing when the command fails. */
export async function exec(sandbox: Sandbox, command: string, options: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<{ code: number; output: string }> {
  try {
    const { stdout, stderr } = await sandbox.commands.run(command, { cwd: APP, timeoutMs: 60_000, ...options })
    return { code: 0, output: stdout + stderr }
  } catch (error) {
    if (error instanceof CommandExitError) return { code: error.exitCode, output: error.stdout + error.stderr }
    throw error
  }
}

/**
 * Paths and package names were checked in paths.ts. Links aren't checked here, because the agent has no way
 * to create one, and the sandbox holds no secrets.
 */
export function sandboxWorkspace(sandbox: Sandbox): Workspace {
  const at = (path: string) => `${APP}/${path}`
  /** Turns mistakes in a path into answers for the model. Anything else would end the turn. */
  const explain = (path: string) => (error: unknown): never => {
    if (error instanceof FileNotFoundError) throw new ToolError(`"${path}" doesn't exist. Use list_files to see what does.`)
    if (error instanceof InvalidArgumentError || (error instanceof Error && /not a directory|path is a file/.test(error.message))) throw new ToolError(`"${path}" can't be used as a file. Use list_files to see the files.`)
    throw error
  }
  const tooSlow = (signal: AbortSignal, what: string) => (error: unknown): never => {
    if (error instanceof TimeoutError && !signal.aborted) throw new ToolError(`${what} took too long and was stopped.`)
    throw error
  }
  return {
    async list() {
      const { output } = await exec(sandbox, String.raw`find . -type f -not -path './node_modules/*' -not -path './dist/*' -printf '%P\n' | sort`)
      return output.split('\n').filter(Boolean)
    },
    read: (path) => sandbox.files.read(at(path)).catch(explain(path)),
    write: async (path, content) => void (await sandbox.files.write(at(path), content).catch(explain(path))),
    async remove(path) {
      const { type } = await sandbox.files.getInfo(at(path)).catch(explain(path))
      if (type === FileType.DIR) throw new ToolError(`"${path}" is a folder. Delete its files one at a time.`)
      await sandbox.files.remove(at(path))
    },
    async rename(from, to) {
      if (await sandbox.files.exists(at(to)).catch(explain(to))) throw new ToolError(`"${to}" already exists.`)
      await sandbox.files.rename(at(from), at(to)).catch(explain(from))
    },
    async addPackages(names, signal) {
      // checkPackages() allows no character that a shell would treat specially.
      const { code, output } = await exec(sandbox, `npm install --ignore-scripts --no-audit --no-fund -- ${names.join(' ')}`, { timeoutMs: 120_000, signal }).catch(tooSlow(signal, 'The installation'))
      if (code !== 0) throw new ToolError(`npm could not add these packages:\n${output.slice(-2_000)}`)
      return `Added ${names.join(', ')}.`
    },
    async errors(signal) {
      // The type check misses CSS mistakes, so a full build runs too. It goes outside the project to keep Vite's watcher quiet.
      const { code, output } = await exec(sandbox, 'npx --no-install tsc -b --pretty false && npx --no-install vite build --outDir /tmp/check --emptyOutDir --logLevel warn', { timeoutMs: 90_000, signal }).catch(tooSlow(signal, 'The check'))
      return code === 0 ? '' : output
    },
  }
}
