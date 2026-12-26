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

/**
 * Finds "@plugin" and "@config", also with comments inside, because Tailwind drops those before it reads the name.
 * Looks up where each comment ends in advance, so the time taken grows only with the length of the text.
 */
function loadsCode(content: string): boolean {
  const text = content.toLowerCase()
  const end = text.length
  const closes = new Uint32Array(end + 3).fill(end) // from here, where the next "*/" ends
  const skip = new Uint32Array(end + 1).fill(end) // from here, where the text goes on after any comments
  for (let i = end - 1; i >= 0; i--) {
    closes[i] = text[i] === '*' && text[i + 1] === '/' ? i + 2 : closes[i + 1]!
    skip[i] = text[i] === '/' && text[i + 1] === '*' ? skip[closes[i + 2]!]! : i
  }
  const names = (at: number, name: string) => {
    for (const letter of name) {
      at = skip[at]!
      if (text[at++] !== letter) return false
    }
    return !/\w/.test(text[at] ?? '')
  }
  for (let at = text.indexOf('@'); at !== -1; at = text.indexOf('@', at + 1)) if (names(at + 1, 'plugin') || names(at + 1, 'config')) return true
  return false
}

/**
 * Tailwind's @plugin and @config load JavaScript while building, which would get around the allow-list.
 * Every file is checked, because CSS can @import a file with any ending, such as "./a.ts".
 */
export function checkContent(path: string, content: string) {
  // Vite decodes some parts of an HTML file and builds them as CSS, such as style attributes and <style> in an SVG.
  if (loadsCode(content) || (/\.html?$/i.test(path) && loadsCode(decodeHtml(content)))) {
    throw new ToolError('@plugin and @config are not allowed. Use @theme and plain CSS instead.')
  }
}

/** Decodes every character that a directive or a comment can be made of. The rest doesn't matter here. */
const decodeHtml = (html: string) =>
  html.replace(/&(?:#x([\da-f]+)|#(\d+)|(commat|sol|ast|midast));?/gi, (whole, hex, decimal, name) => {
    if (name) return { commat: '@', sol: '/' }[name.toLowerCase() as string] ?? '*'
    const code = hex ? parseInt(hex, 16) : Number(decimal)
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole
  })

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
