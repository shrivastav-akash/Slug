import { type ReactNode, useEffect, useRef } from 'react'
import type { Entry, LiveState, Turn, Version } from '../lib/api'
import { Prose } from './ui'

const verbs: Record<string, string> = {
  list_files: 'Looked at the files', read_file: 'Read', search_files: 'Searched the files', write_files: 'Wrote', edit_file: 'Edited',
  delete_file: 'Deleted', rename_file: 'Renamed', add_packages: 'Added packages', get_errors: 'Checked for errors',
}

function Entries({ entries }: { entries: Entry[] }) {
  return entries.map((entry, i) =>
    entry.type === 'text' ? (
      <Prose key={i} text={entry.text} />
    ) : (
      // Consecutive steps sit close together, like lines of type.
      <p key={i} className="flex gap-2 text-sm text-lead [&+p]:-mt-2">
        <span className="shrink-0">{verbs[entry.name] ?? entry.name}</span>
        <span className="flex min-w-0 flex-wrap gap-x-2 font-mono text-[13px] leading-[21px]">
          {entry.paths.map((path) => <span key={path} className="min-w-0 break-words">{path.replace(/^src\//, '')}</span>)}
        </span>
      </p>
    ),
  )
}

const TurnBlock = ({ message, children }: { message: string; children: ReactNode }) => (
  <article className="space-y-3 border-b border-rule px-4 py-5">
    {message && <h3 className="border-l-4 border-ink pl-3 font-semibold break-words whitespace-pre-wrap">{message}</h3>}
    {children}
  </article>
)

export function phaseLabel({ phase, entries, waiting, repair }: LiveState): string {
  if (waiting) return 'The model is busy. Trying again shortly'
  if (phase === 'starting') return 'Opening the workspace'
  if (phase === 'checking') return 'Checking the app'
  if (phase === 'repairing') return `Fixing a problem (${repair} of 3)`
  if (phase === 'building') return 'Building the finished app'
  if (phase === 'uploading') return 'Putting it online'
  if (phase === 'restoring') return 'Putting the files back'
  if (phase === 'saving') return 'Saving this version'
  const last = entries.at(-1)
  return last?.type === 'tool' ? ({ write_files: 'Writing files', edit_file: 'Editing', add_packages: 'Adding packages', get_errors: 'Checking for errors' }[last.name] ?? 'Reading the project') : 'Thinking'
}

export function Chat({ turns, live, versions }: { turns: Turn[]; live: LiveState | null; versions: Version[] }) {
  const box = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  // Follow new text only if the reader is already at the bottom.
  // Scrolls this box only: scrollIntoView would also drag the public page along.
  useEffect(() => { if (pinned.current && box.current) box.current.scrollTop = box.current.scrollHeight })

  return (
    <div ref={box} className="min-h-0 flex-1 overflow-y-auto" tabIndex={0} role="region" aria-label="Chat" onScroll={({ currentTarget: at }) => { pinned.current = at.scrollHeight - at.scrollTop - at.clientHeight < 80 }}>
      {turns.filter((turn) => turn.id !== live?.turnId && turn.status !== 'running').map((turn) => {
        const version = versions.find((item) => item.turn_id === turn.id)
        if (turn.kind === 'publish') {
          return <p key={turn.id} className={`border-b border-rule px-4 py-4 text-sm ${turn.error ? 'text-correction' : 'text-lead'}`}>{turn.error ? turn.error.message : 'You changed what is published.'}</p>
        }
        if (turn.kind === 'restore') {
          return (
            <p key={turn.id} className="border-b border-rule px-4 py-4 text-sm text-lead">
              {turn.error ? turn.error.message : version ? `You restored version ${version.restored_from}. It is now version ${version.number}.` : 'You restored an earlier version.'}
            </p>
          )
        }
        return (
          <TurnBlock key={turn.id} message={turn.message}>
            <Entries entries={turn.entries} />
            {turn.status === 'stopped' && <p className="text-lead">You stopped this turn. The files so far are kept.</p>}
            {turn.error && <p className="border-l-4 border-correction pl-3">{turn.error.message}</p>}
            {version && (
              <p className={`text-sm font-semibold ${version.checks_passed ? 'text-passed' : 'text-correction'}`}>
                {version.checks_passed ? '✓' : '✕'} Version {version.number} {version.checks_passed ? 'passed its checks' : 'has errors'}
              </p>
            )}
          </TurnBlock>
        )
      })}
      {live && (
        <TurnBlock message={live.message}>
          <Entries entries={live.entries} />
          <p className="flex items-center gap-2 font-semibold">
            <span aria-hidden className="inline-block h-3 w-6 animate-pulse bg-layout outline outline-ink" />
            {phaseLabel(live)}
          </p>
        </TurnBlock>
      )}
    </div>
  )
}
