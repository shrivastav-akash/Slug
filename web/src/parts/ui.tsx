import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { linkTo } from '../lib/router'

const looks = {
  solid: 'bg-ink text-proof hover:bg-lead',
  line: 'border border-ink bg-proof hover:bg-layout',
  quiet: 'hover:bg-layout',
  danger: 'bg-correction text-proof hover:bg-ink',
}
export const buttonLook = (look: keyof typeof looks = 'line') =>
  `inline-flex min-h-9 items-center justify-center gap-2 rounded-type px-3 font-semibold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45 ${looks[look]}`

export function Button({ look = 'line', className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { look?: keyof typeof looks }) {
  return <button type="button" className={`${buttonLook(look)} ${className}`} {...rest} />
}

/** The name, set as a cast line of type. */
export const Wordmark = ({ to = '/' }: { to?: string }) => (
  <a {...linkTo(to)} className="wide inline-block rounded-type bg-ink px-2 pb-px text-lg leading-7 font-extrabold text-proof" aria-label="Slug home">
    Slug
  </a>
)

export const Problem = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="border-l-4 border-correction bg-proof px-3 py-2 text-correction">
    {children}
  </p>
)

/** Bold, code and bullet lists: the only formatting the model's short messages use. Never renders HTML. */
export function Prose({ text }: { text: string }) {
  const inline = (line: string) =>
    line.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((part, i) =>
      part.startsWith('**') && part.length > 4 ? <strong key={i}>{part.slice(2, -2)}</strong> : part.startsWith('`') && part.length > 2 ? <code key={i} className="font-mono text-[0.9em]">{part.slice(1, -1)}</code> : part,
    )
  return (
    <div className="space-y-2 break-words">
      {text.trim().split(/\n{2,}/).map((block, i) => {
        const lines = block.split('\n')
        const isItem = (line: string) => /^\s*[-*] /.test(line)
        return (
          <div key={i}>
            {lines.map((line, j) => (isItem(line) ? <p key={j} className="pl-4 -indent-3">– {inline(line.replace(/^\s*[-*] /, ''))}</p> : <p key={j}>{inline(line.replace(/^#+ /, ''))}</p>))}
          </div>
        )
      })}
    </div>
  )
}
