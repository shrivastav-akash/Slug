import { linkTo } from '../lib/router'
import { buttonLook, Wordmark } from '../parts/ui'
import { SignIn } from '../parts/SignIn'

export function Landing({ signedIn }: { signedIn: boolean }) {
  return (
    <div className="mx-auto flex min-h-svh max-w-6xl flex-col px-5 py-5">
      <header><Wordmark /></header>
      <main className="grid flex-1 content-center gap-8 py-16">
        <h1 className="wide max-w-4xl text-[clamp(2.4rem,7vw,5.5rem)] leading-[0.98] font-extrabold tracking-tight text-balance">
          Describe an app. Watch it get set, line by line.
        </h1>
        <p className="max-w-xl text-lg text-lead">
          Slug writes a working web app from a plain description, shows it running while it builds, and keeps every version.
        </p>
        {signedIn ? <p><a {...linkTo('/projects')} className={buttonLook('solid')}>Open your projects</a></p> : <SignIn />}
      </main>
    </div>
  )
}
