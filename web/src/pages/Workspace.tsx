import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError, follow, type LiveState, type Me, type Project, type Version } from '../lib/api'
import { Chat, phaseLabel } from '../parts/Chat'
import { Composer, FreeTierNotice } from '../parts/Composer'
import { Galley } from '../parts/Galley'
import { Preview, type PreviewState } from '../parts/Preview'
import { Publish } from '../parts/Publish'
import { Button, buttonLook, Problem, Wordmark } from '../parts/ui'
import { linkTo } from '../lib/router'

type Tab = 'chat' | 'preview' | 'versions'
const tabs: { id: Tab; name: string }[] = [{ id: 'chat', name: 'Chat' }, { id: 'preview', name: 'Preview' }, { id: 'versions', name: 'Versions' }]

export function Workspace({ id }: { id: string }) {
  const [project, setProject] = useState<Project | null>(null)
  const [live, setLive] = useState<LiveState | null>(null)
  const [preview, setPreview] = useState<PreviewState>({ status: 'empty' })
  const [promptsLeft, setPromptsLeft] = useState<number | null>(null)
  const [problem, setProblem] = useState<{ code: string; message: string } | null>(null)
  const [stopping, setStopping] = useState(false)
  const [tab, setTab] = useState<Tab>('chat')
  const [appError, setAppError] = useState(false)
  const reported = useRef(new Set<string>())
  const following = useRef<AbortController | null>(null)

  const report = useCallback((error: unknown) => {
    setProblem({ code: error instanceof ApiError ? error.code : 'internal', message: (error as Error).message })
  }, [])

  const load = useCallback(async (): Promise<Project> => {
    const [next, me] = await Promise.all([api<Project>('GET', `/projects/${id}`), api<Me>('GET', '/me')])
    setProject(next)
    setPromptsLeft(me.prompts_left)
    return next
  }, [id])

  const openPreview = useCallback(async () => {
    setPreview({ status: 'starting' })
    try {
      const { url } = await api<{ url: string }>('POST', `/projects/${id}/preview`)
      setPreview({ status: 'live', url })
    } catch (error) {
      setPreview({ status: 'failed', message: (error as Error).message })
    }
  }, [id])

  /** Shows a running turn until it ends, then replaces it with what was saved. */
  const watch = useCallback(async (turnId: string) => {
    following.current?.abort()
    const controller = new AbortController()
    following.current = controller
    try {
      await follow(turnId, controller.signal, (event) => {
        if (controller.signal.aborted) return
        if (event.type === 'state') {
          setLive(event.state)
          // New files make earlier errors out of date, so let the page report again.
          if (event.state.phase !== 'checking') { setAppError(false); reported.current.clear() }
          const { preview: url } = event.state
          setPreview(url ? { status: 'live', url } : { status: 'starting' })
        } else if (event.type === 'text') {
          setLive((state) => {
            if (!state) return state
            const last = state.entries.at(-1)
            const entries = last?.type === 'text' ? [...state.entries.slice(0, -1), { ...last, text: last.text + event.text }] : [...state.entries, { type: 'text' as const, text: event.text }]
            return { ...state, entries }
          })
        }
      })
      if (controller.signal.aborted) return
      await load()
    } catch (error) {
      if (!controller.signal.aborted) report(error)
    }
    if (controller.signal.aborted) return
    setLive(null)
    setStopping(false)
    // A turn that failed before its sandbox opened leaves nothing to show.
    setPreview((state) => (state.status === 'starting' ? { status: 'paused' } : state))
  }, [load, report])

  const open = useCallback(async () => {
    setProblem(null)
    try {
      const next = await load()
      const running = next.turns.find((turn) => turn.status === 'running')
      if (running) void watch(running.id)
      else if (next.versions.length > 0) void openPreview()
    } catch (error) {
      report(error)
    }
  }, [load, watch, openPreview, report])

  useEffect(() => { void open(); return () => following.current?.abort() }, [open])
  useEffect(() => { document.title = project ? `${project.name} · Slug` : 'Slug' }, [project])
  const heardError = useCallback((message: string) => {
    setAppError(true)
    if (reported.current.size >= 20 || reported.current.has(message)) return
    reported.current.add(message)
    void api('POST', `/projects/${id}/errors`, { message }).catch(() => {})
  }, [id])
  const paused = useCallback(() => setPreview({ status: 'paused' }), [])

  async function send(message: string) {
    setProblem(null)
    setAppError(false)
    reported.current.clear()
    try {
      const { turn_id } = await api<{ turn_id: string }>('POST', `/projects/${id}/turns`, { message })
      setLive({ turnId: turn_id, phase: 'starting', message, entries: [], preview: null, waiting: false, repair: 0 })
      void watch(turn_id)
    } catch (error) {
      report(error)
      if (error instanceof ApiError && error.code === 'busy') void open() // another tab started one, so show it
      throw error
    }
  }
  async function restore(version: Version) {
    setProblem(null)
    try {
      const { turn_id } = await api<{ turn_id: string }>('POST', `/projects/${id}/restore`, { version_id: version.id })
      setLive({ turnId: turn_id, phase: 'restoring', message: `Restore version ${version.number}`, entries: [], preview: null, waiting: false, repair: 0 })
      setTab('chat')
      void watch(turn_id)
    } catch (error) {
      report(error)
    }
  }
  async function rename(name: string) {
    if (!name.trim() || name === project?.name) return
    try {
      await api('PATCH', `/projects/${id}`, { name })
      setProject((state) => state && { ...state, name: name.trim() })
    } catch (error) {
      report(error)
    }
  }
  async function stop() {
    if (!live) return
    setStopping(true)
    await api('POST', `/turns/${live.turnId}/stop`).catch((error) => { setStopping(false); report(error) })
  }

  if (!project) {
    return (
      <main className="grid min-h-svh place-content-center gap-4 p-6 text-center">
        {problem ? (
          <>
            <Problem>{problem.message}</Problem>
            <div className="flex justify-center gap-2">
              {problem.code !== 'not_found' && <Button look="solid" onClick={() => void open()}>Try again</Button>}
              <a {...linkTo('/projects')} className={buttonLook()}>Back to your projects</a>
            </div>
          </>
        ) : <p role="status" className="font-semibold">Opening your project</p>}
      </main>
    )
  }

  const current = project.versions.find((version) => version.id === project.current_version_id)
  const buildFailed = project.turns.at(-1)?.error?.code === 'build_failed' // the last publish
  const broken = appError || buildFailed || current?.checks_passed === false
  const shown = (name: Tab) => (tab === name ? 'flex' : 'hidden')
  return (
    <div className="flex h-svh flex-col">
      <header className="flex min-h-13 items-center gap-3 border-b border-ink bg-bench px-3">
        <Wordmark to="/projects" />
        <h1 className="sr-only">{project.name}</h1>
        <input
          key={project.name} defaultValue={project.name} aria-label="Project name" maxLength={80}
          onBlur={(event) => void rename(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
          className="min-w-0 flex-1 truncate rounded-type bg-transparent px-1 py-1 font-semibold hover:bg-proof focus:bg-proof"
        />
        {promptsLeft !== null && <span className="hidden shrink-0 text-sm text-lead sm:inline">{promptsLeft === 1 ? '1 prompt left' : `${promptsLeft} prompts left`}</span>}
        <Publish project={project} busy={live !== null} onChanged={load} onStarted={(turnId) => { setLive({ turnId, phase: 'starting', message: 'Publish', entries: [], preview: null, waiting: false, repair: 0 }); void watch(turnId) }} />
      </header>
      <nav aria-label="Workspace sections" className="grid grid-cols-3 border-b border-ink min-[900px]:hidden">
        {tabs.map(({ id: name, name: label }) => (
          <button key={name} type="button" aria-current={tab === name || undefined} onClick={() => setTab(name)} className={`min-h-11 font-semibold ${tab === name ? 'bg-ink text-proof' : 'bg-proof'}`}>{label}</button>
        ))}
      </nav>
      <main className="flex min-h-0 flex-1 flex-col min-[900px]:grid min-[900px]:grid-cols-[380px_minmax(0,1fr)_76px]">
        <section aria-label="Build" className={`${shown('chat')} min-h-0 flex-1 flex-col border-ink bg-proof min-[900px]:flex min-[900px]:border-r`}>
          <Chat turns={project.turns} live={live} versions={project.versions} />
          <p className="sr-only" role="status">{live ? phaseLabel(live) : 'Ready'}</p>
          <div className="space-y-2 border-t border-ink bg-bench p-3">
            {problem && <Problem>{problem.message}</Problem>}
            {live ? (
              <div className="flex items-center justify-between gap-3">
                <p className="text-lead">You can close this tab. Slug keeps working.</p>
                {['starting', 'working', 'repairing'].includes(live.phase) && live.message !== 'Publish' && <Button onClick={() => void stop()} disabled={stopping}>{stopping ? 'Stopping' : 'Stop'}</Button>}
              </div>
            ) : promptsLeft === 0 ? (
              <p>You have no prompts left. Ask the person who shared Slug with you for more.</p>
            ) : (
              <>
                {broken && (
                  <div className="flex items-center justify-between gap-3 border-l-4 border-correction bg-proof py-2 pr-2 pl-3">
                    <p>{appError ? 'The preview reported an error.' : buildFailed ? "The app couldn't be built for publishing." : 'This version still has errors.'}</p>
                    <Button onClick={() => void send('Fix the errors in the app').catch(() => {})}>Fix with Slug</Button>
                  </div>
                )}
                <Composer label="Ask for a change" placeholder="Make the heading bigger" button="Send" rows={2} onSend={send} />
              </>
            )}
            {project.turns.length <= 1 && <FreeTierNotice />}
          </div>
        </section>
        <div className={`${shown('preview')} min-h-0 min-w-0 flex-1 flex-col min-[900px]:flex`}>
          <Preview projectId={id} state={preview} onPaused={paused} onResume={() => void openPreview()} onError={heardError} />
        </div>
        <div className={`${shown('versions')} min-h-0 flex-1 flex-col border-ink bg-bench min-[900px]:flex min-[900px]:border-l`}>
          <Galley versions={project.versions} currentId={project.current_version_id} busy={live !== null} onRestore={restore} />
        </div>
      </main>
    </div>
  )
}
