import { Command as Menu } from 'cmdk'
import { Check, ChevronsUpDown, Plus } from 'lucide-react'
import { useDeferredValue, useState, type ReactNode } from 'react'
import { useGet } from '@/api/client'
import type { Named, Page } from '@/api/types'
import { searcher, sought } from '@/lib/catalog'
import { useMarked } from './marked'
import { Popover, PopoverContent, PopoverTrigger } from './kit/popover'

export type Choice = Named & { about?: string; mark?: ReactNode }
// `shown` turns one item into a choice, `all` the whole list at once.
export type Source = { path: (search: string) => string; title?: string; shown?: (item: Named) => Choice | undefined; all?: (items: Named[]) => Choice[] }
// Picks one of many: the list is searched by the gateway, so it may be thousands long.
// `none` can be chosen, `ask` only stands on the button. `several`: one after the other, so the list stands there by itself and lies over nothing.
export function Pick({ label, value, none, ask = 'Choose', several, from, make, choose }: {
  label: string; value?: string; none?: string; ask?: string; several?: boolean; make?: { text: (typed: string) => string; run: (typed: string) => void }
  from: Source[]; choose: (choice?: Choice, source?: number) => void
}) {
  const [open, setOpen] = useState(false)
  if (several) return <div className="pick-list here"><List {...{ label, from, make, choose, several, ask }} /></div>
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild><button type="button" className="input pick" aria-label={`${label}: ${value ?? none ?? ask}`}><span data-none={!value && !none || undefined}>{value ?? none ?? ask}</span><ChevronsUpDown aria-hidden /></button></PopoverTrigger>
    <PopoverContent align="start" className="pick-list" collisionPadding={12}><List {...{ label, value, none, from, make }} choose={(c, i) => { setOpen(false); choose(c, i) }} make={make && { ...make, run: typed => { setOpen(false); make.run(typed) } }} /></PopoverContent>
  </Popover>
}
function List({ label, value, none, from, make, choose, several, ask = 'Search' }: Parameters<typeof Pick>[0]) {
  const [text, setText] = useState('')
  const search = useDeferredValue(text.trim())
  // One hook for each source: their number never changes while the list is open.
  const found = from.map(s => useGet<Page<Named> | Named[]>(s.path(search), { keep: true }))
  const fits = searcher(search)
  const lists = found.map(({ data }, i): Choice[] => {
    const shown = (items: Named[]) => { const { shown, all } = from[i]; return all ? all(items) : shown ? items.map(shown).filter(c => !!c) : items }
    return Array.isArray(data) ? shown(data).filter(c => fits({ words: sought(c.name) })).slice(0, 50) : shown(data?.items ?? [])
  })
  return <Menu {...useMarked(search)} shouldFilter={false} loop label={label}>
    <Menu.Input autoFocus={!several} aria-label={several ? label : undefined} value={text} onValueChange={setText} placeholder={ask} />
    <Menu.List>
      {found.every(f => f.data) && <Menu.Empty>Nothing found.</Menu.Empty>}
      {none && !search && <Menu.Item value="none" onSelect={() => choose()}>{none}{!value && <Check className="ml-auto" />}</Menu.Item>}
      {lists.map((list, i) => !!list.length && <Menu.Group key={i} heading={from[i].title}>{list.map(c => <Menu.Item key={c.id} value={`${i} ${c.id}`} onSelect={() => { setText(''); choose(c, i) }}>{c.mark}<span className="grow truncate">{c.name}</span>{c.about && <small>{c.about}</small>}{c.name === value && <Check />}</Menu.Item>)}</Menu.Group>)}
      {make && !!search && !lists.flat().some(c => c.name.toLowerCase() === search.toLowerCase()) && <Menu.Item value="make" onSelect={() => make.run(text.trim())}><Plus />{make.text(text.trim())}</Menu.Item>}
    </Menu.List>
  </Menu>
}
// Keys and projects are for those who are here. What was used is looked up for everybody.
export const fromPeople = { path: (search: string) => `people?active=true&limit=20&search=${encodeURIComponent(search)}`, title: 'People' }
export const fromEverybody = { path: (search: string) => `people?limit=20&search=${encodeURIComponent(search)}`, shown: (p: Named) => ({ ...p, about: 'active' in p && !p.active ? 'Suspended' : undefined }) }
export const fromProjects = { path: (search: string) => `projects?limit=20&search=${encodeURIComponent(search)}`, title: 'Projects' }
export const fromKeys = { path: (search: string) => `keys?limit=20&search=${encodeURIComponent(search)}` }
