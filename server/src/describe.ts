// Turns stored model steps into what the chat shows. The live view uses the same shapes.
import type { FunctionCall, Step } from './agent/model.ts'
import { paths } from './agent/turn.ts'
import type { StoredMessage } from './store.ts'

export type Entry = { type: 'text'; text: string } | { type: 'tool'; name: string; paths: string[] }

const textOf = (step: Extract<Step, { type: 'model_output' | 'user_input' }>) =>
  (step.content ?? []).map((part) => (part.type === 'text' ? part.text : '')).join('')

/** Notes that Slug added for the model are left out: only the first part of a turn's first message is the user's. */
export function describeTurn(messages: StoredMessage[]): { message: string; entries: Entry[] } {
  const steps = messages.filter((message) => !message.starts_context).flatMap((message) => message.content)
  const first = steps.find((step) => step.type === 'user_input')?.content?.[0]
  const entries = steps.flatMap((step): Entry[] => {
    if (step.type === 'model_output') return textOf(step).trim() ? [{ type: 'text', text: textOf(step) }] : []
    if (step.type === 'function_call') return [toolEntry(step)]
    return []
  })
  return { message: first?.type === 'text' ? first.text : '', entries }
}

export const toolEntry = (call: FunctionCall): Entry => ({ type: 'tool', name: call.name, paths: paths(call) })
