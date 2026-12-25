// What the agent can do. Every argument comes from the model, so everything is checked here.
import type { FunctionCall, FunctionResult, Tool } from './model.ts'
import { checkContent, checkPackages, cleanPath, ToolError, writablePath } from './paths.ts'
import type { Workspace } from './workspace.ts'

const MAX_RESULT = 30_000
const text = { type: 'string' } as const
const tool = (name: string, description: string, properties: Record<string, object>, required = Object.keys(properties)): Tool => ({
  type: 'function',
  name,
  description,
  parameters: { type: 'object', properties, required },
})

export const tools: Tool[] = [
  tool('list_files', 'List every file in the project.', {}),
  tool('read_file', 'Read one file.', { path: text }),
  tool('search_files', 'Find lines containing some text, ignoring case, across all files.', { query: text }),
  tool('write_files', 'Create files, or replace their whole content. Send related files together in one call.', {
    files: { type: 'array', items: { type: 'object', properties: { path: text, content: text }, required: ['path', 'content'] } },
  }),
  tool(
    'edit_file',
    'Replace one piece of text in a file. old_text must match the file exactly and appear exactly once, so include enough surrounding lines.',
    { path: text, old_text: text, new_text: text },
  ),
  tool('delete_file', 'Delete one file.', { path: text }),
  tool('rename_file', 'Move or rename one file. Imports are not updated for you.', { from: text, to: text }),
  tool('add_packages', 'Install npm packages. Give plain names only, such as "date-fns".', {
    names: { type: 'array', items: text },
  }),
  tool('get_errors', 'Check the project and return type errors and other known problems.', {}),
]

const clip = (value: string) =>
  value.length <= MAX_RESULT ? value : `${value.slice(0, MAX_RESULT)}\n[Cut: ${value.length - MAX_RESULT} more characters]`

function str(args: Record<string, unknown>, name: string): string {
  const value = args[name]
  if (typeof value !== 'string') throw new ToolError(`"${name}" must be text.`)
  return value
}

/** Finds the part of a file most like the text the model tried to match, so it can correct itself. */
export function closest(content: string, wanted: string): string {
  const words = (value: string) => new Set(value.toLowerCase().match(/\w+/g) ?? [])
  const target = words(wanted)
  const lines = content.split('\n')
  const size = Math.min(wanted.split('\n').length, 40)
  let best = { score: 0, start: 0 }
  for (let start = 0; start <= Math.max(0, lines.length - size); start++) {
    const candidate = words(lines.slice(start, start + size).join('\n'))
    const shared = [...target].filter((word) => candidate.has(word)).length
    const score = shared / (target.size + candidate.size - shared || 1)
    if (score > best.score) best = { score, start }
  }
  return best.score > 0.2 ? lines.slice(best.start, best.start + size).join('\n') : ''
}

async function edit(workspace: Workspace, path: string, oldText: string, newText: string) {
  if (!oldText) throw new ToolError('old_text is empty. Use write_files to create a file.')
  const content = await workspace.read(path)
  const matches = content.split(oldText).length - 1
  if (matches > 1) throw new ToolError(`old_text appears ${matches} times in ${path}. Include more surrounding lines so it matches once.`)
  if (matches === 0) {
    const near = closest(content, oldText)
    throw new ToolError(`old_text was not found in ${path}. ${near ? `The closest text is:\n${near}` : 'Read the file first.'}`)
  }
  // A replacer function, because "$&" and similar in new_text are special in a plain string.
  const updated = content.replace(oldText, () => newText)
  checkContent(path, updated)
  await workspace.write(path, updated)
  return `Edited ${path}.`
}

async function execute(name: string, args: Record<string, unknown>, workspace: Workspace, signal: AbortSignal): Promise<string> {
  switch (name) {
    case 'list_files':
      return (await workspace.list()).join('\n')
    case 'read_file':
      return (await workspace.read(cleanPath(str(args, 'path')))) || '(empty file)'
    case 'search_files': {
      const query = str(args, 'query').toLowerCase()
      if (!query) throw new ToolError('"query" is empty.')
      const files = (await workspace.list()).filter((path) => path !== 'package-lock.json')
      const found: string[] = []
      for (const path of files) {
        const lines = (await workspace.read(path)).split('\n')
        lines.forEach((line, i) => line.toLowerCase().includes(query) && found.push(`${path}:${i + 1}: ${line.trim().slice(0, 200)}`))
      }
      return found.join('\n') || 'No matches.'
    }
    case 'write_files': {
      if (!Array.isArray(args.files) || args.files.length === 0) throw new ToolError('"files" must be a list of files.')
      // Everything is checked before anything is written, so a refusal never leaves half a change.
      const files = args.files.map((file) => {
        const path = writablePath(str(file ?? {}, 'path'))
        const content = str(file, 'content')
        checkContent(path, content)
        return { path, content }
      })
      for (const { path, content } of files) await workspace.write(path, content)
      return `Wrote ${files.map(({ path }) => path).join(', ')}.`
    }
    case 'edit_file':
      return edit(workspace, writablePath(str(args, 'path')), str(args, 'old_text'), str(args, 'new_text'))
    case 'delete_file': {
      const path = writablePath(str(args, 'path'))
      await workspace.remove(path)
      return `Deleted ${path}.`
    }
    case 'rename_file': {
      const [from, to] = [writablePath(str(args, 'from')), writablePath(str(args, 'to'))]
      // Checked again under the new name: text that is harmless in a .ts file may not be in a .css file.
      checkContent(to, await workspace.read(from))
      await workspace.rename(from, to)
      return `Renamed ${from} to ${to}.`
    }
    case 'add_packages':
      return workspace.addPackages(checkPackages(args.names as string[]), signal)
    case 'get_errors':
      return (await workspace.errors(signal)) || 'No errors.'
    default:
      throw new ToolError(`There is no tool called "${name}".`)
  }
}

/** Postgres can't store NUL or half an emoji in JSON, and clipping can cut an emoji in two. */
export const storable = (value: string) => value.toWellFormed().replaceAll('\0', '')

export function toolResult(call: Pick<FunctionCall, 'id' | 'name'>, value: string, isError = false): FunctionResult {
  return { type: 'function_result', call_id: call.id, name: call.name, is_error: isError, result: [{ type: 'text', text: storable(clip(value)) }] }
}

/** Always returns a result. Problems the model can fix come back as error results, not exceptions. */
export async function runTool(call: FunctionCall, workspace: Workspace, signal: AbortSignal): Promise<FunctionResult> {
  try {
    return toolResult(call, await execute(call.name, call.arguments ?? {}, workspace, signal))
  } catch (error) {
    if (error instanceof ToolError) return toolResult(call, error.message, true)
    if (signal.aborted) return toolResult(call, 'Stopped before this finished.', true)
    throw error
  }
}
