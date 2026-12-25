// The stored conversation. Append-only: Gemini needs its earlier steps back exactly as it sent them.
import { appendFile, readFile } from 'node:fs/promises'
import type { FunctionCall, Step } from './model.ts'
import { toolResult } from './tools.ts'

export type Conversation = {
  load: () => Promise<Step[]>
  append: (steps: Step[]) => Promise<void>
  /** Makes these steps the start of what load() returns from now on. Older steps are kept, but not sent again. */
  restart: (steps: Step[]) => Promise<void>
}

/** One JSON line per append. A line cut short by a crash is ignored, as if it was never written. */
export function fileConversation(path: string): Conversation {
  return {
    async load() {
      const content = await readFile(path, 'utf8').catch((error) => {
        if (error.code === 'ENOENT') return ''
        throw error
      })
      const steps: Step[] = []
      for (const line of content.split('\n').filter(Boolean)) {
        try {
          const entry = JSON.parse(line) as Step[] | { restart: Step[] }
          if ('restart' in entry) steps.splice(0, steps.length, ...entry.restart)
          else steps.push(...entry)
        } catch {
          continue
        }
      }
      return steps
    },
    // The leading newline separates this entry from a line that a crash cut short.
    append: (steps) => appendFile(path, `\n${JSON.stringify(steps)}\n`),
    restart: (steps) => appendFile(path, `\n${JSON.stringify({ restart: steps })}\n`),
  }
}

/** If Slug stopped while tools were running, their requests have no answers and Gemini rejects the history. */
export function unansweredCalls(steps: Step[]): Step[] {
  const answered = new Set(steps.filter((step) => step.type === 'function_result').map((step) => step.call_id))
  return steps
    .filter((step): step is FunctionCall => step.type === 'function_call' && !answered.has(step.id))
    .map((call) => toolResult(call, 'Slug was interrupted, so this may not have finished. Check before relying on it.', true))
}
