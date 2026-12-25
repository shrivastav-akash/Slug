import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  envDir: '..', // one .env for the whole repository; only names starting with VITE_ reach the browser
  server: { port: 5173, strictPort: true }, // the API accepts this origin only
})
