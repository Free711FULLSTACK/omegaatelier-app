import { useEffect, useLayoutEffect, useRef } from 'react'

// The static renderer has no layout or previous selection.
const useBrowserLayout = typeof document === 'undefined' ? useEffect : useLayoutEffect

/**
 * Move the selection background between two siblings, even in a wrapping
 * grid. The new control owns the highlight. Its label, hit target and focus
 * ring never move. Read layout only on a selection change, never on a frame.
 */
export function useSelectionMotion<T extends HTMLElement>(value: string | boolean) {
  const group = useRef<T>(null)
  const previous = useRef<HTMLElement | null>(null)
  useBrowserLayout(() => {
    const from = previous.current
    const to = group.current?.querySelector<HTMLElement>(
      ':scope > :is([aria-current="page"],[aria-pressed="true"])',
    ) ?? null
    previous.current = to
    if (!from || !to || from === to || !from.isConnected ||
        matchMedia('(prefers-reduced-motion: reduce)').matches ||
        !from.offsetWidth || !to.offsetWidth || from.offsetParent !== to.offsetParent) return

    const x = from.offsetLeft - to.offsetLeft
    const y = from.offsetTop - to.offsetTop
    const w = from.offsetWidth / to.offsetWidth
    const h = from.offsetHeight / to.offsetHeight
    to.style.setProperty('--selection-origin', `translate(${x}px,${y}px) scale(${w},${h})`)
    to.dataset.gliding = ''
    return () => {
      delete to.dataset.gliding
      to.style.removeProperty('--selection-origin')
    }
  }, [value])
  return group
}
