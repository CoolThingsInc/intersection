import { Command as Menu } from 'cmdk'
import { Check, X } from 'lucide-react'
import { useDeferredValue, useMemo, useRef, useState } from 'react'
import { query, useGet } from '@/api/client'
import type { Alias, Model, Provider } from '@/api/types'
import { useControl } from '@/app/control'
import { gather, patternFor, searcher, type Pair } from '@/lib/catalog'
import { modelsText } from '@/lib/access'
import { closes, count, isExcept, listed, matcher, plural } from '@/lib/words'
import { Loading, Switch } from '@/ui'
import { useMarked } from '@/ui/marked'
import { Marks } from './models'

// `Only *:free` or `All except *opus*`, for the row of whatever has such a list.
const short = (names: string[]) => names.length > 3 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : listed.format(names)
export const only = (models: string[] | null) => models && `${isExcept(models) ? '' : 'Only '}${models.length ? modelsText(models, short) : ''}`
const most = 50
// Which models an account of `provider` may use: all, or patterns and names of that provider.
export function Allowed({ value, saved, change, provider }: { value: string[] | null; saved: string[] | null; change: (next: string[] | null) => void; provider: Provider }) {
  return <><label className="choice">All models<Switch checked={!value} onCheckedChange={on => change(on ? null : saved ?? [])} /></label>
    {value && <Patterns value={value} change={change} provider={provider} />}</>
}
type Item = { name: string; pairs: Pair[] }
// A key names models as programs do, on the shared address or in full. An account knows the names of its `provider` and nothing else.
// `open`: only these are offered. `shuts`: the list says what is closed, and an alias cannot be.
export function Patterns({ value, change, provider, open, shuts }: { value: string[]; change: (next: string[]) => void; provider?: Provider; open?: (m: Model) => boolean; shuts?: boolean }) {
  const { may } = useControl()
  const { data: all } = useGet<Model[]>(`models${query({ provider: provider?.id })}`), { data: named } = useGet<Alias[]>(!provider && !shuts && 'aliases'), { data: providers } = useGet<Provider[]>(!provider && may('see_all') && 'providers')
  const models = useMemo(() => open ? all?.filter(open) : all, [all, open]), aliases = useMemo(() => named?.filter(a => !open || !models || a.targets.some(t => models.some(m => m.provider === t.provider && m.name === t.model))), [named, models, open])
  const [text, setText] = useState(''), field = useRef<HTMLInputElement>(null)
  const typed = useDeferredValue(text.trim()), marked = useMarked(typed)
  const names = useMemo(() => Object.fromEntries(providers?.map(p => [p.id, p]) ?? []), [providers])
  const { items, full } = useMemo(() => {
    const families = gather(models ?? [], providers), pairs = families.flatMap(f => f.pairs)
    const each = (name: (p: Pair) => string): Item[] => pairs.map(p => ({ name: name(p), pairs: [p] }))
    return provider ? { items: each(p => p.name).sort((a, b) => a.name.localeCompare(b.name)), full: [] } : { items: families.map(f => ({ name: f.base, pairs: f.pairs })), full: each(p => p.id) }
  }, [models, providers, provider])
  // The part of the list that these patterns let in.
  const under = useMemo(() => (patterns: string[], list = items) => {
    const like = matcher(patterns)
    return list.flatMap(({ name, pairs }) => { const open = pairs.filter(p => like(provider ? p.name : p.id, p.name)); return open.length ? { name, pairs: open } : [] })
  }, [items, provider])
  const fitting = useMemo(() => under(value), [under, value])
  const found = useMemo(() => {
    if (!typed) return
    // `google/*` names a maker. For a key the first part is the provider, so it takes one more star.
    const [head] = typed.toLowerCase().split('/'), maker = !provider && typed.includes('/') && !head.includes('*') && !full.some(i => i.pairs[0].provider.startsWith(head))
    const pattern = patternFor(maker ? `*/${typed.replace(/\s+/g, '*')}${typed.includes('*') ? '' : '*'}` : typed, p => under([p]).length), fits = searcher(typed)
    const list = typed.includes('*') ? under([pattern!.pattern]) : (typed.includes('/') && !provider ? full : items).map(i => ({ i, score: Math.max(...i.pairs.map(fits)) })).filter(x => x.score).sort((a, b) => b.score - a.score).map(x => x.i)
    const start = typed.toLowerCase().replace(/\/\*?$/, '')
    const whole = provider ? [] : [...new Set(full.map(i => i.pairs[0].provider))].map(id => ({ pattern: `${id}/*`, name: names[id]?.name ?? id })).filter(p => `${p.pattern} ${p.name}`.toLowerCase().includes(start))
    return { pattern: whole.some(p => p.pattern === pattern?.pattern) ? undefined : pattern, list, whole, aliases: aliases?.filter(a => a.name.includes(start)) ?? [] }
  }, [typed, under, items, full, provider, names, aliases])
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase(), has = (name: string) => value.some(v => same(v, name))
  function toggle(name: string) {
    change(has(name) ? value.filter(v => !same(v, name)) : [...value, name])
    setText('')
    field.current?.focus()
  }
  const tick = <Check className="text-road" />
  // What a pattern lets in already cannot be taken out one by one.
  const model = (item: Item) => {
    const { name, pairs } = item, on = has(name), covered = !on && under(value, [item])[0]?.pairs.length === pairs.length
    return <Menu.Item key={name} value={name} disabled={covered} onSelect={() => toggle(name)}><span className="grow">{name}</span>{!provider && <Marks of={pairs} names={names} />}{(on || covered) && tick}</Menu.Item>
  }
  const rule = (name: string, says: string, n: number) => <Menu.Item key={name} value={`rule ${name}`} onSelect={() => toggle(name)}><span className="two grow"><strong>{name}</strong><small>{says}: {n ? `${plural(n, 'model')} now and every new one` : 'no model yet'}</small></span>{has(name) && tick}</Menu.Item>
  const rest = (n: number) => n > most && <p>and {count(n - most)} more</p>
  const meant = value.filter(v => aliases?.some(a => same(a.name, v))).length
  const sum = [!!meant && plural(meant, 'alias', 'aliases'), !!fitting.length && plural(fitting.length, 'model')].filter(Boolean).join(' and ')
  if (!models) return <Loading rows={4} />
  return <Menu className="allowed" data-low={!!provider || undefined} shouldFilter={false} {...marked} loop label="Models">
    <div className="input patterns" onClick={() => field.current?.focus()}>
      {value.map(v => <button type="button" key={v} className="chip" aria-label={`Remove ${v}`} onClick={e => { e.stopPropagation(); toggle(v) }}>{closes(v) ? `except ${v.slice(1)}` : v}<X /></button>)}
      <Menu.Input ref={field} autoFocus={!value.length} value={text} onValueChange={setText} aria-label="Model or pattern" placeholder={value.length ? '' : 'sonnet, *:free'} autoCapitalize="off" spellCheck={false}
        onKeyDown={e => { if (e.key === 'Backspace' && !text && value.length) { e.preventDefault(); toggle(value.at(-1)!) } }} /></div>
    <Menu.List>{found ? <>
      {found.aliases.map(a => <Menu.Item key={a.name} value={`alias ${a.name}`} onSelect={() => toggle(a.name)}><span className="two grow"><strong>{a.name}</strong><small>Alias</small></span>{has(a.name) && tick}</Menu.Item>)}
      {found.whole.map(p => rule(p.pattern, `Everything on ${p.name}`, under([p.pattern]).length))}
      {found.pattern && rule(found.pattern.pattern, 'Every name like this', found.pattern.count)}
      {found.list.slice(0, most).map(model)}{rest(found.list.length)}
      {!found.pattern && !found.whole.length && !found.aliases.length && !found.list.length && <p>Nothing found.</p>}</> :
      <>{fitting.slice(0, most).map(({ name, pairs }) => <div key={name} className="fits"><span className="grow">{name}</span>{!provider && <Marks of={pairs} names={names} />}</div>)}{rest(fitting.length)}</>}</Menu.List>
    <p className="allowed-sum" role="status">{!value.length ? 'Type a model, a provider or a part of a name.' : `${sum || 'No model yet'}${sum && (shuts ? ` ${fitting.length === 1 ? 'is' : 'are'} closed now` : ' now')}${value.some(v => v.includes('*')) ? `. New ones that fit are ${shuts ? 'closed too' : 'let in by themselves'}.` : ''}`}</p>
  </Menu>
}
