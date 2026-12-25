import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// Tells the Slug page about errors in the preview, so they can be repaired.
// `apply: 'serve'` keeps this out of published apps.
const reporter: Plugin = {
  name: 'slug-error-reporter',
  apply: 'serve',
  transformIndexHtml: () => [
    {
      tag: 'script',
      injectTo: 'head-prepend',
      children: `(() => {
        let sent = 0
        const send = (error) => { if (parent !== window && sent++ < 20) parent.postMessage({ type: 'slug-preview-error', message: String(error).slice(0, 1000) }, '*') }
        addEventListener('error', (event) => send(event.error?.stack || event.message))
        addEventListener('unhandledrejection', (event) => send(event.reason?.stack || event.reason))
      })()`,
    },
  ],
}

// The agent can't write this file: it runs as code during a build.
export default defineConfig({
  plugins: [react(), tailwindcss(), reporter],
  // The preview is served through E2B's public address, which Vite would otherwise reject.
  server: { host: '0.0.0.0', port: 5173, strictPort: true, allowedHosts: ['.e2b.app'] },
})
