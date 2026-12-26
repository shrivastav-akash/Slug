// Path rules shared by every workspace. This is a security boundary: the model is untrusted.
import { posix } from 'node:path'

/** An error whose message is safe and useful to show to the model. */
export class ToolError extends Error {}

const SKIPPED = new Set(['node_modules', 'dist', '.git'])

/** Returns a clean relative path, or throws. Symlinks are checked separately by each workspace. */
export function cleanPath(path: string): string {
  if (typeof path !== 'string' || !path.trim() || path.includes('\0')) throw new ToolError('A file path is required.')
  if (path.startsWith('/') || path.includes('\\') || /^[a-z]:/i.test(path)) {
    throw new ToolError(`"${path}" must be a relative path inside the project, such as src/App.tsx.`)
  }
  const clean = posix.normalize(path)
  if (clean === '..' || clean.startsWith('../')) throw new ToolError(`"${path}" is outside the project.`)
  if (clean.split('/').some((part) => SKIPPED.has(part) || part.startsWith('.env'))) {
    throw new ToolError(`"${path}" is not a project file.`)
  }
  return clean
}

/** Config files run as code during a build, so writing is limited to an allow-list. */
export function writablePath(path: string): string {
  const clean = cleanPath(path)
  if (clean !== 'index.html' && !/^(src|public)\/[^/]/.test(clean)) {
    throw new ToolError(`"${path}" can't be changed. You can write in src/ and public/, and index.html.`)
  }
  if (clean.endsWith('/')) throw new ToolError(`"${path}" is a folder.`)
  return clean
}

// Tailwind drops comments before it reads a directive's name, so "@plug/**/in" works too. Each comment
// must end at its first "*/": a looser pattern would take forever on a long run of comments.
const COMMENTS = String.raw`(?:/\*(?:[^*]|\*(?!/))*\*/)*`
const LOADS_CODE = new RegExp(`@${COMMENTS}(?:${['plugin', 'config'].map((name) => [...name].join(COMMENTS)).join('|')})\\b`, 'i')

/**
 * Tailwind's @plugin and @config load JavaScript while building, which would get around the allow-list.
 * Every file is checked, because CSS can @import a file with any ending, such as "./a.ts".
 */
export function checkContent(content: string) {
  if (LOADS_CODE.test(content)) {
    throw new ToolError('@plugin and @config are not allowed. Use @theme and plain CSS instead.')
  }
}

export function checkPackages(names: string[]): string[] {
  if (!Array.isArray(names) || names.length === 0 || names.length > 10) {
    throw new ToolError('Give between 1 and 10 package names.')
  }
  for (const name of names) {
    if (typeof name !== 'string' || name.length > 214 || !/^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/.test(name)) {
      throw new ToolError(`"${name}" is not a plain npm package name. Versions, URLs, paths and flags are not allowed.`)
    }
  }
  return names
}
