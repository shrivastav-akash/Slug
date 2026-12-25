import { useEffect, useRef, useState } from 'react'
import type { Version } from '../lib/api'
import { Button } from './ui'

const time = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

/** How much a version changed the files, as a bar length from 45% to 100%. */
function length(versions: Version[], i: number): number {
  const change = Math.abs(versions[i]!.size_bytes - (versions[i - 1]?.size_bytes ?? 0))
  return Math.min(100, 45 + Math.log10(1 + change) * 14)
}

/** Every version as a solid bar, like lines of type in a tray. The newest is on top. */
export function Galley({ versions, currentId, busy, onRestore }: { versions: Version[]; currentId: string | null; busy?: boolean; onRestore?: (version: Version) => Promise<void> }) {
  const [openId, setOpenId] = useState<string | null>(null)
  // Only a version that arrives while the page is open slides in.
  const seen = useRef<Set<string> | null>(null)
  const isNew = (id: string) => seen.current !== null && !seen.current.has(id)
  useEffect(() => { seen.current = new Set(versions.map(({ id }) => id)) }, [versions])

  const list = useRef<HTMLOListElement>(null)
  /** Puts keyboard focus back on the bar that opened the panel. */
  function close() {
    list.current?.querySelector<HTMLElement>('[aria-expanded=true]')?.focus()
    setOpenId(null)
  }
  const open = versions.find(({ id }) => id === openId)
  return (
    <section id="galley" aria-label="Versions" className="relative h-full min-h-0">
      <ol ref={list} className="flex h-full flex-col gap-1.5 overflow-x-hidden overflow-y-auto p-2" reversed>
        {versions.map((version, i) => ({ version, width: length(versions, i) })).reverse().map(({ version, width }) => {
          const current = version.id === currentId
          return (
            <li key={version.id} className={isNew(version.id) ? 'animate-cast' : ''}>
              <button
                type="button" aria-expanded={openId === version.id} aria-current={current || undefined}
                aria-label={`Version ${version.number}${current ? ', current' : ''}${version.checks_passed ? '' : ', has errors'}`}
                onClick={() => setOpenId(openId === version.id ? null : version.id)}
                style={{ '--length': `${width}%` } as React.CSSProperties}
                className={`flex h-7 w-full items-center justify-between rounded-type border border-ink pl-2 font-mono text-sm font-semibold min-[900px]:w-(--length) ${current ? 'bg-layout' : 'bg-ink text-proof hover:bg-lead'}`}
              >
                {version.number}
                {!version.checks_passed && <span aria-hidden className="grid h-full w-4 place-items-center bg-correction text-xs text-proof">✕</span>}
              </button>
            </li>
          )
        })}
        {versions.length === 0 && <li className="list-none text-xs text-lead">No versions yet</li>}
      </ol>
      {open && (
        <div role="dialog" aria-label={`Version ${open.number}`} onKeyDown={(event) => event.key === 'Escape' && close()} className="absolute inset-x-2 bottom-2 z-10 animate-rise space-y-3 border border-ink bg-proof p-4 min-[900px]:inset-x-auto min-[900px]:top-2 min-[900px]:right-full min-[900px]:bottom-auto min-[900px]:mr-1 min-[900px]:w-72">
          <div className="flex items-start justify-between gap-2">
            <h2 className="font-bold">Version {open.number}</h2>
            <button type="button" autoFocus className="px-1 font-semibold underline" onClick={close}>Close</button>
          </div>
          <p className="break-words">{open.label}</p>
          <p className="text-sm text-lead">{open.created_at && time.format(new Date(open.created_at))}{open.restored_from ? ` · restored from version ${open.restored_from}` : ''}</p>
          <p className={`text-sm font-semibold ${open.checks_passed ? 'text-passed' : 'text-correction'}`}>{open.checks_passed ? '✓ Passed its checks' : '✕ Has errors'}</p>
          {open.id === currentId || !onRestore ? <p className="text-sm">This is the current version.</p> : (
            <>
              <p className="text-sm text-lead">Restoring adds these files as a new version. Later versions stay available.</p>
              <Button look="solid" disabled={busy} onClick={() => { close(); void onRestore(open) }}>Restore version {open.number}</Button>
              {busy && <p className="text-sm text-lead">Wait for Slug to finish first.</p>}
            </>
          )}
        </div>
      )}
    </section>
  )
}
