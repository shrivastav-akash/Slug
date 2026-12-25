// Creates a local project from the starter app. Used by the terminal command and the test prompts.
import { existsSync } from 'node:fs'
import { cp } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { run } from './agent/workspace.ts'

const template = fileURLToPath(new URL('../../template/', import.meta.url))

export async function ensureProject(folder: string) {
  if (existsSync(`${folder}/package.json`)) return
  await cp(template, folder, { recursive: true, filter: (path) => !/\/(node_modules|dist)(\/|$)/.test(path.slice(template.length - 1)) })
  const { code, output } = await run(folder, 'npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline'])
  if (code !== 0) throw new Error(`Could not install the starter app:\n${output}`)
}

/** Builds without running the app. Returns an empty string when it works. */
export async function buildErrors(folder: string): Promise<string> {
  const { code, output } = await run(folder, 'npm', ['run', 'build'])
  return code === 0 ? '' : output
}
