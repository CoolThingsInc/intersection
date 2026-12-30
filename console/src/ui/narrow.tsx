import { ArrowDown, ArrowUp, SlidersHorizontal, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useGet } from '@/api/client'
import type { Named, Section } from '@/api/types'
import { Button } from './kit/button'
import { Popover, PopoverContent, PopoverTrigger } from './kit/popover'

// What a list is narrowed to, with a way back. `path`: where its name stands when only the ID is known.
export function Chip({ name, path, clear }: { name: string; path?: string | false; clear: () => void }) {
  const { data } = useGet<Named>(path || false), text = data?.name ?? name
  return <button className="chip" aria-label={`Clear filter: ${text}`} onClick={clear}>{text}<X aria-hidden /></button>
}
export function FilterButton({ label, on, children }: { label: string; on: boolean; children: ReactNode }) {
  return <Popover><PopoverTrigger asChild><Button variant="outline" data-on={on || undefined}><SlidersHorizontal />Filter</Button></PopoverTrigger>
    <PopoverContent align="start" className="filter" aria-label={label} collisionPadding={12}>{children}</PopoverContent></Popover>
}
export function Choose({ label, options, value = '', choose }: { label: string; options: Record<string, string>; value?: string; choose: (next?: string) => void }) {
  return <label className="field">{label}<select value={value in options ? value : ''} onChange={e => choose(e.target.value || undefined)}>{Object.entries(options).map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select></label>
}

// How somebody likes to see a list. It is theirs, so it stays in the browser and in no address that they send to others.
type View = { sort?: string; group?: string }
export function useView(list: string) {
  const [view, setView] = useState<View>(() => { try { return JSON.parse(localStorage.getItem(`ix-${list}`) ?? '{}') as View } catch { return {} } })
  return [view, (next: View) => { const all = { ...view, ...next }; setView(all); try { localStorage.setItem(`ix-${list}`, JSON.stringify(all)) } catch {} }] as const
}
// `sort`: what the gateway calls it. `most`: the first press shows the largest, or the latest, on top.
export type Column = { name: string; sort?: string; most?: boolean }
const turned = (sort: string) => sort.startsWith('-') ? sort.slice(1) : `-${sort}`
export function Head({ columns, sort = 'name', change }: { columns: Column[]; sort?: string; change: (sort: string) => void }) {
  const by = sort.replace('-', '')
  return <thead><tr>{columns.map(c => {
    if (!c.sort) return <th key={c.name} scope="col">{c.name || <span className="sr-only">Actions</span>}</th>
    const on = c.sort === by, down = on ? sort.startsWith('-') : !!c.most
    return <th key={c.name} scope="col" aria-sort={on ? down ? 'descending' : 'ascending' : undefined}><button className="sorts" onClick={() => change(on ? turned(sort) : `${c.most ? '-' : ''}${c.sort}`)}>{c.name}{down ? <ArrowDown aria-hidden /> : <ArrowUp aria-hidden />}</button></th>
  })}</tr></thead>
}
// The section that begins with this row. The gateway sends the rows in the order of the sections and says how many each has.
export function sectionAt(sections: Section[] | undefined, row: number) {
  let first = 0
  return sections?.find(s => { const here = first === row && s.rows > 0; first += s.rows; return here })
}
// The same on a phone, where there is no head to press. There the words have to say what stands on top.
const onTop: Record<string, string> = { name: 'By name', owner: 'By owner', spent: 'Most spent this month', limit: 'Closest to the limit', used: 'Used last', keys: 'Most keys', role: 'By role', seen: 'Here last', started: 'Latest', cost: 'Most expensive', duration: 'Longest', last: 'Latest', requests: 'Most requests', failed: 'Most failed' }
export const sortsOf = (columns: Column[]) => Object.fromEntries(columns.flatMap(c => c.sort ? [[c.sort === 'name' ? '' : `${c.most ? '-' : ''}${c.sort}`, onTop[c.sort]]] : []))
