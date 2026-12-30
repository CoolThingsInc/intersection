import { ChevronDown, CircleDollarSign, Languages, LifeBuoy, RotateCcw } from 'lucide-react'
import { Fragment, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { useGet, useSend } from '@/api/client'
import type { Alias, Model, Prices, Provider } from '@/api/types'
import { useControl } from '@/app/control'
import { to } from '@/app/route'
import { gather, isFree, narrowed, otherwise, type Family, type Pair } from '@/lib/catalog'
import { dayName } from '@/lib/time'
import { count, duration, listed, plural, quantity } from '@/lib/words'
import { Button, CopyButton, Empty, Loaded, SearchField } from '@/ui'
import { Hint } from '@/ui/hint'
import { Logo } from '@/ui/logo'
import { ActionItems, More } from '@/ui/menu'
import { useCompact } from '@/ui/viewport'
import { speaking } from './format'

const month = 30 * 86_400_000
const about = (m: Model) => m.price_from === 'same_as' ? `as ${m.same_as}` : m.price_from === 'own' ? 'price set here' : m.price_from === 'answer' && !isFree(m) ? 'price named in every answer' : undefined
const dollars = (n: number | null | undefined) => n === null || n === undefined ? '' : quantity('nusd', n)
// Quiet: the gateway goes on with the prices it has, and nobody has to do anything.
function PriceNote() {
  const { may } = useControl()
  const { data: p } = useGet<Prices>(may('see_all') && 'prices')
  return <div className="price-note"><p>Dollars for a million tokens{p && Date.now() - Date.parse(p.at) > month && `, prices from ${dayName(p.at)}`}</p>
    {!!p?.held.length && <details><summary>{plural(p.held.length, 'new price')} looked wrong, so the old {p.held.length === 1 ? 'one stays' : 'ones stay'}</summary><ul>{p.held.map(h => <li key={h}>{h}</li>)}</ul></details>}</div>
}
export type Shown = Record<string, Pick<Provider, 'name' | 'kind' | 'billing'>>
export function Marks({ of, names }: { of: Pair[]; names: Shown }) {
  const ids = [...new Set(of.map(p => p.provider))], seen = ids.length > 5 ? ids.slice(0, 4) : ids
  const all = listed.format(ids.map(id => names[id]?.name ?? id))
  return <Hint label={all}><span className="marks" role="img" aria-label={all}>{seen.map(id => <Logo key={id} of={id} kind={names[id]?.kind} />)}{ids.length > seen.length && <small>+{ids.length - seen.length}</small>}</span></Hint>
}
const step = 60
export function Models({ provider, free }: { provider?: string; free?: boolean }) {
  const compact = useCompact()
  const { may } = useControl()
  const models = useGet<Model[]>('models'), { data: providers } = useGet<Provider[]>(may('see_all') && 'providers')
  const [text, setText] = useState(''), [opened, open] = useState<string[]>([])
  const search = useDeferredValue(text)
  const names: Shown = useMemo(() => Object.fromEntries(providers?.map(p => [p.id, p]) ?? []), [providers])
  const families = useMemo(() => gather(models.data ?? [], providers), [models.data, providers])
  const found = useMemo(() => narrowed(families, { text: search, provider, free }), [families, search, provider, free])
  // Room for the largest number, so that nothing moves while one types.
  const whole = useMemo(() => narrowed(families, { text: '' }), [families])
  const number = (n: number, most: number) => <small style={{ minWidth: `${count(most).length}ch` }}>{count(n)}</small>
  const go = (next: { provider?: string; free?: boolean }) => location.replace(to('providers/models', { provider: next.provider, free: next.free ? '1' : undefined }))
  const having = useMemo(() => { const ids = new Set(models.data?.map(m => m.provider)); return [...providers?.map(p => p.id).filter(id => ids.delete(id)) ?? [], ...ids] }, [models.data, providers])
  const strip = useRef<HTMLDivElement>(null), ready = !!having.length && (!!providers || !may('see_all'))
  // On a phone the chosen one may stand outside the screen.
  useEffect(() => strip.current?.querySelector('[data-chosen]')?.scrollIntoView({ block: 'nearest', inline: 'center' }), [provider, ready])
  const toggle = (base: string) => open(list => list.includes(base) ? list.filter(b => b !== base) : [...list, base])
  const query = `${search} ${provider} ${free}`
  return <Loaded of={models} rows={8}>{all => !all.length ? <Empty>Models appear here with the first provider.</Empty> : <>
    <div className="bar"><SearchField label="Model, maker or provider" value={text} onChange={setText} /></div>
    <div ref={strip} className="toggles scope" role="group" aria-label="Show">
      <button aria-pressed={!provider} onClick={() => go({ free })}>All{number(found.all, whole.all)}</button>
      {families.some(f => f.pairs.some(p => p.free)) && <button aria-pressed={!!free} data-none={!found.free || undefined} onClick={() => go({ provider, free: !free })}>Free{number(found.free, whole.free)}</button>}
      {having.length > 1 && having.map(id => <button key={id} aria-pressed={id === provider} data-chosen={id === provider || undefined} data-none={!found.counts.get(id) || undefined} onClick={() => go({ provider: id === provider ? undefined : id, free })}><Logo of={id} kind={names[id]?.kind} />{names[id]?.name ?? id}{number(found.counts.get(id) ?? 0, whole.counts.get(id)!)}</button>)}
    </div>
    {!found.rows.length ? <Empty action={<Button variant="ghost" onClick={() => { setText(''); go({}) }}>Clear filters</Button>}>No matching models.</Empty> :
      <><PriceNote /><Rows key={query} {...{ rows: found.rows, families, names, compact, opened, toggle }} /></>}
    <span className="sr-only" role="status">{search && `${count(found.rows.length)} found`}</span></>}</Loaded>
}

// `families`: all of them, also what the filters hide.
type ListProps = { rows: Family[]; families: Family[]; names: Shown; compact: boolean; opened: string[]; toggle: (base: string) => void }
// Thousands fit, a screenful is drawn, and the next ones come before one gets to them.
function Rows({ rows, families, names, compact, opened, toggle }: ListProps) {
  const [drawn, draw] = useState(step), end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const watch = new IntersectionObserver(([e]) => { if (e.isIntersecting) draw(n => n + step) }, { rootMargin: '1200px' })
    watch.observe(end.current!)
    return () => watch.disconnect()
  }, [drawn])
  const { may, ask, say } = useControl()
  const send = useSend(), change = may('manage_providers')
  // An alias with the name of a model says who answers when that model cannot.
  const { data: aliases } = useGet<Alias[]>('aliases'), reserves = new Map(aliases?.map(a => [a.name, a]))
  const then = (base: string) => { const all = reserves.get(base)?.targets; return !!all && all.length > 1 && <small className="wrap">{all.map(t => `${t.provider}/${t.model}`).join(', then ')}</small> }
  const none = (p: Pair) => p.price_from === 'free' ? <span className="text-muted">Free</span> : change ? <button className="link text-warning" onClick={e => { e.stopPropagation(); ask({ kind: 'price', model: p.id }) }}>Set a price</button> : <span className="text-warning">No price</span>
  // Whoever costs nothing, or is paid by the month, is never followed by somebody who sends a bill, unless a person says so.
  const paid = (p: Pair) => !p.free && names[p.provider]?.billing === 'billed'
  const equals = (p: Pair) => [p, ...families.find(f => f.base === p.base)!.pairs.filter(o => o !== p && (paid(p) || !paid(o)))]
  const actions = (p: Pair) => <More label={`Actions for ${p.id}`} content={kit => <ActionItems kit={kit} actions={[{ label: 'Set a price', icon: CircleDollarSign, run: () => ask({ kind: 'price', model: p.id }) }, { label: reserves.has(p.base) ? 'Change the reserve' : 'Add a reserve', icon: LifeBuoy, run: () => ask({ kind: 'alias', of: reserves.get(p.base), first: reserves.has(p.base) ? undefined : equals(p) }) }, p.formats.length > 1 && { label: 'Change format', icon: Languages, run: () => ask({ kind: 'format', of: p }) },
    (p.price_from === 'own' || p.price_from === 'same_as') && { label: 'Back to the price list', icon: RotateCcw, run: () => send.mutate({ method: 'DELETE', path: `prices/${p.id.split('/').map(encodeURIComponent).join('/')}` }, { onError: e => say({ text: e.message, failed: true }) }) }]} />} />
  // One price for the model only where everybody charges the same.
  const alike = (f: Family) => f.pairs.every(p => p.free === f.pairs[0].free && p.price?.input_nusd === f.pairs[0].price?.input_nusd && p.price?.output_nusd === f.pairs[0].price?.output_nusd), depends = 'Depends on the provider'
  const cost = (p: Pair) => p.price && !p.free ? otherwise(p) ?? `${dollars(p.price.input_nusd)} in, ${dollars(p.price.output_nusd)} out` : p.free ? 'Free' : <span className="text-warning">No price</span>
  const speed = (p: Pair) => p.first_token_ms !== null && duration(p.first_token_ms)
  const cells = (p: Pair) => otherwise(p) ? <td colSpan={3}>{otherwise(p)}</td> : p.price && !p.free ? <><td>{dollars(p.price.input_nusd)}</td><td>{dollars(p.price.output_nusd)}</td><td>{dollars(p.price.cache_read_nusd)}</td></> : <td colSpan={3}>{p.free ? <span className="text-muted">Free</span> : none(p)}</td>
  const list = rows.slice(0, drawn)
  return <>{compact ? <ul className="rows list models-list">{list.map(f => { const on = opened.includes(f.base); return <Fragment key={f.base}>
      <li><button className="cover two grow text-left" aria-expanded={on} onClick={() => toggle(f.base)}><strong>{f.base}</strong><small>{alike(f) ? cost(f.pairs[0]) : depends}</small>{then(f.base)}</button><Marks of={f.pairs} names={names} /><ChevronDown className="unfold" data-on={on || undefined} aria-hidden /></li>
      {on && f.pairs.map(p => <li key={p.id} className="part"><span className="two grow"><span>{names[p.provider]?.name ?? p.provider}</span><small className="wrap">{p.id}</small><small className="wrap">{cost(p)}{speed(p) && ` · first token ${speed(p)}`}</small><small className="wrap">{Object.values(speaking(p)).join('. ')}</small></span><CopyButton value={p.id} label="Copy the name" />{change && actions(p)}</li>)}</Fragment> })}</ul> :
    <div className="table-scroll"><table className="data-table models-table" aria-label="Models"><thead><tr>{['Model', 'Providers', 'Input', 'Output', 'From cache', 'First token'].map(h => <th key={h} scope="col">{h}</th>)}<th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
      <tbody>{list.map(f => { const on = opened.includes(f.base), [first] = f.pairs; return <Fragment key={f.base}>
        <tr onClick={() => toggle(f.base)}><th scope="row"><span className="named"><button className="family" aria-expanded={on}><ChevronDown aria-hidden /><span className="two"><span>{f.base}</span>{then(f.base)}</span></button><CopyButton value={f.base} label="Copy the name" /></span></th>
          <td><Marks of={f.pairs} names={names} /></td>{alike(f) ? cells(first) : <td colSpan={3} className="text-muted">{depends}</td>}<td>{speed(first)}</td><td /></tr>
        {on && f.pairs.map(p => <tr key={p.id} className="part"><th scope="row"><span className="named"><Logo of={p.provider} kind={names[p.provider]?.kind} /><span className="two"><span>{names[p.provider]?.name ?? p.provider}</span><small>{p.id}</small></span><CopyButton value={p.id} label="Copy the name" /></span></th>
          <td><span className="two"><span>{speaking(p).format}</span>{[speaking(p).why, about(p)].map(text => text && <small className="wrap" key={text}>{text}</small>)}</span></td>{cells(p)}<td>{speed(p)}</td><td>{change && actions(p)}</td></tr>)}</Fragment> })}</tbody></table></div>}
    <div ref={end} hidden={rows.length <= drawn} /></>
}
