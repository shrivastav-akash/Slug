// The E2B sandbox: a disposable Linux machine that holds one project and serves its live preview.
import { CommandExitError, FileNotFoundError, Sandbox } from 'e2b'
import { ToolError } from './agent/paths.ts'
import type { Workspace } from './agent/workspace.ts'
import { limits } from './limits.ts'

export const TEMPLATE = 'slug-app'
export const APP = '/home/user/app'
export const LOG = '/tmp/vite.log'
const PORT = 5173

export function createSandbox(): Promise<Sandbox> {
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

export const previewUrl = (sandbox: Sandbox) => `https://${sandbox.getHost(PORT)}`

/** Runs a command and returns its result, instead of throwing when the command fails. */
export async function exec(sandbox: Sandbox, command: string, options: { timeoutMs?: number; signal?: AbortSignal } = {}) {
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
  const missing = (path: string) => (error: unknown) => {
    if (error instanceof FileNotFoundError) throw new ToolError(`"${path}" doesn't exist. Use list_files to see what does.`)
    throw error
  }
  return {
    async list() {
      const { output } = await exec(sandbox, String.raw`find . -type f -not -path './node_modules/*' -not -path './dist/*' -printf '%P\n' | sort`)
      return output.split('\n').filter(Boolean)
    },
    read: (path) => sandbox.files.read(at(path)).catch(missing(path)),
    write: async (path, content) => void (await sandbox.files.write(at(path), content)),
    async remove(path) {
      if (!(await sandbox.files.exists(at(path)))) throw new ToolError(`"${path}" doesn't exist.`)
      await sandbox.files.remove(at(path))
    },
    async rename(from, to) {
      if (await sandbox.files.exists(at(to))) throw new ToolError(`"${to}" already exists.`)
      await sandbox.files.rename(at(from), at(to)).catch(missing(from))
    },
    async addPackages(names, signal) {
      // checkPackages() allows no character that a shell would treat specially.
      const { code, output } = await exec(sandbox, `npm install --ignore-scripts --no-audit --no-fund -- ${names.join(' ')}`, { timeoutMs: 120_000, signal })
      if (code !== 0) throw new ToolError(`npm could not add these packages:\n${output.slice(-2_000)}`)
      return `Added ${names.join(', ')}.`
    },
    async errors(signal) {
      // The type check misses CSS mistakes, so a full build runs too. It goes outside the project to keep Vite's watcher quiet.
      const { code, output } = await exec(sandbox, 'npx --no-install tsc -b --pretty false && npx --no-install vite build --outDir /tmp/check --emptyOutDir --logLevel warn', { timeoutMs: 90_000, signal })
      return code === 0 ? '' : output
    },
  }
}
