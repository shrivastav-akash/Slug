import { useEffect, useMemo, useState } from 'react'
import type { LiveEvent, LiveState, Turn, Version } from '../lib/api'
import { Chat } from './Chat'
import { Galley } from './Galley'
import { Button } from './ui'

export type Recording = { message: string; size: number; events: { at: number; event: LiveEvent }[] }

const LENGTH = 20_000 // a build takes about a minute, and is shown in 20 seconds

/** Everything that had happened by a moment of the recording. The first state is empty, not missing. */
function stateAt({ events }: Recording, time: number): LiveState | null {
  let state: LiveState | null = null
  for (const { at, event } of events) {
    if (at > time) break
    if (event.type === 'state') state = structuredClone(event.state)
    else if (event.type === 'text' && state) {
      const last = state.entries.at(-1)
      if (last?.type === 'text') last.text += event.text
      else state.entries.push({ type: 'text', text: event.text })
    }
  }
  return state
}

/** Plays a real build back through the same parts the workspace uses. Needs no server. */
export function Replay({ recording, app, title }: { recording: Recording; app: string; title: string }) {
  const total = recording.events.at(-1)!.at
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches)
  const done = time >= total

  useEffect(() => {
    if (!playing || done) return
    const timer = setInterval(() => setTime((now) => Math.min(total, now + (total / LENGTH) * 100)), 100)
    return () => clearInterval(timer)
  }, [playing, done, total])

  const live = useMemo(() => stateAt(recording, time), [recording, time])
  const version: Version = { id: 'v1', number: 1, label: recording.message, restored_from: null, size_bytes: recording.size, checks_passed: true, turn_id: 'demo', created_at: '' }
  const turn: Turn = { id: 'demo', kind: 'chat', status: 'done', created_at: '', error: null, message: recording.message, entries: live?.entries ?? [] }

  return (
    <figure className="border border-ink bg-proof">
      <div className="grid min-[900px]:h-[34rem] min-[900px]:grid-cols-[320px_minmax(0,1fr)_72px]">
        <div className="flex h-72 min-h-0 flex-col border-ink max-[899px]:border-b min-[900px]:h-auto min-[900px]:border-r">
          <Chat turns={done ? [turn] : []} live={done ? null : (live ?? { turnId: 'demo', phase: 'starting', message: recording.message, entries: [], preview: null, waiting: false, repair: 0 })} versions={done ? [version] : []} />
        </div>
        <div className="h-[30rem] min-h-0 bg-white min-[900px]:h-auto">
          {done ? (
            <iframe title={`${title}, the finished app`} src={app} sandbox="allow-scripts allow-forms allow-modals" className="h-full w-full animate-rise" />
          ) : (
            <p className="grid h-full place-content-center p-6 text-lead">The app appears here when it's built.</p>
          )}
        </div>
        <div className="border-ink bg-bench max-[899px]:hidden min-[900px]:border-l"><Galley versions={done ? [version] : []} currentId="v1" /></div>
      </div>
      <figcaption className="flex flex-wrap items-center gap-3 border-t border-ink bg-bench px-3 py-2">
        <Button onClick={() => { if (done) { setTime(0); setPlaying(true) } else setPlaying(!playing) }}>{done ? 'Play again' : playing ? 'Pause' : 'Play'}</Button>
        {!done && <Button look="quiet" onClick={() => setTime(total)}>Skip to the finished app</Button>}
        <div aria-hidden className="h-2 min-w-24 flex-1 border border-ink bg-proof"><div className="h-full bg-layout" style={{ width: `${(time / total) * 100}%` }} /></div>
        <span className="text-sm text-lead">A real build of {Math.round(total / 1000)} seconds, played in {LENGTH / 1000}</span>
      </figcaption>
    </figure>
  )
}
