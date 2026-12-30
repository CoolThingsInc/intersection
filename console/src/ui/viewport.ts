import { useSyncExternalStore } from 'react'

export function viewport(query: string) {
  const media = matchMedia(query)
  function listen(change: () => void) {
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }
  return function useMatch() {
    return useSyncExternalStore(listen, () => media.matches)
  }
}
export const useCompact = viewport('(width < 44rem)')
