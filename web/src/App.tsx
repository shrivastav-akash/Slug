import { useEffect } from 'react'
import { useSession } from './lib/auth'
import { go, linkTo, usePath } from './lib/router'
import { Landing } from './pages/Landing'
import { Projects } from './pages/Projects'
import { Workspace } from './pages/Workspace'
import { Banner } from './parts/Banner'
import { SignIn } from './parts/SignIn'
import { buttonLook, Wordmark } from './parts/ui'

export function App() {
  const path = usePath()
  const session = useSession()
  const project = /^\/p\/([0-9a-f-]{36})$/.exec(path)?.[1]
  const known = path === '/' || path === '/projects' || Boolean(project)

  // Signing in from the public page leads to the projects.
  useEffect(() => { if (session && path === '/' && location.hash.includes('access_token')) go('/projects', true) }, [session, path])

  if (path === '/') return <Landing signedIn={Boolean(session)} />
  if (!known) {
    return (
      <main className="grid min-h-svh place-content-center justify-items-center gap-4 p-6 text-center">
        <Wordmark /><h1 className="text-xl font-bold">There's nothing at this address.</h1>
        <a {...linkTo('/')} className={buttonLook()}>Go to the start page</a>
      </main>
    )
  }
  if (session === undefined) return <p role="status" className="p-6 text-lead">Checking your sign-in</p>
  if (session === null) {
    return (
      <main className="grid min-h-svh place-content-center gap-4 p-6">
        <div><Wordmark /></div><h1 className="wide text-2xl font-extrabold">Sign in to continue</h1><SignIn />
      </main>
    )
  }
  return <><Banner />{project ? <Workspace key={project} id={project} /> : <Projects />}</>
}
