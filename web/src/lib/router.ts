// Slug has three pages, so this is all the routing it needs.
import { type MouseEvent, useSyncExternalStore } from 'react'

const listeners = new Set<() => void>()
const changed = () => listeners.forEach((listener) => listener())
window.addEventListener('popstate', changed)

export function go(path: string, replace = false) {
  history[replace ? 'replaceState' : 'pushState'](null, '', path)
  window.scrollTo(0, 0)
  changed()
}

export function usePath(): string {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener) }, () => location.pathname)
}

/** Props for a real link that changes page without a reload, and still opens in a new tab when asked. */
export const linkTo = (path: string) => ({
  href: path,
  onClick(event: MouseEvent) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
    event.preventDefault()
    go(path)
  },
})
