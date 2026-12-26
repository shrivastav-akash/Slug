// Publishes an app as its own static Cloudflare Worker: https://slug-<name>.<account>.workers.dev
// API: https://developers.cloudflare.com/workers/static-assets/direct-upload/
import { createHash } from 'node:crypto'
import { extname } from 'node:path'

export type AppFiles = Map<string, Uint8Array>
export type Publisher = {
  /** Uploads the files and makes them live in one step. Returns the public address. */
  deploy: (worker: string, files: AppFiles) => Promise<string>
  /** Succeeds if the Worker is already gone. */
  remove: (worker: string) => Promise<void>
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.map': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.pdf': 'application/pdf',
}

export function cloudflarePublisher({ accountId, token, api = 'https://api.cloudflare.com/client/v4' }: { accountId: string; token: string; api?: string }): Publisher {
  const base = `${api}/accounts/${accountId}/workers`

  async function send<T>(method: string, path: string, body?: object | FormData, bearer = token): Promise<T> {
    const form = body instanceof FormData
    const response = await fetch(base + path, {
      method,
      signal: AbortSignal.timeout(60_000),
      headers: { Authorization: `Bearer ${bearer}`, ...(body && !form && { 'Content-Type': 'application/json' }) },
      body: form ? body : body && JSON.stringify(body),
    })
    const answer = await response.json().catch(() => null)
    if (!response.ok || answer?.success === false) {
      // Not named `status`: the API would send that to the browser as its own answer.
      throw Object.assign(new Error(`Cloudflare ${method} ${path}: ${response.status} ${JSON.stringify(answer?.errors ?? '')}`), { httpStatus: response.status, codes: (answer?.errors ?? []).map((error: { code?: number }) => error.code) })
    }
    return answer?.result
  }

  return {
    async deploy(worker, files) {
      const manifest: Record<string, { hash: string; size: number }> = {}
      const byHash = new Map<string, { path: string; bytes: Uint8Array }>()
      for (const [path, bytes] of files) {
        // The file type is stored with the hash, so equal contents with different endings need different hashes.
        const hash = createHash('sha256').update(extname(path)).update(bytes).digest('hex').slice(0, 32)
        manifest[`/${path}`] = { hash, size: bytes.length }
        byHash.set(hash, { path, bytes })
      }
      const session = await send<{ jwt: string; buckets?: string[][] }>('POST', `/scripts/${worker}/assets-upload-session`, { manifest })
      let done = session.jwt // already the completion token when Cloudflare has every file
      for (const bucket of session.buckets ?? []) {
        const form = new FormData()
        for (const hash of bucket) {
          const { path, bytes } = byHash.get(hash)!
          form.append(hash, new File([Buffer.from(bytes).toString('base64')], hash, { type: TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream' }), hash)
        }
        const uploaded = await send<{ jwt?: string } | null>('POST', '/assets/upload?base64=true', form, session.jwt)
        if (uploaded?.jwt) done = uploaded.jwt // only the last upload returns one
      }
      const form = new FormData()
      const metadata = { compatibility_date: '2026-12-01', assets: { jwt: done, config: { not_found_handling: 'single-page-application' } } }
      form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }))
      await send('PUT', `/scripts/${worker}`, form)
      await send('POST', `/scripts/${worker}/subdomain`, { enabled: true, previews_enabled: false })
      const { subdomain } = await send<{ subdomain: string }>('GET', '/subdomain')
      return `https://${worker}.${subdomain}.workers.dev`
    },
    async remove(worker) {
      await send('DELETE', `/scripts/${worker}?force=true`).catch((error) => {
        // 7003 is also a 404, but means that the account ID is wrong, so the app may still be online.
        if (error.httpStatus !== 404 || error.codes.includes(7003)) throw error
      })
    },
  }
}

// Names that would clash with Slug's own Workers, or make a fake page look official.
const RESERVED = /^(api|app|web|www|admin|keepalive|slug|status|help|support|mail|security)$|login|signin|sign-in|password|verify|wallet|bank|paypal|google|microsoft|apple|amazon|facebook|instagram|netflix|cloudflare|supabase/

export type NameProblem = 'name_invalid' | 'name_reserved'
/** Turns what the user typed into a Worker name, or says what is wrong with it. */
export function workerName(input: unknown): { worker: string } | { error: NameProblem } {
  const name = typeof input === 'string' ? input.trim().toLowerCase() : ''
  if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(name) || name.includes('--')) return { error: 'name_invalid' }
  if (RESERVED.test(name)) return { error: 'name_reserved' }
  return { worker: `slug-${name}` }
}
