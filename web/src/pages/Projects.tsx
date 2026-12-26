import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, api, type Me, type ProjectSummary } from '../lib/api'
import { supabase } from '../lib/auth'
import { go, linkTo } from '../lib/router'
import { Composer, FreeTierNotice } from '../parts/Composer'
import { Button, Problem, Wordmark } from '../parts/ui'

const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

export function Projects() {
  const [me, setMe] = useState<Me | null>(null)
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null)
  const [problem, setProblem] = useState('')
  const load = useCallback(async () => {
    try {
      const [profile, list] = await Promise.all([api<Me>('GET', '/me'), api<ProjectSummary[]>('GET', '/projects')])
      setMe(profile)
      setProjects(list)
      setProblem('')
    } catch (error) {
      setProblem((error as Error).message)
    }
  }, [])
  useEffect(() => { document.title = 'Projects · Slug'; void load() }, [load])

  const dialog = useRef<HTMLDialogElement>(null)
  const [doomed, setDoomed] = useState<ProjectSummary | null>(null)
  useEffect(() => { if (doomed) dialog.current?.showModal() }, [doomed])
  async function remove() {
    const id = doomed?.id
    dialog.current?.close()
    try {
      await api('DELETE', `/projects/${id}`)
    } catch (error) {
      return setProblem((error as Error).message)
    }
    await load()
  }

  async function build(message: string) {
    setProblem('')
    try {
      const { project_id } = await api<{ project_id: string }>('POST', '/projects', { message })
      go(`/p/${project_id}`)
    } catch (error) {
      setProblem(error instanceof ApiError && error.code === 'daily_limit' && me ? `${error.message} That's ${new Date(me.resets_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} for you.` : (error as Error).message)
      throw error
    }
  }

  return (
    <div className="mx-auto max-w-4xl px-5 py-5">
      <header className="flex items-center justify-between gap-4">
        <Wordmark to="/projects" />
        <div className="flex items-center gap-3">
          <span className="hidden text-lead sm:inline">{me?.email}</span>
          <Button look="quiet" onClick={() => void supabase!.auth.signOut().then(() => go('/'))}>Sign out</Button>
        </div>
      </header>
      <main className="space-y-10 py-12">
        <section className="space-y-4">
          <h1 className="wide text-4xl font-extrabold tracking-tight">What should we build?</h1>
          {me?.prompts_left === 0 ? (
            <div className="border border-ink bg-layout p-4">
              <p className="font-semibold">You have no prompts left.</p>
              <p>Building is by invitation. Ask the person who shared Slug with you for some prompts, or <a {...linkTo('/')} className="font-semibold underline">watch three real builds</a>.</p>
            </div>
          ) : (
            <>
              <Composer label="Describe an app" placeholder="A packing list that sorts itself by how long I'm away" button="Build it" onSend={build} />
              <FreeTierNotice />
              {me && <p className="text-sm text-lead">{me.prompts_left === 1 ? '1 prompt left' : `${me.prompts_left} prompts left`}. Each message uses one.</p>}
            </>
          )}
          {problem && <Problem>{problem} {!projects && <button type="button" className="font-semibold underline" onClick={() => void load()}>Try again</button>}</Problem>}
        </section>
        <section aria-labelledby="yours">
          <h2 id="yours" className="border-b border-ink pb-2 text-lg font-bold">Your projects</h2>
          {!projects && !problem && <p className="py-4 text-lead">Loading your projects</p>}
          {projects?.length === 0 && <p className="py-4 text-lead">Nothing yet. Your first app will appear here.</p>}
          <ul>
            {projects?.map((project) => (
              <li key={project.id} className="flex items-center gap-1 border-b border-rule">
                <a {...linkTo(`/p/${project.id}`)} className="flex min-w-0 flex-1 items-baseline justify-between gap-4 px-2 py-3 transition-colors duration-150 hover:bg-layout">
                  <span className="min-w-0 truncate font-semibold">{project.name}</span>
                  <span className="shrink-0 font-mono text-sm text-lead">{day.format(new Date(project.created_at))}</span>
                </a>
                <Button look="quiet" aria-label={`Delete ${project.name}`} onClick={() => setDoomed(project)}>Delete</Button>
              </li>
            ))}
          </ul>
        </section>
        <dialog ref={dialog} onClose={() => setDoomed(null)} aria-labelledby="delete-title" className="m-auto w-[min(28rem,calc(100vw-2rem))] space-y-4 border border-ink bg-proof p-5 text-ink">
          <h2 id="delete-title" className="text-xl font-bold">Delete this project?</h2>
          <p className="break-words">“{doomed?.name}”, its chat and every version will be gone for good. If it's published, its link will stop working.</p>
          <div className="flex justify-end gap-2">
            <Button onClick={() => dialog.current?.close()}>Keep it</Button>
            <Button look="danger" onClick={() => void remove()}>Delete project</Button>
          </div>
        </dialog>
      </main>
    </div>
  )
}
