// Signs you in to a local copy of Slug, which has no Google or GitHub login. From server/: npm run login
// Creates one local user, gives it 20 prompts, and prints a one-time sign-in link.
import { createClient } from '@supabase/supabase-js'

const url = process.env.SUPABASE_URL ?? ''
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(url)) throw new Error('This only works with a local Supabase. Check SUPABASE_URL in .env.local.')
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY ?? '', { auth: { persistSession: false } })

const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email: 'dev@slug.local', options: { redirectTo: 'http://localhost:5173/projects' } })
if (error) throw error
const { error: failed } = await admin.from('profiles').upsert({ user_id: data.user.id, prompts_left: 20 })
if (failed) throw new Error(failed.message)
console.log(`Open this link once, with the web app running:\n\n${data.properties.action_link}\n`)
