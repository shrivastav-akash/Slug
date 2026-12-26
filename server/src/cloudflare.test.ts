// Checks the upload steps against a stand-in that follows Cloudflare's documented API.
// The real API hasn't been tried yet, because the token in .env can't edit Workers.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { cloudflarePublisher } from './cloudflare.ts'

test('uploads every file with its type, then makes it live as a single-page app', async () => {
  const seen: { method: string; url: string; auth: string; body: Buffer }[] = []
  let hashes: string[] = []
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk)
    const body = Buffer.concat(chunks)
    seen.push({ method: req.method!, url: req.url!, auth: req.headers.authorization!, body })
    const send = (status: number, result: unknown, success = true, errors: object[] = []) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ success, result, errors }))
    if (req.url!.endsWith('/assets-upload-session')) {
      hashes = Object.values(JSON.parse(body.toString()).manifest as Record<string, { hash: string }>).map(({ hash }) => hash)
      return send(200, { jwt: 'session', buckets: [hashes.slice(0, 2), hashes.slice(2)] })
    }
    if (req.url!.includes('/assets/upload')) return seen.filter((r) => r.url.includes('/assets/upload')).length === 2 ? send(201, { jwt: 'complete' }) : send(202, null)
    if (req.url!.endsWith('/workers/subdomain')) return send(200, { subdomain: 'me' })
    if (req.url!.includes('unrouted')) return send(404, null, false, [{ code: 7003, message: 'Could not route' }])
    if (req.method === 'DELETE') return send(req.url!.includes('gone') ? 404 : 403, null, false)
    send(200, {})
  }).listen(0)
  await once(server, 'listening')
  try {
    const publisher = cloudflarePublisher({ accountId: 'acc', token: 'tok', api: `http://127.0.0.1:${(server.address() as AddressInfo).port}` })
    const same = new TextEncoder().encode('same')
    const url = await publisher.deploy('slug-x', new Map([['index.html', new TextEncoder().encode('<p>hi')], ['assets/a.js', same], ['assets/a.css', same]]))
    assert.equal(url, 'https://slug-x.me.workers.dev')
    assert.equal(new Set(hashes).size, 3) // equal contents, different types
    assert.deepEqual(seen.map((r) => `${r.method} ${r.url} ${r.auth}`), [
      'POST /accounts/acc/workers/scripts/slug-x/assets-upload-session Bearer tok',
      'POST /accounts/acc/workers/assets/upload?base64=true Bearer session',
      'POST /accounts/acc/workers/assets/upload?base64=true Bearer session',
      'PUT /accounts/acc/workers/scripts/slug-x Bearer tok',
      'POST /accounts/acc/workers/scripts/slug-x/subdomain Bearer tok',
      'GET /accounts/acc/workers/subdomain Bearer tok',
    ])
    const uploads = seen[1]!.body.toString() + seen[2]!.body.toString()
    for (const part of ['text/html', 'text/javascript', 'text/css', Buffer.from('<p>hi').toString('base64')]) assert.ok(uploads.includes(part), part)
    assert.match(seen[3]!.body.toString(), /"jwt":"complete","config":\{"not_found_handling":"single-page-application"\}/)
    await publisher.remove('gone') // already deleted is fine
    await assert.rejects(publisher.remove('forbidden'), /403/)
    await assert.rejects(publisher.remove('unrouted'), /7003/) // a wrong account ID, so the app may still be online
  } finally {
    server.close()
  }
})
