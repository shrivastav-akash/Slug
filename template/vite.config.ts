import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The agent can't write this file: it runs as code during a build.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The preview is served through E2B's public address, which Vite would otherwise reject.
  server: { host: '0.0.0.0', port: 5173, strictPort: true, allowedHosts: ['.e2b.app'] },
})
