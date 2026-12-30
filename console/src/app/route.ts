import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react'

function subscribe(notify: () => void) {
  window.addEventListener('hashchange', notify)
  return () => window.removeEventListener('hashchange', notify)
}
export const pages = ['overview', 'requests', 'usage', 'keys', 'projects', 'people', 'providers', 'settings', 'me', 'connect', 'setup', 'sign-in', 'join', 'login'] as const
export type PageName = typeof pages[number]
// `request`: one request is open in a window over the page. On its own page it is a part of the path, as in every error text.
export type Route = { page: PageName; rest: string[]; query: Record<string, string>; request?: string }
// Clients glue a comma or a bracket to a link they print.
const shape = /^([\w/%.:@~*-]*?)[,.;:)\]>]*(?:\?([^\s<>"]*?)[,;)\]>]*)?$/
const days = /^\d{4}-\d\d-\d\d$/
export function readRoute(hash: string): Route {
  const [, path = '', search] = hash.replace(/^#/, '').match(shape) ?? []
  const [page, ...rest] = path.split('/').map(part => { try { return decodeURIComponent(part) } catch { return part } })
  const { request, ...query } = Object.fromEntries([...new URLSearchParams(search)].filter(([name, value]) => value && (name !== 'day' || days.test(value) && Date.parse(value))))
  const found = pages.find(p => p === page) ?? 'overview', parts = rest.filter(Boolean)
  return { page: found, rest: parts, query, request: found === 'requests' ? parts[0] : request }
}
export function useRoute(): Route {
  return readRoute(useSyncExternalStore(subscribe, () => location.hash))
}
// A page begins at its top. Back and forward keep the place, which the browser remembers.
export function useTop({ page, rest }: Route) {
  // A request opens beside its list, which stays where it is.
  const place = page === 'requests' ? page : [page, ...rest].join('/'), was = useRef(place), back = useRef(false)
  useEffect(() => {
    const watch = (e: NavigateEvent) => { back.current = e.navigationType === 'traverse' }
    window.navigation?.addEventListener('navigate', watch)
    return () => window.navigation?.removeEventListener('navigate', watch)
  }, [])
  useLayoutEffect(() => {
    if (was.current !== place && !back.current) scrollTo(0, 0)
    was.current = place
  }, [place])
}
export function to(path: string, query: Record<string, string | undefined> = {}) {
  const text = new URLSearchParams(Object.entries(query).filter((e): e is [string, string] => !!e[1])).toString()
  return `#${path}${text && `?${text}`}`
}
// The address of the same page with this request open over it, or with none.
function under(hash: string, request?: string) {
  const { page, rest, query: { reason: _, ...query } } = readRoute(hash)
  return page === 'requests' ? to(request ? `requests/${encodeURIComponent(request)}` : page, query) : to([page, ...rest.map(encodeURIComponent)].join('/'), { ...query, request })
}
export const over = (request: string) => under(location.hash, request)
// Closing is a step back where the page was open before, so that Back does not open the window again.
export function closeRequest() {
  const { navigation } = window, here = navigation?.currentEntry, before = here && navigation.entries()[here.index - 1]?.url
  const hash = before ? new URL(before).hash : undefined, page = under(location.hash)
  if (hash !== undefined && !readRoute(hash).request && under(hash) === page) history.back()
  else location.replace(page)
}
