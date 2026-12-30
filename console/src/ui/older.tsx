import { LoaderCircle } from 'lucide-react'
import { count } from '@/lib/words'
import { Button } from './kit/button'

type Pages = { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown }
export function Older({ pages, shown, total, label = 'Show more' }: { pages: Pages; shown: number; total?: number; label?: string }) {
  if (!pages.hasNextPage) return null
  return <div className="older">{total !== undefined && <small>{count(shown)} of {count(total)}</small>}<Button variant="outline" disabled={pages.isFetchingNextPage} onClick={() => void pages.fetchNextPage()}>{pages.isFetchingNextPage && <LoaderCircle className="animate-spin" />}{label}</Button></div>
}
