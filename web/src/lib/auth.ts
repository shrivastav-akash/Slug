// Supabase is used for login only. All data goes through Slug's API.
import { createClient, type Session } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'

const url: string = import.meta.env.VITE_SUPABASE_URL ?? ''
const key: string = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ''
/** Null when login isn't configured, so the public page still works. */
export const supabase = url && key ? createClient(url, key) : null

/** undefined while loading, null when signed out. */
export function useSession(): Session | null | undefined {
  const [session, setSession] = useState<Session | null | undefined>(supabase ? undefined : null)
  useEffect(() => {
    if (!supabase) return
    void supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next))
    return () => data.subscription.unsubscribe()
  }, [])
  return session
}

export type Provider = 'google' | 'github'

/** Only the providers that are switched on, so no button leads to an error page. */
export async function providers(): Promise<Provider[]> {
  const response = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } })
  const { external } = await response.json()
  return (['google', 'github'] as const).filter((name) => external?.[name])
}

export async function signIn(provider: Provider) {
  const back = location.pathname === '/' ? '/projects' : location.pathname
  const { error } = await supabase!.auth.signInWithOAuth({ provider, options: { redirectTo: location.origin + back } })
  if (error) throw error
}
