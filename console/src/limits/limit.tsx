import { Boxes, CalendarRange, Plus, Users, X } from 'lucide-react'
import { useState } from 'react'
import { useGet, useSend } from '@/api/client'
import type { Holder, Limit, LimitInput, Model, Named, Role, Unit } from '@/api/types'
import { useControl } from '@/app/control'
import { until } from '@/lib/time'
import { ceiling, count, each, isWhole, limitFrom, limitOut, limitText, listed, money, percent, periods, quantity, scale, toneOf, typed, units, type Field } from '@/lib/words'
import { Button, IconButton, Input, Loading, Meter, Notice, Switch } from '@/ui'
import { Logo } from '@/ui/logo'
import { ActionItems, Menu } from '@/ui/menu'
import { Ask, Modal } from '@/ui/modal'
import { Pick } from '@/ui/pick'

export type Holding = Holder & { name: string }
export const pathOf = ({ kind, id }: Holder) => `${{ key: 'keys', person: 'people', project: 'projects' }[kind]}/${id}`
export function LimitText({ limit, whose, more = 0 }: { limit?: Limit; whose?: string; more?: number }) {
  if (!limit) return <span className="text-muted">No limit</span>
  const tone = toneOf(limit)
  return <span className="limit"><span data-tone={tone}>{percent(limit)}% of {limitText(limit)}</span><Meter share={percent(limit) / 100} tone={tone} />{(whose || more > 0) && <small>{[whose && `${whose}’s`, more > 0 && `and ${more} more`].filter(Boolean).join(', ')}</small>}</span>
}
// The name of the row a limit stands in, and what is special about it.
export function LimitLabel({ limits }: { limits: Limit[] }) {
  const { zone } = useControl()
  const raised = limits.find(l => l.raised_to), note = raised ? `${limits.length > 1 ? limitText(raised) : 'Raised'} until ${until(raised.resets_at, zone)}` : limits.some(l => l.from_settings) && 'As for every member'
  return <span className="two grow"><strong>{limits.length > 1 ? 'Limits' : 'Limit'}</strong>{note && <small>{note}</small>}</span>
}
export const LimitTexts = ({ limits }: { limits: Limit[] }) => limits.length > 1 ? <ul className="grid gap-3" aria-label="Limits">{limits.map(l => <li key={`${l.unit} ${l.period} ${l.only} ${l.each}`}><LimitText limit={l} /></li>)}</ul> : <LimitText limit={limits[0]} />
// The value is the control: it opens the limit it shows.
// `more`: how many others there are beside the nearest one.
export function LimitCell({ of, limit, whose, own, more = 0 }: { of: Holding; limit?: Limit; whose?: string; own?: boolean; more?: number }) {
  const { may, ask } = useControl()
  const text = <LimitText limit={limit} whose={whose} more={more} />, change = own || may('manage_all')
  if (change && !limit) return <button className="link" onClick={e => { e.stopPropagation(); ask({ kind: 'limit', of }) }}>Set limit</button>
  return change ? <button className="limit-cell" onClick={e => { e.stopPropagation(); ask({ kind: 'limit', of }) }}>{text}</button> : text
}
export const fieldOf = (unit: Unit, limit?: LimitInput): Field => ({ text: limit ? typed(ceiling(limit) / scale[unit]) : '', period: limit?.period ?? { nusd: 'month' as const, tokens: 'hour' as const, requests: 'minute' as const }[unit] })
// `bare`: what it is about stands above it already. `fixed`: the period follows another limit.
export function LimitField({ unit, label, field, change, used, none = 'No limit', bare, fixed }: { unit: Unit; label: string; field: Field; change: (next: Field) => void; used?: string; none?: string; bare?: boolean; fixed?: boolean }) {
  return <div className="limit-field"><label className="field">{bare ? <span className="sr-only">{label}</span> : label}<span className="input">{unit === 'nusd' && '$'}<Input inputMode="decimal" autoComplete="off" placeholder={none} value={field.text} onFocus={e => e.target.select()} onChange={e => change({ ...field, text: e.target.value })} /></span></label>
    {periods[unit].length > 1 && !fixed ? <select aria-label={`${label}, period`} value={field.period} onChange={e => change({ ...field, period: e.target.value as Field['period'] })}>{periods[unit].map(p => <option key={p} value={p}>{each[p]}</option>)}</select>
      : <span className="flex h-(--control) items-center">{each[fixed ? field.period : periods[unit][0]]}</span>}
    {used && <small>{used}</small>}
  </div>
}
// Only a person has a role, and only a project members: `null` is everybody.
type Held = { limits: Limit[]; role?: Role; members?: Named[] | null }
export function LimitDialog({ of, close }: { of: Holding; close: () => void }) {
  const { data, error, isFetching } = useGet<Held>(pathOf(of))
  // The form starts from what is there when it opens, not from what a list knew. A later refresh must not move the ground.
  const [fresh, start] = useState(false)
  if (data && !isFetching && !fresh) start(true)
  return data && fresh ? <Form of={of} held={data} close={close} /> : <Modal title={`Limit of ${of.name}`} close={close}>{error ? <Notice error={error} /> : <Loading rows={2} />}</Modal>
}
// The three that stand there always have no `more`.
type Row = { id: number; unit: Unit; field: Field; was?: Limit; more?: 'period' | 'models' | 'person'; only?: string }
const names = { nusd: 'Money', tokens: 'Tokens', requests: 'Requests' }
// Whoever holds a limit for each person, everybody has the same part of what the project has.
const isEqual = (r: Row) => r.more === 'person' && !r.field.text.trim()
function Form({ of, held: { limits, role, members }, close }: { of: Holding; held: Held; close: () => void }) {
  const { zone, say } = useControl()
  const send = useSend<Held>()
  const [rows, setRows] = useState(() => {
    const first = units.map(unit => limits.find(l => l.unit === unit && isWhole(l)))
    return [...units.map((unit, id): Row => ({ id, unit, was: first[id], field: fieldOf(unit, first[id]?.from_settings && !first[id].raised_to ? undefined : first[id]) })),
      ...limits.filter(l => !first.includes(l)).map((was, i): Row => ({ id: i + units.length, unit: was.unit, was, more: was.only ? 'models' : was.each ? 'person' : 'period', only: was.only ?? undefined, field: was.each === 'equal' ? { text: '', period: was.period } : fieldOf(was.unit, was) }))]
  })
  const [once, setOnce] = useState(limits.some(l => l.raised_to))
  const change = (id: number, next: Partial<Row>) => setRows(rows.map(r => r.id === id ? { ...r, ...next } : r))
  const whole = rows[0], people = members?.length ?? 0, base = limitFrom('nusd', whole.field)
  const nextOf = (r: Row): LimitInput | null | undefined => {
    if (isEqual(r)) return people && base ? { unit: 'nusd', amount: 0, period: base.period, raised_to: null, each: 'equal' } : undefined
    const next = limitFrom(r.unit, r.field)
    if (!r.more || !next) return r.more ? undefined : next
    return r.more === 'models' ? r.only ? { ...next, only: r.only } : undefined : r.more === 'person' ? { ...next, each: 'amount' } : next
  }
  const all = rows.map(r => ({ ...r, next: nextOf(r) }))
  // A minute is over before anybody could make use of more in it.
  const same = all.filter(r => r.was && r.was.period !== 'minute' && r.next && r.next.period === r.was.period && r.next.each !== 'equal' && r.was.each !== 'equal' && (r.next.only ?? null) === (r.was.only ?? null)) as (Row & { was: Limit; next: LimitInput })[]
  const raised = same.filter(r => r.next.amount > r.was.amount)
  const out = all.flatMap(r => limitOut(r.more && !same.some(s => s.id === r.id) ? undefined : r.was, r.next ?? null, once) ?? [])
  const saved = whole.was
  // Without a limit of their own members have the one from the settings, if there is one.
  const none = saved?.from_settings ? `${typed(saved.amount / scale.nusd)}, as for every member` : saved && (role === 'member' || role === 'viewer') ? 'As for every member' : undefined
  const reached = same.find(r => !r.next.each && r.next.amount <= r.was.used && r.next.amount !== ceiling(r.was))
  const usedText = (was?: Limit) => was && `${was.unit === 'nusd' ? money(was.used, true) : count(was.used)} used${was.each ? ' by whoever used most' : ''}`
  const add = (more: NonNullable<Row['more']>) => {
    const taken = rows.filter(r => r.unit === 'nusd' && (!r.more || r.more === 'period')).map(r => r.field.period)
    setRows([...rows, { id: Math.max(...rows.map(r => r.id)) + 1, unit: 'nusd', more, field: { text: '', period: more === 'period' ? (['day', 'week', 'month', 'hour'] as const).find(p => !taken.includes(p)) ?? 'day' : whole.field.period } }])
  }
  return <Ask title={`Limit of ${of.name}`} button="Save" ready={all.every(r => r.next !== undefined)} busy={send.isPending} error={send.error} close={close}
    submit={() => send.mutate({ method: 'PATCH', path: pathOf(of), body: { limits: out } }, { onSuccess: ({ limits: now }) => { close(); say({ text: now.length ? `${of.name} may use ${listed.format(now.map(limitText))}${once && raised.length ? ` until ${until(raised[0].was.resets_at, zone)}` : ''}` : `${of.name} has no limit` }) } })}>
    {rows.map(r => r.more ? <Extra key={r.id} of={r} change={next => change(r.id, next)} remove={() => setRows(rows.filter(x => x !== r))} used={usedText(r.was)}
        part={r.more === 'person' && people ? base ? `Equal part, ${money(Math.floor(base.amount / people), true)}` : 'Equal part' : undefined} needs={isEqual(r) && !!people && !base} period={isEqual(r) && base ? base.period : undefined} />
      : <LimitField key={r.id} unit={r.unit} label={names[r.unit]} field={r.field} change={field => change(r.id, { field })} used={usedText(r.was)} none={r.unit === 'nusd' ? none : undefined} />)}
    <Menu align="start" trigger={<Button type="button" variant="ghost" className="justify-self-start"><Plus />Add a limit</Button>} content={kit => <ActionItems kit={kit} actions={[{ label: 'On some models', icon: Boxes, run: () => add('models') },
      of.kind === 'project' && !rows.some(r => r.more === 'person') && { label: 'For each person', icon: Users, run: () => add('person') }, { label: 'For another period', icon: CalendarRange, run: () => add('period') }]} />} />
    {!!raised.length && <label className="choice">Only until {until(raised[0].was.resets_at, zone)}<Switch checked={once} onCheckedChange={setOnce} /></label>}
    {reached && <p className="text-warning">{reached.was.unit === 'nusd' ? money(reached.was.used, true) : quantity('tokens', reached.was.used)} is already used. New requests{reached.only && ' to these models'} will be refused until {until(reached.was.resets_at, zone)}.</p>}
  </Ask>
}
type ExtraProps = { of: Row; change: (next: Partial<Row>) => void; remove: () => void; used?: string; part?: string; needs: boolean; period?: LimitInput['period'] }
function Extra({ of: { unit, field, more, only }, change, remove, used, part, needs, period }: ExtraProps) {
  const label = more === 'models' ? 'Money on some models' : more === 'person' ? 'Money for each person' : names[unit]
  return <div className="limit-extra">
    <div className="flex items-center gap-2">{more === 'models' ? <Pick label="Models" ask="Choose models" value={only} from={[models]} choose={c => c && change({ only: c.id })} make={{ text: typed => `Every model like ${typed}`, run: typed => change({ only: typed }) }} />
      : <strong className="grow text-label font-medium">{more === 'person' ? 'For each person' : names[unit]}</strong>}<IconButton label="Remove this limit" onClick={remove}><X /></IconButton></div>
    <LimitField unit={unit} label={label} bare field={period ? { ...field, period } : field} change={next => change({ field: next })} used={needs ? 'Set the money limit first' : used} none={part ?? 'Amount'} fixed={!!period} />
  </div>
}
// Whole providers first, then every model once, wherever it is.
const models = { path: () => 'models', all: (list: Named[]) => { const known = list as Model[]; return [...[...new Set(known.map(m => m.provider))].map(id => ({ id: `${id}/*`, name: `${id}/*`, about: 'All its models', mark: <Logo of={id} /> })), ...[...new Set(known.map(m => m.base))].map(name => ({ id: name, name }))] } }
