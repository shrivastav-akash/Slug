// What the turn runner needs from a sandbox. Tests use an in-memory version, so they need no E2B credit.
import { Sandbox } from 'e2b'
import type { Workspace } from './agent/workspace.ts'
import type { AppFiles } from './cloudflare.ts'
import { limits } from './limits.ts'
import { buildFiles, connectSandbox, createSandbox, cycleIfOld, packFiles, previewUrl, sandboxWorkspace, type Snapshot, unpackFiles } from './sandbox.ts'

export type Box = {
  id: string
  url: string
  workspace: Workspace
  pack: () => Promise<Snapshot>
  unpack: (bytes: Uint8Array) => Promise<void>
  build: () => Promise<AppFiles | 'build_failed' | 'build_too_large'>
  /** Puts off the idle pause. */
  extend: () => Promise<void>
}
export type Boxes = {
  create: () => Promise<Box>
  /** Null when the sandbox is gone. `fresh` also resets E2B's 1-hour clock if it has run for a while. */
  connect: (id: string, fresh: boolean) => Promise<Box | null>
  running: (id: string) => Promise<boolean>
  kill: (id: string) => Promise<void>
}

const wrap = (sandbox: Sandbox): Box => ({
  id: sandbox.sandboxId,
  url: previewUrl(sandbox),
  workspace: sandboxWorkspace(sandbox),
  pack: () => packFiles(sandbox),
  unpack: (bytes) => unpackFiles(sandbox, bytes),
  build: () => buildFiles(sandbox),
  extend: () => sandbox.setTimeout(limits.sandboxIdleMs),
})

export const e2bBoxes: Boxes = {
  create: async () => wrap(await createSandbox()),
  async connect(id, fresh) {
    const sandbox = await connectSandbox(id)
    return sandbox && wrap(fresh ? await cycleIfOld(sandbox) : sandbox)
  },
  running: async (id) => (await Sandbox.getInfo(id).catch(() => null))?.state === 'running',
  kill: async (id) => void (await Sandbox.kill(id)),
}
