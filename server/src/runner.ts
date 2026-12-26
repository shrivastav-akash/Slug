// Runs turns in the background, so a closed tab or a lost connection never stops the work.
import { unansweredCalls } from './agent/conversation.ts'
import type { Model, Usage } from './agent/model.ts'
import { quoteErrors, repairMessage } from './agent/repair.ts'
import { runTurn, type TurnResult } from './agent/turn.ts'
import { storable } from './agent/tools.ts'
import type { Box, Boxes } from './boxes.ts'
import type { Publisher } from './cloudflare.ts'
import type { Code } from './codes.ts'
import type { Entry } from './describe.ts'
import type { Limits } from './limits.ts'
import { SlotsBusyError } from './sandbox.ts'
import type { Project, Store, Turn, TurnStatus, Version } from './store.ts'

export type Phase = 'starting' | 'working' | 'checking' | 'repairing' | 'saving' | 'restoring' | 'building' | 'uploading'
export type LiveState = { turnId: string; phase: Phase; message: string; entries: Entry[]; preview: string | null; /** The model is busy and will be asked again. */ waiting: boolean; /** Which repair round is running, from 1. */ repair: number }
export type LiveEvent =
  /** Everything about the turn so far. Replaces what the page has, so nothing can be missed or repeated. */
  | { type: 'state'; state: LiveState }
  | { type: 'text'; text: string }
  | { type: 'end'; status: TurnStatus; code: Code | null }

type Live = { state: LiveState; projectId: string; stop: AbortController; listeners: Set<(event: LiveEvent) => void> }
/** Tools that change files, which makes earlier browser errors out of date. */
const CHANGES = new Set(['write_files', 'edit_file', 'delete_file', 'rename_file', 'add_packages'])
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

type Outcome = { status: TurnStatus; code: Code | null; refund: boolean }

export type Runner = ReturnType<typeof createRunner>

