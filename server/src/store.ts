// Every database and storage call. The secret key bypasses row security, so anything a user asks for
// must go through a function here that filters by user.
import { createClient } from '@supabase/supabase-js'
import type { Conversation } from './agent/conversation.ts'
import type { Step, Usage } from './agent/model.ts'
import type { Code } from './codes.ts'
import { limits } from './limits.ts'

export type Project = { id: string; user_id: string; name: string; sandbox_id: string | null; current_version_id: string | null; created_at: string }
export type TurnKind = 'chat' | 'restore' | 'publish'
export type TurnStatus = 'running' | 'done' | 'stopped' | 'failed' | 'interrupted'
export type Turn = { id: string; project_id: string; kind: TurnKind; status: TurnStatus; error_code: Code | null; created_at: string }
export type Version = { id: string; project_id: string; number: number; turn_id: string | null; restored_from: number | null; label: string; snapshot_path: string; size_bytes: number; checks_passed: boolean; created_at: string }
export type Publication = { project_id: string; worker_name: string; version_id: string; url: string }
export type StoredMessage = { id: number; turn_id: string; content: Step[]; starts_context: boolean }

const PAGE = 1_000 // Supabase returns at most this many rows and doesn't say when there are more
const TURN = 'id, project_id, kind, status, error_code, created_at'
const PROJECT = 'id, user_id, name, sandbox_id, current_version_id, created_at'

export type Store = ReturnType<typeof createStore>

