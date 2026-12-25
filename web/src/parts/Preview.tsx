import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import { Button } from './ui'

export type PreviewState = { status: 'starting' } | { status: 'live'; url: string } | { status: 'paused' } | { status: 'failed'; message: string } | { status: 'empty' }

export function Preview({ projectId, state, onPaused, onResume, onError }: { projectId: string; state: PreviewState; onPaused: () => void; onResume: () => void; onError: (message: string) => void }) {
  const [round, setRound] = useState(0)
  const live = state.status === 'live'
  const frame = useRef<HTMLIFrameElement>(null)
  const url = live ? state.url : null

  // Any window can send messages, so check both who sent it and where from. The text is still untrusted.
  useEffect(() => {
    if (!url) return
    const listen = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.origin !== new URL(url).origin) return
      const { type, message } = event.data ?? {}
      if (type === 'slug-preview-error' && typeof message === 'string' && message.trim()) onError(message.slice(0, 1_000))
    }
    window.addEventListener('message', listen)
    return () => window.removeEventListener('message', listen)
  }, [url, onError])

  // The sandbox pauses after 10 idle minutes. Keep it awake only while someone is looking.
  useEffect(() => {
    if (!live) return
    const check = async () => {
      if (document.hidden) return
      const { running } = await api<{ running: boolean }>('POST', `/projects/${projectId}/preview/keep`).catch(() => ({ running: true }))
      if (!running) onPaused()
    }
    const timer = setInterval(check, 60_000)
    document.addEventListener('visibilitychange', check)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', check) }
  }, [live, projectId, onPaused])

  return (
    <section aria-label="Preview" className="flex h-full min-h-0 min-w-0 flex-col bg-proof">
      <div className="flex min-h-11 items-center justify-end gap-1 border-b border-rule px-2">
        <a href="#galley" className="sr-only focus:not-sr-only focus:px-2">Skip the preview</a>
        {live && (
          <>
            <Button look="quiet" onClick={() => setRound(round + 1)}>Reload</Button>
            <a className="inline-flex min-h-9 items-center rounded-type px-3 font-semibold hover:bg-layout" href={state.url} target="_blank" rel="noreferrer">Open in a new tab</a>
          </>
        )}
      </div>
      {live ? (
        // No allow-top-navigation: a generated app must not be able to replace Slug's own page.
        <iframe ref={frame} key={`${state.url} ${round}`} title="Preview of your app" src={state.url} className="min-h-0 w-full flex-1 bg-white" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads" allow="clipboard-write" />
      ) : (
        <div className="grid flex-1 place-content-center justify-items-center gap-3 p-6 text-center" role="status">
          {state.status === 'starting' && <p className="font-semibold">Starting the preview</p>}
          {state.status === 'empty' && <p className="text-lead">Your app will appear here once Slug starts building.</p>}
          {state.status === 'paused' && (<><p>The preview is paused to save resources.</p><Button look="solid" onClick={onResume}>Resume preview</Button></>)}
          {state.status === 'failed' && (<><p className="max-w-sm">{state.message}</p><Button onClick={onResume}>Try again</Button></>)}
        </div>
      )}
    </section>
  )
}
