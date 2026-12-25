import { useConnection } from '../lib/api'
import { SignIn } from './SignIn'

export function Banner() {
  const connection = useConnection()
  if (connection === 'ok') return null
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-ink bg-layout px-4 py-2 font-semibold">
      {connection === 'waking' && "Waking up Slug's server. This takes about a minute after a quiet spell."}
      {connection === 'offline' && "Slug's server isn't answering. Your work is saved; try again in a few minutes."}
      {connection === 'signed_out' && (<><span>Your sign-in has expired.</span><SignIn /></>)}
    </div>
  )
}
