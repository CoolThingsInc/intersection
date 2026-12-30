import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { call, isSilent, query, useGet } from './client'
import type { Page, RequestDetail, RequestRow } from './types'

// New rows go on top of what was read before, so older pages stay where they are.
export function joined(before: Page<RequestRow> | undefined, fresh: Page<RequestRow>): Page<RequestRow> {
  const oldest = fresh.items.at(-1)
  const known = before?.items.findIndex(r => r.id === oldest?.id) ?? -1
  return known < 0 ? fresh : { items: [...fresh.items, ...before!.items.slice(known + 1)], next: before!.next }
}
export type Filter = Record<string, string>
const page = (filter: Filter, signal?: AbortSignal, cursor?: string) => call<Page<RequestRow>>('GET', `requests${query({ ...filter, cursor })}`, undefined, signal)
export const useRequests = (filter: Filter, enabled = true) => useQuery<Page<RequestRow>>({
  // In any order but by time the gateway looks at every request, and little changes there.
  queryKey: ['requests', 'list', filter], enabled, refetchInterval: q => isSilent(q.state.error) || filter.status === 'running' ? 5000 : filter.sort ? 30_000 : 10_000,
  queryFn: async ({ signal, client, queryKey }) => joined(filter.status === 'running' ? undefined : client.getQueryData<Page<RequestRow>>(queryKey), await page(filter, signal)),
})
export async function readOlder(cache: QueryClient, filter: Filter, cursor: string) {
  const older = await page(filter, undefined, cursor)
  cache.setQueryData<Page<RequestRow>>(['requests', 'list', filter], now => now && now.next === cursor ? { items: [...now.items, ...older.items], next: older.next } : now)
}
export function useRequest(id?: string) {
  const cache = useQueryClient()
  const details = useGet<RequestDetail>(!!id && `requests/${encodeURIComponent(id)}`, { every: 5000, key: ['requests', 'one', id] })
  // The list already knows the main thing while the rest is on its way.
  const row = details.data ?? cache.getQueriesData<Page<RequestRow>>({ queryKey: ['requests', 'list'] }).flatMap(([, p]) => p?.items ?? []).find(r => r.id === id)
  return { ...details, row }
}
