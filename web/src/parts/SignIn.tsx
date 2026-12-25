import { useEffect, useState } from 'react'
import { type Provider, providers, signIn, supabase } from '../lib/auth'
import { Button } from './ui'

const names = { google: 'Google', github: 'GitHub' }

export function SignIn() {
  const [available, setAvailable] = useState<Provider[] | null>(null)
  const [problem, setProblem] = useState('')
  useEffect(() => {
    if (supabase) providers().then(setAvailable, () => setProblem("Sign-in isn't available right now. Try again in a minute."))
  }, [])
  // Supabase returns here with the reason when someone cancels, or a sign-in fails.
  const [returned] = useState(() => new URLSearchParams(location.hash.slice(1) || location.search).get('error_description'))
  if (!supabase) return <p className="text-lead">Sign-in isn't set up on this copy of Slug.</p>
  return (
    <div className="flex flex-wrap items-center gap-2">
      {available?.map((provider, i) => (
        <Button key={provider} look={i === 0 ? 'solid' : 'line'} onClick={() => signIn(provider).catch(() => setProblem("Sign-in didn't start. Try again."))}>
          Continue with {names[provider]}
        </Button>
      ))}
      {available?.length === 0 && <p className="text-lead">Sign-in isn't set up yet.</p>}
      {(problem || returned) && <p role="alert" className="text-correction">{problem || `Sign-in didn't finish: ${returned}`}</p>}
    </div>
  )
}
