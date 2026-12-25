import { type FormEvent, useEffect, useRef, useState } from 'react'
import { api, type Project } from '../lib/api'
import { Button, Problem } from './ui'

const suggest = (name: string) => name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').split('-').slice(0, 3).join('-').slice(0, 40)

/** Publishing runs as a turn, so the workspace follows it like any other. */
export function Publish({ project, busy, onStarted, onChanged }: { project: Project; busy: boolean; onStarted: (turnId: string) => void; onChanged: () => Promise<unknown> }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState(() => suggest(project.name))
  const [problem, setProblem] = useState('')
  const [working, setWorking] = useState(false)
  const live = project.publication
  const outdated = live && live.version_id !== project.current_version_id
  const version = project.versions.find(({ id }) => id === project.current_version_id)
  useEffect(() => setProblem(''), [name])

  async function run(work: () => Promise<void>) {
    setWorking(true)
    setProblem('')
    try {
      await work()
      dialog.current?.close()
    } catch (error) {
      setProblem((error as Error).message)
    } finally {
      setWorking(false)
    }
  }
  const publish = (event: FormEvent) => {
    event.preventDefault()
    void run(async () => onStarted((await api<{ turn_id: string }>('POST', `/projects/${project.id}/publish`, { name })).turn_id))
  }
  const unpublish = () => void run(async () => { await api('DELETE', `/projects/${project.id}/publish`); await onChanged() })

  return (
    <>
      <Button look="solid" disabled={!version} onClick={() => { setProblem(''); dialog.current?.showModal() }}>{live ? 'Published' : 'Publish'}</Button>
      <dialog ref={dialog} aria-labelledby="publish-title" className="m-auto w-[min(28rem,calc(100vw-2rem))] border border-ink bg-proof p-5 text-ink">
        <form onSubmit={publish} className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <h2 id="publish-title" className="wide text-xl font-extrabold">{live ? 'Your app is live' : 'Publish your app'}</h2>
            <button type="button" className="px-1 font-semibold underline" onClick={() => dialog.current?.close()}>Close</button>
          </div>
          {live ? (
            <>
              <a href={live.url} target="_blank" rel="noreferrer" className="block border border-ink bg-layout px-3 py-2 font-mono text-sm break-all underline">{live.url}</a>
              <p>{outdated ? `Version ${version?.number} hasn't been published yet.` : 'The latest version is live.'}</p>
            </>
          ) : (
            <>
              <p>Anyone with the link will be able to open it.</p>
              <label className="block space-y-1">
                <span className="font-semibold">Name in the link</span>
                <span className="flex items-center border border-ink bg-proof font-mono text-sm focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink">
                  <span className="pl-3 text-lead">slug-</span>
                  <input value={name} onChange={(event) => setName(event.target.value.toLowerCase())} required minLength={3} maxLength={40} autoCapitalize="none" autoComplete="off" spellCheck={false} aria-invalid={Boolean(problem)} className="min-w-0 flex-1 py-2 pr-3 outline-none" />
                </span>
              </label>
            </>
          )}
          {version && !version.checks_passed && <p className="text-correction">This version has errors, so publishing may fail.</p>}
          {problem && <Problem>{problem}</Problem>}
          {busy && <p className="text-lead">Wait for Slug to finish first.</p>}
          <div className="flex flex-wrap justify-end gap-2">
            {live && <Button look="danger" disabled={busy || working} onClick={unpublish}>Unpublish</Button>}
            {(!live || outdated) && <Button type="submit" look="solid" disabled={busy || working}>{live ? `Publish version ${version?.number}` : 'Publish'}</Button>}
          </div>
        </form>
      </dialog>
    </>
  )
}