export function createRunner({ store, boxes, model, publisher, limits, retryDelays }: { store: Store; boxes: Boxes; model: Model; /** Null when Cloudflare isn't set up. */ publisher: Publisher | null; limits: Limits; retryDelays?: number[] }) {
  const live = new Map<string, Live>()
  /** Errors the browser reported since the files last changed. Written by untrusted code, so treat them as such. */
  const browserErrors = new Map<string, string[]>()
  /** Sandboxes this process filled itself. A restore that a restart interrupted can't have touched them. */
  const rebuilt = new Set<string>()
  const locks = new Map<string, Promise<unknown>>()

  /** One at a time per project, so two tabs opening a project can't build two sandboxes. */
  function locked<T>(projectId: string, work: () => Promise<T>): Promise<T> {
    const next = (locks.get(projectId) ?? Promise.resolve()).then(work, work)
    const settled = next.catch(() => {}).then(() => { if (locks.get(projectId) === settled) locks.delete(projectId) })
    locks.set(projectId, settled)
    return next
  }

  async function retry<T>(work: () => Promise<T>, waits = [500, 2_000]): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await work()
      } catch (error) {
        if (waits[attempt] === undefined) throw error
        await new Promise((resolve) => setTimeout(resolve, waits[attempt]))
      }
    }
  }

  /** Saves the files as a new version. If nothing has changed since the current one, a passed check clears its "has errors" mark. */
  async function saveVersion(projectId: string, box: Box, version: { turn: string | null; label: string; passed: boolean }) {
    const { hash, bytes } = await retry(() => box.pack())
    const path = `${projectId}/${hash}.tar.gz`
    const project = await store.project(projectId)
    const current = (await store.versions(projectId)).find(({ id }) => id === project?.current_version_id)
    if (current?.snapshot_path === path) {
      // Only ever clears the mark: a check that timed out says nothing new about files that passed before.
      if (version.passed && !current.checks_passed) await retry(() => store.setPassed(current.id))
      return
    }
    await retry(() => store.saveSnapshot(path, bytes))
    await retry(() => store.addVersion({ project: projectId, path, size: bytes.length, ...version }))
    await prune(projectId)
  }

  /** Deletes the oldest versions past the limit. Failing here only wastes space, and the next save tries again. */
  async function prune(projectId: string) {
    try {
      const versions = await store.versions(projectId)
      const keep = new Set([(await store.project(projectId))?.current_version_id, (await store.publication(projectId))?.version_id])
      const old = versions.slice(0, Math.max(0, versions.length - limits.versionsKept)).filter(({ id }) => !keep.has(id))
      for (const version of old) {
        // Versions with the same files share one snapshot, so delete it only with the last of them.
        const shared = versions.some((other) => other.id !== version.id && other.snapshot_path === version.snapshot_path)
        if (!shared) await store.deleteSnapshots([version.snapshot_path])
        await store.deleteVersion(version.id)
        versions.splice(versions.indexOf(version), 1)
      }
    } catch (error) {
      console.error(`Old versions of ${projectId} were not removed`, error)
    }
  }

  /**
   * Connects to the project's sandbox, or builds a new one from the current version.
   * The sandbox is only recorded once its files are in place. Otherwise a failed restore would leave a blank
   * starter app that the next turn saves over the user's work.
   */
  function openBox(projectId: string, fresh: boolean, mustRecover = false): Promise<{ box: Box; rebuilt: boolean }> {
    return locked(projectId, async () => {
      const project = await store.project(projectId)
      if (!project) throw new Error('The project was deleted')
      const existing = project.sandbox_id ? await boxes.connect(project.sandbox_id, fresh) : null
      if (existing) {
        if (await recoverFiles(project, existing, mustRecover)) return { box: existing, rebuilt: false }
        await boxes.kill(existing.id)
      }
      const box = await boxes.create()
      try {
        const current = (await store.versions(projectId)).find(({ id }) => id === project.current_version_id)
        if (current) await box.unpack(await retry(() => store.loadSnapshot(current.snapshot_path)))
        await store.setSandbox(projectId, box.id)
        rebuilt.add(box.id)
      } catch (error) {
        await boxes.kill(box.id).catch(() => {})
        throw error
      }
      return { box, rebuilt: true }
    })
  }

  /**
   * If a chat turn ended without saving, its files exist only in the sandbox, so save them now.
   * Returns false if a restore was interrupted: its files may be half replaced, so the sandbox can't be used.
   */
  async function recoverFiles(project: Project, box: Box, mustRecover: boolean): Promise<boolean> {
    const [turns, versions] = await Promise.all([store.turns(project.id), store.versions(project.id)])
    // Every turn after the last one with a version, not just the newest: a later turn may have failed before it could
    // save these files. Dates can't be compared, because recovered work is saved during the turn that follows.
    const saved = turns.findLastIndex((turn) => versions.some((version) => version.turn_id === turn.id))
    const unsaved = turns.slice(saved + 1).filter((turn) => turn.status === 'interrupted' || turn.error_code === 'save_failed')
    const chat = unsaved.findLast((turn) => turn.kind === 'chat')
    // Without a version to compare with, make sure that something was changed. The blank starter isn't work.
    if (chat && versions.length === 0 && !(await store.messages(project.id)).some(({ content }) => content.some((step) => step.type === 'function_call' && CHANGES.has(step.name)))) return true
    // If a restore follows an unsaved chat, saving is the safe choice: it only adds a version.
    if (chat) await saveVersion(project.id, box, { turn: chat.id, label: 'Recovered work', passed: false }).catch((error) => {
      // Files that can't be saved, such as too many of them, must not lock the user out of the project.
      if (mustRecover) throw error
      console.error(`Unsaved work of ${project.id} was not recovered`, error)
    })
    return Boolean(chat) || rebuilt.has(box.id) || !unsaved.some((turn) => turn.kind === 'restore')
  }

  /** Things that happened to the files since the model last saw them. */
  function notesFor(turns: Turn[], rebuilt: boolean): string[] {
    // The last turn that surely reached the model. Repeating a note is harmless, and leaving one out is not.
    const heard = turns.findLastIndex((turn) => turn.kind === 'chat' && (turn.status === 'done' || turn.status === 'stopped' || turn.error_code === 'save_failed'))
    const since = turns.slice(heard + 1)
    const notes: string[] = []
    if (since.some((turn) => turn.kind === 'restore' && turn.status === 'done')) {
      notes.push('[Slug] The user restored an earlier version since your last reply, so the files differ from this conversation. Read files before changing them.')
    }
    if (since.some((turn) => turn.kind === 'chat' && turn.status === 'interrupted') || (rebuilt && turns[heard]?.error_code === 'save_failed')) {
      notes.push(
        rebuilt
          ? '[Slug] Your last turn was interrupted and its file changes were lost. The project is back at the last saved version. Read files before changing them.'
          : '[Slug] Your last turn was interrupted, so its changes may be incomplete. Check them before continuing.',
      )
    }
    return notes
  }

  function begin(turnId: string, projectId: string, message: string): Live {
    const turn: Live = {
      projectId,
      stop: new AbortController(),
      listeners: new Set(),
      state: { turnId, phase: 'starting', message, entries: [], preview: null, waiting: false, repair: 0 },
    }
    live.set(turnId, turn)
    return turn
  }
  const send = (turn: Live, event: LiveEvent) => turn.listeners.forEach((listener) => listener(event))
  const update = (turn: Live, change: Partial<LiveState> = {}) => {
    Object.assign(turn.state, change)
    send(turn, { type: 'state', state: turn.state })
  }

  /** Until this succeeds, the project is "busy" and the turn takes up a shared slot. */
  async function finishLater(...ended: Parameters<Store['finishTurn']>) {
    for (let delay = 3_000; ; delay = Math.min(delay * 2, 60_000)) {
      await wait(delay)
      if (await store.finishTurn(...ended).then(() => true, () => false)) return
    }
  }

  /** Never throws: if the database is down, it keeps trying in the background. */
  const settle = (turnId: string, { status, code, refund }: Outcome) =>
    retry(() => store.finishTurn(turnId, status, code, refund)).catch((error) => {
      console.error(`Turn ${turnId} could not be finished yet`, error)
      void finishLater(turnId, status, code, refund)
    })

  async function finish(turn: Live, outcome: Outcome) {
    const { turnId } = turn.state
    const { status, code } = outcome
    await settle(turnId, outcome)
    live.delete(turnId)
    send(turn, { type: 'end', status, code })
  }

  /** The build check always runs. Browser errors are added only when a page is open to report them. */
  async function findErrors(projectId: string, turn: Live, box: Box): Promise<string> {
    // Not tied to Stop: a stopped turn still gets an honest "has errors" mark.
    const built = await box.workspace.errors(AbortSignal.timeout(90_000)).catch(() => 'The check could not run')
    if (built) return built
    if (turn.listeners.size > 0) await wait(limits.browserErrorsMs)
    return (browserErrors.get(projectId) ?? []).join('\n\n')
  }

  /** A turn that fails before the model is asked would otherwise lose what the user typed. */
  async function keepMessage(projectId: string, { turnId, message }: LiveState) {
    const conversation = store.conversation(projectId, turnId)
    const note = '[Slug] Slug could not start on this message, so nothing was done about it.'
    await conversation.append([...unansweredCalls(await conversation.load()), { type: 'user_input', content: [message, note].map((text) => ({ type: 'text' as const, text })) }])
  }

  async function runChat(project: Project, turn: Live) {
    const { state, stop } = turn
    let outcome: Outcome = { status: 'failed', code: 'internal', refund: true }
    let opened: Box | undefined
    let keepAwake: NodeJS.Timeout | undefined
    try {
      const { box, rebuilt } = await openBox(project.id, true)
      opened = box
      keepAwake = setInterval(() => void box.extend().catch(() => {}), limits.sandboxIdleMs / 4)
      update(turn, { phase: 'working', preview: box.url })

      const deadline = Date.now() + limits.turnMs
      let steps = 0
      let replied = false
      const ask = async (message: string, notes: string[]): Promise<TurnResult> => {
        let writing = false // whether the last entry is text from the reply that is arriving now
        const result = await runTurn({
          model,
          workspace: box.workspace,
          conversation: store.conversation(project.id, state.turnId),
          limits: { ...limits, stepsPerTurn: limits.stepsPerTurn - steps, turnMs: Math.max(1, deadline - Date.now()) },
          message,
          notes,
          summarizeFirst,
          signal: stop.signal,
          retryDelays,
          emit: (event) => {
            const last = state.entries.at(-1)
            if (state.waiting && event.type !== 'retry') update(turn, { waiting: false })
            if (event.type === 'text') {
              if (writing && last?.type === 'text') {
                last.text += event.text
                send(turn, { type: 'text', text: event.text })
              } else {
                state.entries.push({ type: 'text', text: event.text })
                update(turn)
              }
              writing = true
            } else if (event.type === 'retry') {
              if (writing) state.entries.pop()
              writing = false
              update(turn, { waiting: true })
            } else if (event.type === 'tool') {
              writing = false
              state.entries.push({ type: 'tool', name: event.name, paths: event.paths })
              update(turn)
            } else if (event.type === 'tool_done') {
              // Now, not when it started: the preview also reports errors while files are half written.
              if (CHANGES.has(event.name)) { browserErrors.delete(project.id); update(turn) }
            } else {
              saveUsage(project.user_id, state.turnId, event.usage)
            }
          },
        })
        summarizeFirst = false // only for the first message of this turn, not its repairs
        steps += result.steps
        replied ||= result.replied
        return result
      }

      const turns = await store.turns(project.id)
      const notes = notesFor(turns, rebuilt)
      // A turn that failed in between didn't make the chat any shorter.
      let summarizeFirst = turns.findLast((item) => item.kind === 'chat' && (item.status === 'done' || item.status === 'stopped'))?.error_code === 'too_long'
      const known = browserErrors.get(project.id)
      if (known) notes.push(`[Slug] The preview has reported errors since the last change. ${quoteErrors(known.join('\n\n'))}`)
      let result = await ask(state.message, notes)
      if (!replied) {
        // Nothing was changed, so there is nothing to check or save. On a first turn that would be the blank starter app.
        outcome = { status: result.status, code: result.code ?? null, refund: true }
        return
      }
      update(turn, { phase: 'checking' })
      let errors = await findErrors(project.id, turn, box)

      // Repair until it works, the rounds or steps run out, or a round changes nothing.
      for (let round = 1, before = ''; errors && errors !== before && result.status === 'done' && !result.code && round <= limits.repairRounds && steps < limits.stepsPerTurn; round++) {
        before = errors
        update(turn, { phase: 'repairing', repair: round })
        result = await ask(repairMessage(errors), [])
        update(turn, { phase: 'checking' })
        errors = await findErrors(project.id, turn, box)
      }
      outcome = { status: result.status, code: result.code ?? null, refund: result.status === 'failed' || !replied }

      update(turn, { phase: 'saving' })
      await saveVersion(project.id, box, { turn: state.turnId, label: storable(state.message.slice(0, 80)), passed: !errors })
    } catch (error) {
      if (error instanceof SlotsBusyError) outcome = { status: 'failed', code: 'slots', refund: true }
      else {
        console.error(`Turn ${state.turnId} failed`, error)
        // Once the sandbox is open its files are still there, and recoverFiles() saves them next time.
        outcome = { status: 'failed', code: opened ? 'save_failed' : 'internal', refund: true }
      }
      if (!opened) await keepMessage(project.id, state).catch((error) => console.error(`The message of turn ${state.turnId} was not kept`, error))
    } finally {
      clearInterval(keepAwake)
      await finish(turn, outcome)
    }
  }

  /** Puts an old version's files back and records them as the newest version. Nothing in the history is removed. */
  async function runRestore(project: Project, turn: Live, version: Version) {
    let outcome: Outcome = { status: 'failed', code: 'restore_failed', refund: true }
    try {
      const bytes = await retry(() => store.loadSnapshot(version.snapshot_path))
      const { box } = await openBox(project.id, true)
      update(turn, { phase: 'restoring', preview: box.url })
      try {
        await box.unpack(bytes)
        // Again, because opening the sandbox may have saved recovered work and pruned this very version.
        await retry(() => store.saveSnapshot(version.snapshot_path, bytes))
        await retry(() => store.addVersion({ project: project.id, turn: turn.state.turnId, label: version.label, path: version.snapshot_path, size: version.size_bytes, passed: version.checks_passed, restoredFrom: version.number }))
      } catch (error) {
        // The files are half replaced, or don't match any recorded version. Drop the sandbox, and the next one starts from the current version.
        // Killing it is enough, because openBox() replaces one that is gone. It comes first, in case the database is down.
        await boxes.kill(box.id).catch(() => {})
        await retry(() => store.setSandbox(project.id, null)).catch(() => {})
        throw error
      }
      browserErrors.delete(project.id)
      await prune(project.id)
      outcome = { status: 'done', code: null, refund: false }
    } catch (error) {
      if (error instanceof SlotsBusyError) outcome.code = 'slots'
      else console.error(`Restore ${turn.state.turnId} failed`, error)
    } finally {
      await finish(turn, outcome)
    }
  }

  async function runPublish(project: Project, turn: Live, worker: string, wasLive: boolean) {
    let outcome: Outcome = { status: 'failed', code: 'publish_failed', refund: true }
    try {
      const { box } = await openBox(project.id, true, true) // unsaved files must not go online under a saved version's name
      update(turn, { phase: 'building', preview: box.url })
      // Read after opening the sandbox, which may have saved recovered work as a newer version.
      const versionId = (await store.project(project.id))!.current_version_id!
      const files = await box.build()
      if (typeof files === 'string') outcome.code = files
      else {
        update(turn, { phase: 'uploading' })
        const url = await publisher!.deploy(worker, files)
        const recorded = await retry(() => store.setPublication(project.id, versionId, url))
        if (recorded.length === 0) {
          // takedown.ts removed the app during this upload, so it must not come back.
          await publisher!.remove(worker)
          throw new Error(`${worker} was taken down while it was being published`)
        }
        outcome = { status: 'done', code: null, refund: false }
      }
    } catch (error) {
      if (error instanceof SlotsBusyError) outcome.code = 'slots'
      else console.error(`Publish ${turn.state.turnId} failed`, error)
    }
    try {
      // A first publish that failed gives its name back. One that was already live stays as it was.
      if (outcome.status === 'failed' && !wasLive) await withdraw(project.id, worker)
    } catch (error) {
      console.error(`${worker} was not cleaned up`, error)
    }
    await finish(turn, outcome)
  }

  /** The Worker goes first: a row without a Worker is harmless, but a Worker without a row would be forgotten. */
  async function withdraw(projectId: string, worker: string) {
    if (!publisher) throw new Error(`Cloudflare isn't set up, so ${worker} can't be taken offline`)
    await publisher.remove(worker)
    await store.deletePublication(projectId)
  }

  /** Every step can be repeated, so a clean-up that fails halfway is finished at the next start. */
  async function cleanUp(project: Project) {
    const publication = await store.publication(project.id)
    if (publication) await withdraw(project.id, publication.worker_name)
    if (project.sandbox_id) await boxes.kill(project.sandbox_id)
    await store.deleteSnapshots(await store.snapshotPaths(project.id))
    await store.deleteProject(project.id)
    browserErrors.delete(project.id)
  }

  const saveUsage = (userId: string, turnId: string, usage: Usage) =>
    void store.addUsage(userId, turnId, model.name, usage).catch((error) => console.error('Usage was not recorded', error))

  return {
    withdraw,
    settle,
    canPublish: publisher !== null,

    /** Starts a chat turn that start_turn has already allowed. Returns at once; the work goes on. */
    startChat(project: Project, turnId: string, message: string) {
      void runChat(project, begin(turnId, project.id, message))
    },

    /** The name must already be reserved for this project. */
    startPublish(project: Project, turnId: string, worker: string, wasLive: boolean) {
      void runPublish(project, begin(turnId, project.id, 'Publish'), worker, wasLive)
    },

    /** Runs inside a publish turn, so it can't overlap a build or an upload. */
    async unpublish(project: Project, turnId: string) {
      try {
        const publication = await store.publication(project.id)
        if (publication) await withdraw(project.id, publication.worker_name)
        await settle(turnId, { status: 'done', code: null, refund: false })
      } catch (error) {
        await settle(turnId, { status: 'failed', code: 'publish_failed', refund: true })
        throw error
      }
    },

    /** Returns false if a turn is running. */
    async deleteProject(project: Project): Promise<boolean> {
      await store.markDeleting(project.id, true)
      if ((await store.turns(project.id)).some((turn) => turn.status === 'running')) {
        await store.markDeleting(project.id, false)
        return false
      }
      // Waits for a preview that is opening, whose new sandbox would otherwise be forgotten.
      await locked(project.id, async () => cleanUp((await store.project(project.id)) ?? project))
      return true
    },

    startRestore(project: Project, turnId: string, version: Version) {
      void runRestore(project, begin(turnId, project.id, `Restore version ${version.number}`), version)
    },

    /** Returns false if the turn isn't running here. */
    stop(turnId: string): boolean {
      const turn = live.get(turnId)
      turn?.stop.abort()
      return Boolean(turn)
    },

    /** Sends the whole state now, then every change. Returns null if the turn isn't running here. */
    watch(turnId: string, listener: (event: LiveEvent) => void): (() => void) | null {
      const turn = live.get(turnId)
      if (!turn) return null
      listener({ type: 'state', state: turn.state })
      turn.listeners.add(listener)
      return () => turn.listeners.delete(listener)
    },

    /** Remembers an error from the preview page, for the next check or message. */
    reportError(projectId: string, message: string) {
      const errors = browserErrors.get(projectId) ?? []
      if (errors.length < 5 && !errors.includes(message)) browserErrors.set(projectId, [...errors, message])
    },

    async openPreview(projectId: string): Promise<string> {
      const running = [...live.values()].find((turn) => turn.projectId === projectId)
      if (running?.state.preview) return running.state.preview
      // Resetting the 1-hour clock pauses the sandbox for a moment, which must never happen under a running turn.
      return (await openBox(projectId, !running)).box.url
    },

    /** Keeps a visible preview awake. Returns false if it has already paused. */
    async keepPreview(project: Project): Promise<boolean> {
      if (!project.sandbox_id || !(await boxes.running(project.sandbox_id))) return false
      // E2B refuses to extend past its 1-hour limit. The sandbox then pauses by itself, and the page offers to resume it.
      await boxes.connect(project.sandbox_id, false).catch((error) => console.error('Preview not extended', error))
      return true
    },

    /** At startup, nothing can really be running, so settle whatever the last process left behind. */
    async recover() {
      const turns = await store.runningTurns()
      for (const turn of turns) {
        await store.finishTurn(turn.id, 'interrupted', 'interrupted', true)
        // A first publish may have put the app online without recording its address, where nobody could take it down.
        const publication = turn.kind === 'publish' && turn.project_id ? await store.publication(turn.project_id) : null
        if (publication && !publication.url) await withdraw(turn.project_id, publication.worker_name).catch((error) => console.error(`${publication.worker_name} was not cleaned up`, error))
      }
      for (const project of await store.deletingProjects()) {
        await cleanUp(project).catch((error) => console.error(`Project ${project.id} was not fully deleted`, error))
      }
      return turns.length
    },
  }
}
