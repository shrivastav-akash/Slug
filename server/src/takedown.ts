// Takes a published app down and blocks its owner from building or publishing (F40). From server/:
//   node --env-file=../.env src/takedown.ts <name>          for https://slug-<name>....workers.dev
import { cloudflarePublisher } from './cloudflare.ts'
import { createStore } from './store.ts'

const name = process.argv[2]?.replace(/^slug-/, '')
if (!name) throw new Error('Usage: node --env-file=../.env src/takedown.ts <name>')
const store = createStore(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!)
const publisher = cloudflarePublisher({ accountId: process.env.CLOUDFLARE_ACCOUNT_ID!, token: process.env.CLOUDFLARE_API_TOKEN! })

const worker = `slug-${name}`
const publication = await store.publicationNamed(worker)
await publisher.remove(worker)
console.log(`${worker} is offline`)
if (publication) {
  const project = await store.project(publication.project_id)
  await store.deletePublication(publication.project_id)
  if (project) await store.blockUser(project.user_id)
  console.log('Its owner is blocked')
}
