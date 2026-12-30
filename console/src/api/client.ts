import { QueryClient, useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'
import type { Access, Page, Session, State } from './types'

export class Failure extends Error { constructor(message: string, readonly status: number, readonly code: string) { super(message) } }
export const isSilent = (e: unknown) => e instanceof Failure && !e.status
// Whether the gateway answered last time. One line above the page says it, not every block on it.
let silent = false
const watching = new Set<() => void>()
function heard(answers: boolean) {
  if (silent !== answers) return
  silent = !answers
  watching.forEach(tell => tell())
  if (answers) void cache.invalidateQueries()
}
export const useSilent = () => useSyncExternalStore(tell => { watching.add(tell); return () => { watching.delete(tell) } }, () => silent)

export const cache = new QueryClient({ defaultOptions: { queries: { staleTime: 5000, retry: false, refetchInterval: q => isSilent(q.state.error) && 5000 } } })
async function ask(method: string, path: string, body?: unknown, signal?: AbortSignal, accept?: string) {
  const response = await fetch(`/api/${path}`, { method, signal, headers: { ...method !== 'GET' && { 'content-type': 'application/json' }, ...accept && { accept } }, body: body === undefined ? undefined : JSON.stringify(body) }).catch(e => { if (signal?.aborted) throw e })
  // A proxy in front of a dead gateway answers with a page of its own.
  if (!response || response.status >= 500 && !response.headers.get('content-type')?.includes('json')) { heard(false); throw new Failure('The gateway does not answer.', 0, 'silent') }
  heard(true)
  if (response.ok) return response
  const { error } = await response.json().catch(() => ({})) as { error?: { code: string; message: string } }
  if (response.status === 401 && path !== 'session') void cache.invalidateQueries({ queryKey: ['session'] })
  throw new Failure(error?.message ?? `The gateway answered ${response.status}.`, response.status, error?.code ?? '')
}
export async function call<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await ask(method, path, body, signal)
  return (response.status === 204 ? undefined : await response.json()) as T
}
export const readText = async (path: string, { signal, table }: { signal?: AbortSignal; table?: boolean } = {}) => (await ask('GET', path, undefined, signal, table ? 'text/csv' : undefined)).text()
// What the gateway tells a program that has this key. Also for a key that no line connects.
export const useSelf = (secret?: string) => useQuery<Access>({ queryKey: ['self', secret], enabled: !!secret, queryFn: async ({ signal }) => {
  const response = await fetch('/connect/self', { signal, headers: { authorization: `Bearer ${secret}` } })
  if (!response.ok) throw new Failure('', response.status, '')
  return await response.json() as Access
} })
// Empty values stay out of the address.
export function query(values: Record<string, string | number | undefined>) {
  const text = new URLSearchParams(Object.entries(values).flatMap(([k, v]) => v === undefined || v === '' ? [] : [[k, String(v)]])).toString()
  return text && `?${text}`
}
export const useGet = <T>(path: string | false, options: { every?: number | false; key?: QueryKey; keep?: boolean } = {}) => useQuery<T>({
  queryKey: options.key ?? (path || 'none').split(/[/?]/), enabled: path !== false, refetchInterval: q => isSilent(q.state.error) ? 5000 : options.every ?? false,
  placeholderData: options.keep ? old => old : undefined, queryFn: ({ signal }) => call<T>('GET', path as string, undefined, signal),
})
// A list read page by page. `keep` holds the old rows while the next search is on its way.
export function usePages<T>(path: string, filter: Record<string, string | undefined>, every: number | false = false) {
  const pages = useInfiniteQuery<Page<T>, Error, { pages: Page<T>[] }, readonly unknown[], string>({
    queryKey: [path, 'pages', filter], initialPageParam: '', refetchInterval: q => isSilent(q.state.error) ? 5000 : every, placeholderData: old => old,
    queryFn: ({ pageParam, signal }) => call<Page<T>>('GET', path + query({ ...filter, cursor: pageParam }), undefined, signal), getNextPageParam: last => last.next ?? undefined,
  })
  return { ...pages, items: pages.data?.pages.flatMap(p => p.items), total: pages.data?.pages[0].total, sections: pages.data?.pages[0].sections }
}
export const useSession = () => useGet<Session>('session')
export const useGateway = () => useGet<State>('state', { every: 30_000 })

export type Send = { method: 'POST' | 'PATCH' | 'PUT' | 'DELETE'; path: string; body?: unknown }
// After any change every list on screen is read again: a limit or a switch shows in several of them.
export function useSend<T = unknown>() {
  const client = useQueryClient()
  return useMutation<T, Error, Send>({
    mutationFn: ({ method, path, body }) => call<T>(method, path, body ?? (method === 'DELETE' ? undefined : {})),
    onSuccess: () => client.invalidateQueries({ predicate: q => q.queryKey[0] !== 'session' && q.queryKey[0] !== 'text' }),
  })
}
