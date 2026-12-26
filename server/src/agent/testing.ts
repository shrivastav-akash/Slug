// Test helpers: a scripted model and an in-memory project, so tests use no quota.
import { ToolError } from './paths.ts'
import type { Conversation } from './conversation.ts'
import type { Model, Reply, ReplyRequest, Step } from './model.ts'
import type { Workspace } from './workspace.ts'

let ids = 0
export const call = (name: string, args: Record<string, unknown> = {}): Step => ({ type: 'function_call', id: `call-${++ids}`, name, arguments: args })
export const say = (text: string): Step => ({ type: 'model_output', content: [{ type: 'text', text }] })
export const reply = (...steps: Step[]): Reply => ({ steps, cutOff: false, usage: { input: 10, cached: 0, thought: 0, output: 5 }, context: 15 })

/** Plays the script in order. A function entry can inspect the request or throw. */
export function fakeModel(script: (Reply | ((request: ReplyRequest) => Reply | Promise<Reply>))[]) {
  const requests: Step[][] = []
  const model: Model = {
    name: 'fake',
    async reply(request) {
      requests.push([...request.steps])
      const next = script[requests.length - 1] ?? script.at(-1)
      if (!next) throw new Error('empty script')
      return typeof next === 'function' ? next(request) : structuredClone(next)
    },
  }
  return { model, requests }
}

export function memoryConversation(steps: Step[] = []): Conversation & { steps: Step[] } {
  return { steps, load: async () => [...steps], append: async (added) => void steps.push(...added), restart: async (added) => void steps.splice(0, steps.length, ...added) }
}

export function memoryWorkspace(files: Record<string, string> = {}): Workspace & { files: Record<string, string> } {
  return {
    files,
    list: async () => Object.keys(files).sort(),
    async read(path) {
      if (files[path] === undefined) throw new ToolError(`"${path}" doesn't exist.`)
      return files[path]
    },
    write: async (path, content) => void (files[path] = content),
    remove: async (path) => void delete files[path],
    async rename(from, to) {
      files[to] = files[from] ?? ''
      delete files[from]
    },
    addPackages: async (names) => `Added ${names.join(', ')}.`,
    errors: async () => '',
  }
}
