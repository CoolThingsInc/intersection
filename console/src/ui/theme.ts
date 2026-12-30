import { useState } from 'react'

export const themes = { system: 'As the system', light: 'Light', dark: 'Dark' } as const
export type Theme = keyof typeof themes
export function useTheme() {
  const [theme, show] = useState<Theme>(() => document.documentElement.dataset.theme as Theme | undefined ?? 'system')
  return [theme, (next: Theme) => {
    show(next)
    if (next === 'system') delete document.documentElement.dataset.theme
    else document.documentElement.dataset.theme = next
    // The documentation reads the same choice.
    try { if (next === 'system') localStorage.removeItem('ix-theme'); else localStorage.setItem('ix-theme', next) } catch {}
  }] as const
}
