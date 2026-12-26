// Calls to Slug's API. The free server sleeps, so a request may first have to wait about a minute for it to wake.
import { useSyncExternalStore } from 'react'
import { supabase } from './auth'

const base: string = import.meta.env.VITE_API_URL ?? ''

export type Me = { email: string; prompts_left: number; blocked: boolean; resets_at: string }
export type ProjectSummary = { id: string; name: string; created_at: string }
export type Entry = { type: 'text'; text: string } | { type: 'tool'; name: string; paths: string[] }
export type TurnStatus = 'running' | 'done' | 'stopped' | 'failed' | 'interrupted'
export type Turn = { id: string; kind: 'chat' | 'restore' | 'publish'; status: TurnStatus; created_at: string; error: { code: string; message: string } | null; message: string; entries: Entry[] }
export type Version = { id: string; number: number; label: string; restored_from: number | null; size_bytes: number; checks_passed: boolean; turn_id: string | null; created_at: string }
export type Project = ProjectSummary & { publication: { name: string; url: string; version_id: string } | null; current_version_id: string | null; versions: Version[]; turns: Turn[] }
export type Phase = 'starting' | 'working' | 'checking' | 'repairing' | 'saving' | 'restoring' | 'building' | 'uploading'
export type LiveState = { turnId: string; phase: Phase; message: string; entries: Entry[]; preview: string | null; waiting: boolean; repair: number }
export type LiveEvent = { type: 'state'; state: LiveState } | { type: 'text'; text: string } | { type: 'end'; status: TurnStatus; code: string | null; message: string | null }

export class ApiError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

export type Connection = 'ok' | 'waking' | 'offline' | 'signed_out'
let connection: Connection = 'ok'
const listeners = new Set<() => void>()
function setConnection(next: Connection) {
  if (next === connection) return
  connection = next
  listeners.forEach((listener) => listener())
}
export const useConnection = () =>
  useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener) }, () => connection)

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const unreachable = () => new ApiError('offline', "Slug's server isn't answering. Check your connection and try again.")

/** One request with a login token. A 401 is retried once with a refreshed token. */
async function send(path: string, init: RequestInit): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const { data } = attempt === 0 ? await supabase!.auth.getSession() : await supabase!.auth.refreshSession()
    const response = await fetch(base + path, { ...init, headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session?.access_token ?? ''}` } })
    if (response.status !== 401) return response
    if (attempt > 0) {
      // Keep the page as it is, and let the banner offer a way back in.
      setConnection('signed_out')
      throw new ApiError('signed_out', 'Your sign-in has expired. Sign in again.')
    }
  }
}

let lastAnswer = 0
/** Waits for a sleeping server. Safe to repeat, unlike the request that follows. */
async function wake() {
  if (Date.now() - lastAnswer < 5 * 60_000) return
  for (const start = Date.now(); Date.now() - start < 100_000; ) {
    const awake = await fetch(`${base}/health`, { signal: AbortSignal.timeout(20_000) }).then((response) => response.ok, () => false)
    if (awake) {
      lastAnswer = Date.now()
      return setConnection('ok')
    }
    setConnection('waking')
    await pause(3_000)
  }
  setConnection('offline')
  throw unreachable()
}

export async function request(path: string, init: RequestInit = {}): Promise<Response> {
  await wake()
  let response: Response
  try {
    response = await send(path, init)
  } catch (error) {
    if (error instanceof ApiError || init.signal?.aborted) throw error
    lastAnswer = 0 // it may have gone to sleep, so check before the next request
    throw unreachable()
  }
  lastAnswer = Date.now()
  setConnection('ok')
  if (response.ok) return response
  const body = await response.json().catch(() => null)
  throw new ApiError(body?.error?.code ?? 'internal', body?.error?.message ?? 'Something went wrong. Try again.')
}

export async function api<T = void>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: object): Promise<T> {
  const response = await request(path, { method, body: body && JSON.stringify(body) })
  return (response.status === 204 ? undefined : await response.json()) as T
}

/**
 * Follows a running turn until it ends, reconnecting as often as needed.
 * Every connection starts with the whole state, so a gap can't lose or repeat anything.
 */
export async function follow(turnId: string, signal: AbortSignal, onEvent: (event: LiveEvent) => void) {
  for (let failures = 0; !signal.aborted; ) {
    try {
      const response = await request(`/turns/${turnId}/stream`, { signal })
      let buffer = ''
      const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        failures = 0
        buffer += value
        const parts = buffer.split('\n\n')
        buffer = parts.pop()!
        for (const part of parts) {
          if (!part.startsWith('data: ')) continue // a heartbeat
          const event = JSON.parse(part.slice(6)) as LiveEvent
          onEvent(event)
          if (event.type === 'end') return
        }
      }
    } catch (error) {
      if (signal.aborted) return
      if (error instanceof ApiError && (error.code === 'signed_out' || error.code === 'not_found')) throw error
      if (++failures > 8) throw error
    }
    await pause(1_000)
  }
}
