import { type FormEvent, type KeyboardEvent, useId, useState } from 'react'
import { Button } from './ui'

const MAX = 8_000

/** The message box. Enter sends, Shift+Enter adds a line. */
export function Composer({ label, placeholder, button, disabled, rows = 3, onSend }: { label: string; placeholder: string; button: string; disabled?: boolean; rows?: number; onSend: (text: string) => Promise<void> }) {
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const id = useId()
  const tooLong = text.length > MAX
  const blocked = disabled || sending || tooLong || !text.trim()

  async function submit(event?: FormEvent) {
    event?.preventDefault()
    if (blocked) return
    setSending(true)
    try {
      await onSend(text.trim())
      setText('') // kept if sending fails, so nothing has to be typed again
    } catch {
      // The page shows the reason.
    } finally {
      setSending(false)
    }
  }
  function keys(event: KeyboardEvent) {
    // isComposing: Enter is also how some keyboards confirm a character.
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void submit()
    }
  }
  return (
    <form onSubmit={submit} className="border border-ink bg-proof focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink">
      <label htmlFor={id} className="sr-only">{label}</label>
      <textarea id={id} rows={rows} value={text} onChange={(event) => setText(event.target.value)} onKeyDown={keys} placeholder={placeholder} aria-invalid={tooLong} className="block max-h-72 w-full resize-none field-sizing-content px-3 pt-3 pb-1 outline-none placeholder:text-lead" />
      <div className="flex items-center justify-between gap-3 p-2">
        <span className={`text-sm ${tooLong ? 'text-correction' : 'text-lead'}`}>
          {tooLong ? `${(text.length - MAX).toLocaleString()} characters too long` : 'Shift + Enter for a new line'}
        </span>
        <Button type="submit" look="solid" disabled={blocked}>{sending ? 'Sending' : button}</Button>
      </div>
    </form>
  )
}

export const FreeTierNotice = () => (
  <p className="text-sm text-lead">
    Slug uses Google's free Gemini tier. Google may use what you type to improve its products, so don't enter private information.
  </p>
)
