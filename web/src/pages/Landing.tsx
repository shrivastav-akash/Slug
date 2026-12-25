import { useEffect, useState } from 'react'
import { linkTo } from '../lib/router'
import { type Recording, Replay } from '../parts/Replay'
import { SignIn } from '../parts/SignIn'
import { buttonLook, Wordmark } from '../parts/ui'

// Everything on this page is static, so it works while the server sleeps (F42).
// Re-record with server/src/record-example.ts.
const examples = [
  { slug: 'world-clocks', title: 'World clocks', load: () => import('../demo/world-clocks.json') },
  { slug: 'best-value', title: 'Best value', load: () => import('../demo/best-value.json') },
  { slug: 'contrast', title: 'Contrast checker', load: () => import('../demo/contrast.json') },
]

const parts: [string, string][] = [
  ['It writes files, not snippets', 'A loop asks the model for the next step, checks the request, carries it out, and reports back. It ends when the app is finished, or when it reaches a limit on steps or time.'],
  ['The code runs somewhere safe', "Every project gets its own small Linux machine. It can reach the npm registry and nothing else, and it never holds Slug's keys."],
  ['You see it as it happens', 'The preview updates while files are being written. Close the tab halfway and the work carries on; come back and nothing is missing.'],
  ['It checks its own work', 'After each message, Slug builds the whole app and listens for errors in the preview. If something is broken, it goes back and fixes it.'],
  ['You can always go back', 'Every message that changes the app makes a new version, and Slug keeps the last 20. Restoring an old one adds it to the top, so you can change your mind again.'],
  ['Publishing is one button', 'The finished app gets a public link of its own. If a build fails, the version people are using stays up.'],
]

export function Landing({ signedIn }: { signedIn: boolean }) {
  const [chosen, setChosen] = useState(examples[0]!)
  const [recording, setRecording] = useState<Recording | null>(null)
  useEffect(() => {
    let current = true
    setRecording(null)
    void chosen.load().then((file) => { if (current) setRecording(file.default as unknown as Recording) })
    return () => { current = false }
  }, [chosen])
  const app = `/examples/${chosen.slug}/index.html`

  return (
    <div className="mx-auto max-w-6xl px-5 py-5">
      <header className="flex items-center justify-between"><Wordmark /></header>
      <main>
        <section className="grid gap-6 pt-16 pb-14 min-[900px]:pt-24">
          <h1 className="wide max-w-4xl text-[clamp(2.4rem,7vw,5.5rem)] leading-[0.98] font-extrabold tracking-tight text-balance">
            Describe an app. Watch it get set, line by line.
          </h1>
          <p className="max-w-xl text-lg text-lead">
            Slug writes a working web app from a plain description, shows it running while it builds, and lets you go back to earlier versions.
          </p>
          {signedIn ? <p><a {...linkTo('/projects')} className={buttonLook('solid')}>Open your projects</a></p> : <SignIn />}
        </section>

        <section aria-labelledby="builds" className="space-y-4 pb-20">
          <h2 id="builds" className="wide text-2xl font-extrabold">Three builds, exactly as they happened</h2>
          <div className="flex flex-wrap items-center gap-2">
            {examples.map((example) => (
              <button key={example.slug} type="button" aria-pressed={example === chosen} onClick={() => setChosen(example)} className={`min-h-9 rounded-type border border-ink px-3 font-semibold ${example === chosen ? 'bg-layout' : 'bg-proof hover:bg-layout'}`}>
                {example.title}
              </button>
            ))}
            <a href={app} target="_blank" rel="noreferrer" className="px-2 font-semibold underline">Open this app in a new tab</a>
          </div>
          {recording ? <Replay key={chosen.slug} recording={recording} app={app} title={chosen.title} /> : <div className="h-[38rem] border border-ink bg-proof" />}
        </section>

        <section aria-labelledby="how" className="pb-20">
          <h2 id="how" className="wide mb-6 text-2xl font-extrabold">What happens after you press send</h2>
          <dl className="grid border-t border-ink min-[700px]:grid-cols-2 min-[700px]:gap-x-10">
            {parts.map(([term, detail]) => (
              <div key={term} className="border-b border-rule py-5">
                <dt className="text-lg font-bold">{term}</dt>
                <dd className="max-w-prose text-lead">{detail}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-6 max-w-prose text-lead">
            Building is by invitation, because Slug runs entirely on free plans. Apps live in the browser: Slug can't add accounts, a database or payments to them, and says so if you ask.
          </p>
        </section>
      </main>
    </div>
  )
}
