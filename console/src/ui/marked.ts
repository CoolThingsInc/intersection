import { useEffect, useRef, useState } from 'react'

// Props for a searched list, so that Enter takes its first line. The list loses its mark by itself when results come later
// than the letters. Whoever goes through it with the arrows or the pointer keeps their line until the next letter.
export function useMarked(search: string) {
  const root = useRef<HTMLDivElement>(null), chosen = useRef<string>(undefined), [value, onValueChange] = useState('')
  const choose = () => { chosen.current = search }
  useEffect(() => {
    if (chosen.current === search && root.current?.querySelector('[cmdk-item][data-selected=true]')) return
    onValueChange(root.current?.querySelector('[cmdk-item]:not([aria-disabled=true])')?.getAttribute('data-value') ?? '')
  })
  return { ref: root, value, onValueChange, onPointerMove: choose, onKeyDown: (e: { key: string }) => { if (/^(Arrow(Up|Down)|Home|End)$/.test(e.key)) choose() } }
}
