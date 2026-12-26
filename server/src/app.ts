// The HTTP API. Every route except /health needs a login, and finds projects only through their owner.
import express, { type NextFunction, type Request, type Response } from 'express'
import { storable } from './agent/tools.ts'
import { quotaResetsAt } from './agent/turn.ts'
import { workerName } from './cloudflare.ts'
import { type Code, codes } from './codes.ts'
import { describeTurn } from './describe.ts'
import type { Limits } from './limits.ts'
import type { Runner } from './runner.ts'
import { SlotsBusyError } from './sandbox.ts'
import type { Project, Store, Version } from './store.ts'

class HttpError extends Error {
  status: number
  code: Code
  constructor(status: number, code: Code) {
    super(code)
    this.status = status
    this.code = code
  }
}

const STATUS: Partial<Record<Code, number>> = { not_found: 404, blocked: 403, no_prompts: 403, busy: 409, slots: 503, publishing_off: 503, daily_limit: 429 }
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export function createApp({ store, runner, limits, webOrigin, heartbeatMs = 15_000 }: { store: Store; runner: Runner; limits: Limits; webOrigin: string; heartbeatMs?: number }) {
  const app = express()
  app.disable('x-powered-by')

  app.use((req, res, next) => {
    const origin = req.get('origin')
    res.vary('Origin')
    if (origin && origin !== webOrigin) return void res.status(403).json({ error: { code: 'bad_request', message: 'This origin is not allowed.' } })
    if (origin) res.set({ 'Access-Control-Allow-Origin': webOrigin, 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE', 'Access-Control-Max-Age': '86400' })
    if (req.method === 'OPTIONS') return void res.sendStatus(204)
    next()
  })
  app.get('/health', (_req, res) => void res.json({ ok: true }))
  // Called once a day by keepalive/, so that Supabase sees activity and doesn't pause the project.
  app.get('/alive', async (_req, res) => {
    await store.runningTurns()
    res.json({ ok: true })
  })
  app.use(express.json({ limit: '64kb' }))

  app.use(async (req, res, next) => {
    const user = await store.user(req.get('authorization')?.replace(/^Bearer /i, '') ?? '')
    if (!user) throw new HttpError(401, 'signed_out')
    res.locals.user = user
    next()
  })
  const userId = (res: Response): string => res.locals.user.id
  const id = (req: Request): string => {
    const value = String(req.params.id)
    if (!UUID.test(value)) throw new HttpError(404, 'not_found')
    return value
  }
  async function owned(req: Request, res: Response): Promise<Project> {
    const project = await store.projectFor(userId(res), id(req))
    if (!project) throw new HttpError(404, 'not_found')
    return project
  }
  function text(value: unknown, max: number): string {
    const clean = typeof value === 'string' ? storable(value).trim() : ''
    if (!clean || clean.length > max) throw new HttpError(400, 'bad_message')
    return clean
  }
  async function start(res: Response, projectId: string, kind: 'chat' | 'restore' | 'publish'): Promise<string> {
    const started = await store.startTurn(userId(res), projectId, kind, limits)
    if ('error' in started) throw new HttpError(STATUS[started.error] ?? 400, started.error)
    return started.turn_id
  }
  /** What the browser may know about a project. Sandbox IDs and storage paths stay here. */
  const publicProject = ({ id, name, created_at }: Project) => ({ id, name, created_at })
  const publicVersion = ({ id, number, label, restored_from, size_bytes, checks_passed, turn_id, created_at }: Version) => ({ id, number, label, restored_from, size_bytes, checks_passed, turn_id, created_at })

  app.get('/me', async (_req, res) => {
    const profile = await store.profile(userId(res))
    res.json({ email: res.locals.user.email, ...profile, resets_at: quotaResetsAt().toISOString() })
  })

  app.get('/projects', async (_req, res) => {
    res.json((await store.projects(userId(res))).map(publicProject))
  })

  app.post('/projects', async (req, res) => {
    const message = text(req.body?.message, limits.messageChars)
    await store.profile(userId(res)) // makes sure the profile exists
    const projectId = await store.createProject(userId(res), storable(message.split('\n')[0]!.slice(0, 60)))
    if (!projectId) throw new HttpError(409, 'too_many_projects')
    let turnId: string
    let project: Project | null
    try {
      project = await store.project(projectId)
      turnId = await start(res, projectId, 'chat') // last, so nothing can fail between starting and running
    } catch (error) {
      await store.dropEmptyProject(projectId)
      throw error
    }
    runner.startChat(project!, turnId, message)
    res.status(201).json({ project_id: projectId, turn_id: turnId })
  })

  app.get('/projects/:id', async (req, res) => {
    const project = await owned(req, res)
    const [publication, turns, messages, versions] = await Promise.all([store.publication(project.id), store.turns(project.id), store.messages(project.id), store.versions(project.id)])
    const byTurn = Map.groupBy(messages, (message) => message.turn_id)
    res.json({
      ...publicProject(project),
      publication: publication?.url ? { name: publication.worker_name.replace(/^slug-/, ''), url: publication.url, version_id: publication.version_id } : null,
      current_version_id: project.current_version_id,
      versions: versions.map(publicVersion),
      turns: turns.map(({ id, kind, status, error_code, created_at }) => ({
        id, kind, status, created_at,
        error: error_code && { code: error_code, message: codes[error_code] },
        ...describeTurn(byTurn.get(id) ?? []),
      })),
    })
  })

  app.patch('/projects/:id', async (req, res) => {
    const project = await owned(req, res)
    await store.renameProject(project.id, text(req.body?.name, 80))
    res.sendStatus(204)
  })

  app.post('/projects/:id/turns', async (req, res) => {
    const project = await owned(req, res)
    const message = text(req.body?.message, limits.messageChars)
    const turnId = await start(res, project.id, 'chat')
    runner.startChat(project, turnId, message)
    res.status(201).json({ turn_id: turnId })
  })

  app.delete('/projects/:id', async (req, res) => {
    const project = await owned(req, res)
    if (!(await runner.deleteProject(project))) throw new HttpError(409, 'busy')
    res.sendStatus(204)
  })

  app.post('/projects/:id/publish', async (req, res) => {
    const project = await owned(req, res)
    if (!runner.canPublish) throw new HttpError(503, 'publishing_off')
    const version = (await store.versions(project.id)).find((item) => item.id === project.current_version_id)
    if (!version) throw new HttpError(409, 'nothing_to_publish')
    const existing = await store.publication(project.id)
    let worker = existing?.url ? existing.worker_name : '' // a live app keeps its address
    if (!worker) {
      const named = workerName(req.body?.name)
      if ('error' in named) throw new HttpError(400, named.error)
      worker = named.worker
    }
    const turnId = await start(res, project.id, 'publish')
    try {
      if (!existing?.url) {
        // Left behind by a publish that never finished. Its Worker may exist, so remove both.
        if (existing) await runner.withdraw(project.id, existing.worker_name)
        if ((await store.publicationCount()) >= limits.publishedApps) throw new HttpError(409, 'apps_full')
        if (!(await store.reserveName(project.id, worker, version.id))) throw new HttpError(409, 'name_taken')
      }
    } catch (error) {
      await runner.settle(turnId, { status: 'failed', code: error instanceof HttpError ? error.code : 'publish_failed', refund: true })
      throw error
    }
    runner.startPublish(project, turnId, worker, Boolean(existing?.url))
    res.status(201).json({ turn_id: turnId })
  })
  app.delete('/projects/:id/publish', async (req, res) => {
    const project = await owned(req, res)
    await runner.unpublish(project, await start(res, project.id, 'publish'))
    res.sendStatus(204)
  })

  app.post('/projects/:id/restore', async (req, res) => {
    const project = await owned(req, res)
    const version = (await store.versions(project.id)).find((item) => item.id === req.body?.version_id)
    if (!version) throw new HttpError(404, 'not_found')
    const turnId = await start(res, project.id, 'restore')
    runner.startRestore(project, turnId, version)
    res.status(201).json({ turn_id: turnId })
  })

  app.post('/projects/:id/preview', async (req, res) => {
    res.json({ url: await runner.openPreview((await owned(req, res)).id) })
  })
  app.post('/projects/:id/preview/keep', async (req, res) => {
    res.json({ running: await runner.keepPreview(await owned(req, res)) })
  })

  app.post('/projects/:id/errors', async (req, res) => {
    const project = await owned(req, res)
    runner.reportError(project.id, text(req.body?.message, 1_000))
    res.sendStatus(204)
  })

  app.post('/turns/:id/stop', async (req, res) => {
    const turn = await store.turnFor(userId(res), id(req))
    if (!turn) throw new HttpError(404, 'not_found')
    runner.stop(turn.id)
    res.sendStatus(204)
  })

  app.get('/turns/:id/stream', async (req, res) => {
    const turn = await store.turnFor(userId(res), id(req))
    if (!turn) throw new HttpError(404, 'not_found')
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' })
    res.flushHeaders()
    const write = (event: object) => res.write(`data: ${JSON.stringify(event)}\n\n`)
    const unwatch = runner.watch(turn.id, (event) => {
      if (event.type !== 'end') return write(event)
      write({ ...event, message: event.code && codes[event.code] })
      res.end()
    })
    if (!unwatch) {
      // It ended before the page connected. The saved project already has everything.
      const ended = await store.turnFor(userId(res), turn.id)
      write({ type: 'end', status: ended?.status, code: ended?.error_code, message: ended?.error_code && codes[ended.error_code] })
      return void res.end()
    }
    const heartbeat = setInterval(() => res.write(': still here\n\n'), heartbeatMs)
    res.on('close', () => {
      clearInterval(heartbeat)
      unwatch()
    })
  })

  app.use((_req, _res) => {
    throw new HttpError(404, 'not_found')
  })
  app.use((error: Error & { status?: number }, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(error)
    const code: Code = error instanceof HttpError ? error.code : error instanceof SlotsBusyError ? 'slots' : error.status && error.status < 500 ? 'bad_request' : 'internal'
    const status = error instanceof HttpError ? error.status : code === 'slots' ? 503 : (error.status ?? 500)
    if (status >= 500 && code !== 'slots' && code !== 'publishing_off') console.error(error)
    res.status(status).json({ error: { code, message: codes[code] } })
  })
  return app
}