export function createStore(url: string, secretKey: string) {
  const db = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } })

  /** Supabase returns errors instead of throwing them. */
  async function ok<T>(query: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> {
    const { data, error } = await query
    if (error) throw new Error(`Database: ${error.message}`, { cause: error })
    return data as NonNullable<T>
  }
  const files = () => db.storage.from('snapshots')

  async function messages(projectId: string): Promise<StoredMessage[]> {
    const all: StoredMessage[] = []
    for (let last = 0; ; ) {
      const page: StoredMessage[] = await ok(db.from('messages').select('id, turn_id, content, starts_context').eq('project_id', projectId).gt('id', last).order('id').limit(PAGE))
      all.push(...page)
      if (page.length < PAGE) return all
      last = page.at(-1)!.id
    }
  }

  return {
    /** Checks a login token. Returns null when it's missing, expired or fake. */
    async user(token: string): Promise<{ id: string; email: string } | null> {
      const { data } = await db.auth.getClaims(token)
      if (!data || data.claims.is_anonymous) return null
      return { id: data.claims.sub, email: String(data.claims.email ?? '') }
    },

    async profile(userId: string): Promise<{ prompts_left: number; blocked: boolean }> {
      await ok(db.from('profiles').upsert({ user_id: userId }, { onConflict: 'user_id', ignoreDuplicates: true }).select())
      return ok(db.from('profiles').select('prompts_left, blocked').eq('user_id', userId).single())
    },

    projects: (userId: string): Promise<Project[]> =>
      ok(db.from('projects').select(PROJECT).eq('user_id', userId).is('deleting_at', null).order('created_at', { ascending: false })),

    /** The access check for everything about one project. */
    async projectFor(userId: string, id: string): Promise<Project | null> {
      return (await ok(db.from('projects').select(PROJECT).eq('id', id).eq('user_id', userId).is('deleting_at', null)))[0] ?? null
    },
    async project(id: string): Promise<Project | null> {
      return (await ok(db.from('projects').select(PROJECT).eq('id', id)))[0] ?? null
    },
    createProject: async (userId: string, name: string): Promise<string | null> => {
      const { data, error } = await db.rpc('create_project', { p_user: userId, p_name: name, p_max: limits.projectsPerUser })
      if (error) throw new Error(`Database: ${error.message}`)
      return data
    },
    /** For a project whose first turn was refused, so it has nothing to clean up. */
    dropEmptyProject: (id: string) => ok(db.from('projects').delete().eq('id', id).is('sandbox_id', null).is('current_version_id', null).select('id')),
    renameProject: (id: string, name: string) => ok(db.from('projects').update({ name }).eq('id', id).select('id')),
    setSandbox: (id: string, sandboxId: string | null) => ok(db.from('projects').update({ sandbox_id: sandboxId }).eq('id', id).select('id')),

    startTurn: (userId: string, projectId: string, kind: TurnKind, caps = limits): Promise<{ turn_id: string } | { error: Code }> =>
      ok(db.rpc('start_turn', { p_user: userId, p_project: projectId, p_kind: kind, p_daily_cap: caps.promptsPerDay, p_max_running: caps.turnsAtOnce })),
    /** Returns false if the turn had already ended. */
    finishTurn: (turnId: string, status: TurnStatus, code: Code | null, refund: boolean): Promise<boolean> =>
      ok(db.rpc('finish_turn', { p_turn: turnId, p_status: status, p_error: code, p_refund: refund })),
    async turnFor(userId: string, id: string): Promise<Turn | null> {
      const rows = await ok(db.from('turns').select(`${TURN}, projects!inner(user_id)`).eq('id', id).eq('projects.user_id', userId))
      return (rows[0] as unknown as Turn) ?? null
    },
    turns: (projectId: string): Promise<Turn[]> => ok(db.from('turns').select(TURN).eq('project_id', projectId).order('created_at')),
    runningTurns: (): Promise<Turn[]> => ok(db.from('turns').select(TURN).eq('status', 'running')),

    messages,
    conversation: (projectId: string, turnId: string): Conversation => ({
      async load() {
        const all = await messages(projectId)
        return all.slice(Math.max(0, all.findLastIndex((message) => message.starts_context))).flatMap((message) => message.content)
      },
      async append(steps) {
        if (steps.length === 0) return
        const role = steps.some((step) => step.type === 'user_input' || step.type === 'function_result') ? 'user' : 'assistant'
        await ok(db.from('messages').insert({ project_id: projectId, turn_id: turnId, role, content: steps }).select('id'))
      },
      restart: async (steps) => void (await ok(db.from('messages').insert({ project_id: projectId, turn_id: turnId, role: 'user', content: steps, starts_context: true }).select('id'))),
    }),
    addUsage: (userId: string, turnId: string, model: string, usage: Usage) =>
      ok(db.from('usage_events').insert({ user_id: userId, turn_id: turnId, model, input_tokens: usage.input, cached_tokens: usage.cached, thought_tokens: usage.thought, output_tokens: usage.output }).select('id')),

    versions: (projectId: string): Promise<Version[]> => ok(db.from('versions').select('*').eq('project_id', projectId).order('number')),
    addVersion: (v: { project: string; turn: string | null; label: string; path: string; size: number; passed: boolean; restoredFrom?: number }): Promise<Version> =>
      ok(db.rpc('add_version', { p_project: v.project, p_turn: v.turn, p_label: v.label, p_path: v.path, p_size: v.size, p_passed: v.passed, p_restored_from: v.restoredFrom ?? null })),

    /**
     * Reserves a name before anything is uploaded, so nobody can overwrite another live app.
     * An empty url means that it isn't live yet. Returns false if the name is taken.
     */
    async reserveName(projectId: string, worker: string, versionId: string): Promise<boolean> {
      const { error } = await db.from('publications').insert({ project_id: projectId, worker_name: worker, version_id: versionId, url: '' })
      if (error && error.code !== '23505') throw new Error(`Database: ${error.message}`)
      return !error
    },
    setPublication: (projectId: string, versionId: string, url: string) => ok(db.from('publications').update({ version_id: versionId, url }).eq('project_id', projectId).select('project_id')),
    deletePublication: (projectId: string) => ok(db.from('publications').delete().eq('project_id', projectId).select('project_id')),
    async publicationCount(): Promise<number> {
      const { count, error } = await db.from('publications').select('*', { count: 'exact', head: true })
      if (error || count === null) throw new Error(`Database: ${error?.message}`)
      return count
    },
    publicationNamed: async (worker: string): Promise<Publication | null> =>
      (await ok(db.from('publications').select('project_id, worker_name, version_id, url').eq('worker_name', worker)))[0] ?? null,
    blockUser: (userId: string) => ok(db.from('profiles').update({ blocked: true }).eq('user_id', userId).select('user_id')),

    /** Hides the project and stops new turns from starting. The caller then checks that none is running. */
    markDeleting: (id: string, deleting: boolean) => ok(db.from('projects').update({ deleting_at: deleting ? new Date().toISOString() : null }).eq('id', id).select('id')),
    deletingProjects: (): Promise<Project[]> => ok(db.from('projects').select(PROJECT).not('deleting_at', 'is', null)),
    deleteProject: (id: string) => ok(db.from('projects').delete().eq('id', id).select('id')),
    async snapshotPaths(projectId: string): Promise<string[]> {
      return (await ok(files().list(projectId, { limit: 1_000 }))).map(({ name }) => `${projectId}/${name}`)
    },
    setPassed: (id: string) => ok(db.from('versions').update({ checks_passed: true }).eq('id', id).select('id')),
    deleteVersion: (id: string) => ok(db.from('versions').delete().eq('id', id).select('id')),
    async publication(projectId: string): Promise<Publication | null> {
      return (await ok(db.from('publications').select('project_id, worker_name, version_id, url').eq('project_id', projectId)))[0] ?? null
    },

    async deleteSnapshots(paths: string[]) {
      if (paths.length > 0) await ok(files().remove(paths))
    },
    async saveSnapshot(path: string, bytes: Uint8Array) {
      await ok(files().upload(path, bytes as Uint8Array<ArrayBuffer>, { upsert: true, contentType: 'application/gzip' }))
    },
    async loadSnapshot(path: string): Promise<Uint8Array> {
      return new Uint8Array(await (await ok(files().download(path))).arrayBuffer())
    },
  }
}
