// Builds the E2B template from template/. Run it again whenever that folder changes:
//   node --env-file=../.env src/build-template.ts
import { fileURLToPath } from 'node:url'
import { Template, waitForPort } from 'e2b'
import { APP, LOG, TEMPLATE } from './sandbox.ts'

const template = Template({
  fileContextPath: fileURLToPath(new URL('../../template/', import.meta.url)),
  fileIgnorePatterns: ['node_modules', 'dist'],
})
  .fromNodeImage('24-slim')
  .aptInstall(['iproute2', 'curl', 'procps'])
  .setWorkdir(APP)
  .copy(['package.json', 'package-lock.json'], `${APP}/`)
  .runCmd('npm ci --ignore-scripts --no-audit --no-fund')
  .copy(['index.html', 'vite.config.ts', 'tsconfig.json', 'tsconfig.app.json', 'tsconfig.node.json', '.gitignore'], `${APP}/`)
  .copy('src', `${APP}/src`)
  // Vite is already running when a sandbox starts. The loop brings it back if it crashes (F14).
  .setStartCmd(`cd ${APP} && while true; do npx --no-install vite >> ${LOG} 2>&1; echo '[slug] preview server stopped, restarting' >> ${LOG}; sleep 1; done`, waitForPort(5173))

const info = await Template.build(template, TEMPLATE, {
  cpuCount: 2,
  memoryMB: 2048,
  onBuildLogs: (entry) => console.log(entry.toString()),
})
console.log(`Built ${info.name} (${info.templateId})`)
