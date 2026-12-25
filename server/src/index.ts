import { geminiModel } from './agent/model.ts'
import { createApp } from './app.ts'
import { e2bBoxes } from './boxes.ts'
import { cloudflarePublisher } from './cloudflare.ts'
import { limits } from './limits.ts'
import { createRunner } from './runner.ts'
import { createStore } from './store.ts'

function env(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set. See .env.example.`)
  return value
}

env('E2B_API_KEY') // read by the E2B SDK itself
const store = createStore(env('SUPABASE_URL'), env('SUPABASE_SECRET_KEY'))
const model = geminiModel({ apiKey: env('GEMINI_API_KEY'), model: env('BUILD_MODEL'), thinking: process.env.BUILD_THINKING })
const publisher = cloudflarePublisher({ accountId: env('CLOUDFLARE_ACCOUNT_ID'), token: env('CLOUDFLARE_API_TOKEN') })
const runner = createRunner({ store, boxes: e2bBoxes, model, publisher, limits })

const interrupted = await runner.recover()
if (interrupted) console.log(`Settled ${interrupted} interrupted turn(s)`)

const port = Number(process.env.PORT ?? 3000)
createApp({ store, runner, limits, webOrigin: env('WEB_ORIGIN') }).listen(port, () => console.log(`Slug API on port ${port}, using ${model.name}`))
