import { useQueryClient } from '@tanstack/react-query'
import { ChevronDown, CircleAlert, FolderOpen, TriangleAlert, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { query, useGet, useSend } from '@/api/client'
import type { Attention, Limit, Overview as Report, RequestRow, State, Top } from '@/api/types'
import { useControl, type Control } from '@/app/control'
import { over, to } from '@/app/route'
import { LimitText } from '@/limits/limit'
import { ago, axisOf, onDay, startedAt, until } from '@/lib/time'
import { bytes, ceiling, count, duration, fullest, listed, money, orphaned, percent, plural, program, quantity, roundMoney, share, short, spent, unknownCost, isWhole } from '@/lib/words'
import { causeOf, costOf, isList, listName, resultOf } from '@/requests/cause'
import { Button, Empty, IconButton, Loaded, Meter, Segments, Status } from '@/ui'
import { Chart, type Series } from '@/ui/chart'
import { Logo } from '@/ui/logo'
import { useView } from '@/ui/narrow'
import { useNow } from '@/ui/now'
import { useCompact } from '@/ui/viewport'

const periods = { today: 'Today', '7d': '7 days', '30d': '30 days' } as const
type PeriodName = keyof typeof periods
let last: PeriodName = '30d'
export function Overview() {
  const { state, may, ask } = useControl()
  const [period, setPeriod] = useState(last)
  const report = useGet<Report>(`overview${query({ period })}`, { every: 15_000, keep: true })
  const client = useQueryClient()
  // The number in the menu comes less often than this page.
  useEffect(() => { if (report.data && report.data.attention.length !== state.counts.attention) void client.invalidateQueries({ queryKey: ['state'] }) }, [report.data])
  const all = may('see_all')
  const connect = may('manage_own') && <Button variant={all ? 'outline' : 'default'} onClick={() => ask({ kind: 'connectMe' })}>Connect a computer</Button>
  return <section>
    <header className="page-head"><h1>Overview</h1>{all ? <Segments label="Period" options={periods} value={period} choose={p => { last = p; setPeriod(p) }} /> : connect}</header>
    <Loaded of={report} rows={6}>{data => { const fresh = !data.total.requests && !data.before && !data.running.count
      return <><Needs list={data.attention.filter(a => a.kind !== 'no_request')} hidden={data.hidden} />
        {data.mine ? <Mine of={data.mine} state={state} /> : fresh ? !data.attention.some(a => a.kind === 'no_provider') && <Empty action={connect}>No requests yet. Connect a computer, and the first one appears here.</Empty> : <Everybody of={data} />}</> }}</Loaded>
  </section>
}

type Need = { danger?: boolean; title: string; text: string; button?: [label: string, act: string | (() => void)] }
const phrase = { minute: 'this minute', hour: 'this hour', day: 'today', week: 'this week', month: 'this month' } as const
const used = (l: Limit) => quantity(l.unit, ceiling(l))
const on = (l: Limit) => l.only ? ` on ${l.only}` : ''
function needOf(a: Attention, { zone, may, ask }: Control): Need | undefined {
  const raise = (owner: { kind: 'key' | 'person' | 'project'; id: string; name: string }): Need['button'] => may('manage_all') ? ['Raise limit', () => ask({ kind: 'limit', of: owner })] : undefined
  switch (a.kind) {
    case 'provider_in_trouble': return { danger: true, title: `${a.provider.name}: ${count(a.failed)} of the last ${count(a.requests)} requests failed`, button: ['Open provider', `#providers/${a.provider.id}`],
      text: `${causeOf(a.reason).short} since ${until(a.since, zone)}.${a.aliases.length ? ` Requests to ${listed.format(a.aliases.map(x => `“${x}”`))} go to the next model meanwhile.` : ''}` }
    case 'account_refused': return { danger: true, title: `${a.provider.name} does not accept the key “${a.account.name}”`, text: `Since ${until(a.since, zone)}.`, button: [may('manage_providers') ? 'Replace key' : 'Open provider', `#providers/${a.provider.id}`] }
    case 'account_unpaid': return { danger: true, title: `No money left at ${a.provider.name}, account ${a.account.name}`, text: `Since ${until(a.since, zone)}. After a top-up it is used again by itself.`, button: ['Open provider', `#providers/${a.provider.id}`] }
    case 'account_needs_key': return { danger: true, title: `${a.provider.name}, account ${a.account.name}, needs its key again`, text: 'The provider’s address has changed. This account is not used until it has a key.', button: [may('manage_providers') ? 'Enter key' : 'Open provider', `#providers/${a.provider.id}`] }
    case 'token_orphaned': return { title: `The directory token “${a.token.name}” was made by ${a.maker.name}, who ${orphaned[a.why]}`, text: 'Replace it with a new one.', button: ['Open sign-in', '#settings/sign-in'] }
    case 'limit_reached': return { danger: true, title: `${a.owner.name} used all of ${used(a.limit)}${on(a.limit)} ${phrase[a.limit.period]}`, text: `New requests ${a.limit.only ? 'to these models ' : ''}are refused until ${until(a.limit.resets_at, zone)}.`, button: raise(a.owner) }
    case 'limit_near': return { title: `${a.owner.name} used ${percent(a.limit)}% of ${used(a.limit)}${on(a.limit)} ${phrase[a.limit.period]}`, text: a.runs_out_at ? `At this pace it stops ${onDay(a.runs_out_at, zone)}.` : `It starts again ${onDay(a.limit.resets_at, zone)}.`, button: raise(a.owner) }
    case 'key_expires': return { title: `Key “${a.key.name}” expires ${onDay(a.at, zone)}`, text: a.requests ? `It sent ${plural(a.requests, 'request')} this week.` : 'It sent no requests this week.', button: [may('manage_own') ? 'Extend' : 'Open key', `#keys/${a.key.id}`] }
    case 'project_expires': return { title: `Project “${a.project.name}” ends ${onDay(a.at, zone)}`, text: a.requests ? `It sent ${plural(a.requests, 'request')} this week. All its keys stop with it.` : 'All its keys stop with it.', button: [may('manage_all') ? 'Extend' : 'Open project', `#projects/${a.project.id}`] }
    case 'model_unpriced': return { title: `${a.model} has no price`, text: `The cost of ${plural(a.requests, 'request')} this week is unknown.`, button: may('manage_providers') ? ['Set a price', () => ask({ kind: 'price', model: a.model })] : undefined }
    case 'backup_late': return { danger: true, title: a.at ? `The last backup was made ${ago(a.at, zone)}` : 'No backup has been made yet', text: 'One should be made every hour.', button: may('manage_settings') ? ['Open backups', '#settings/backups'] : undefined }
    case 'disk_low': return { danger: true, title: `The disk is nearly full: ${bytes(a.free_bytes)} of ${bytes(a.size_bytes)} left`, text: 'Refused requests are only counted now. When nothing is left, the gateway stops.', button: may('manage_settings') ? ['Open storage', '#settings/storage'] : undefined }
    case 'journal_behind': return { danger: a.refused > 0, title: 'The disk is too slow for the journal', text: `${a.refused ? `${plural(a.refused, 'request')} refused and ${count(a.waited)} delayed` : `${plural(a.waited, 'request')} delayed`}, the last ${ago(a.at, zone)}.` }
    case 'no_provider': return { title: 'There is no provider yet', text: 'Requests are refused until there is one.', button: may('manage_providers') ? ['Add provider', '#providers?add=1'] : undefined }
    case 'no_request': return
  }
}
// Three limits are three lines. Thirty are one: nobody reads a page of them.
type Line = Need & { of: Attention[] }
function grouped(list: Attention[], control: Control): Line[] {
  const out: Line[] = []
  for (const kind of new Set(list.map(a => a.kind))) {
    const same = list.filter(a => a.kind === kind)
    if (same.length > 3 && kind === 'model_unpriced') { out.push({ of: same, title: `${count(same.length)} models have no price`, text: `The cost of ${plural(same.reduce((n, a) => n + ('requests' in a ? a.requests : 0), 0), 'request')} this week is unknown.`, button: ['Open models', '#providers/models'] }); continue }
    if (same.length <= 3 || kind !== 'limit_reached' && kind !== 'limit_near') { for (const a of same) { const need = needOf(a, control); if (need) out.push({ ...need, of: [a] }) } continue }
    const names = (same as Extract<Attention, { owner: unknown }>[]).map(a => a.owner.name)
    out.push({ of: same, danger: kind === 'limit_reached', title: `${count(same.length)} limits are ${kind === 'limit_reached' ? 'used up' : 'almost used up'}`, text: `${names.slice(0, 3).join(', ')} and ${count(names.length - 3)} more.`, button: kind === 'limit_reached' ? ['Show keys', '#keys?state=limited'] : ['Show projects', '#projects'] })
  }
  return out
}
// Each hides for themselves. What is hidden stays one press away, and other trouble shows in spite of it.
function Needs({ list, hidden }: { list: Attention[]; hidden: Attention[] }) {
  const control = useControl(), { say, zone } = control
  const send = useSend<{ until: string | null }>(), back = useSend()
  const box = useRef<HTMLDivElement>(null), [open, show] = useState(false)
  const needs = grouped(list, control), away = grouped(hidden, control)
  if (!needs.length && !away.length) return null
  const onError = (e: Error) => say({ text: e.message, failed: true })
  // The pressed button goes with its line, so the one in its place takes the focus.
  const refocus = (i: number) => requestAnimationFrame(() => { const next = box.current?.querySelectorAll<HTMLElement>('[data-next]'); next?.[Math.min(i, next.length - 1)]?.focus() })
  const again = (attention: Attention[], i = 0) => back.mutate({ method: 'POST', path: 'overview/show', body: { attention } }, { onError, onSuccess: () => refocus(i) })
  const hide = (attention: Attention[], i: number) => send.mutate({ method: 'POST', path: 'overview/hide', body: { attention } }, { onError, onSuccess: ({ until: at }) => {
    say(at ? { text: `Hidden until ${until(at, zone)}`, undo: () => again(attention, i) } : { text: 'This is over already' })
    refocus(i)
  } })
  const lines = (some: Line[], last: (line: Line, i: number) => ReactNode) => some.map((line, i) => { const { danger, title, text, button } = line; return <li key={title} data-tone={danger ? 'danger' : undefined}>
    {danger ? <CircleAlert aria-hidden /> : <TriangleAlert aria-hidden />}<span className="attention-text"><strong>{title}</strong><small>{text}</small></span>
    {button && (typeof button[1] === 'string' ? <Button variant="outline" asChild><a href={button[1]}>{button[0]}</a></Button> : <Button variant="outline" onClick={button[1]}>{button[0]}</Button>)}{last(line, i)}</li> })
  return <div className="needs" ref={box}>
    {!!needs.length && <ul className="panel rows attention" aria-label="Needs attention">{lines(needs, ({ of }, i) => of[0].kind !== 'no_provider' && <IconButton label="Hide" className="hide" data-next disabled={send.isPending} onClick={() => hide(of, i)}><X /></IconButton>)}</ul>}
    {!!away.length && <button className="run" data-next aria-expanded={open} onClick={() => show(!open)}>{count(away.length)} hidden<ChevronDown aria-hidden /></button>}
    {!!away.length && open && <ul className="panel rows attention" data-hidden aria-label="Hidden">{lines(away, ({ of }) => <Button variant="ghost" disabled={back.isPending} onClick={() => again(of, needs.length + 1)}>Show again</Button>)}</ul>}
  </div>
}

// Beside next to nothing everything is hundreds of times more, so there the earlier number stands itself.
function compared(now: number, before: number | undefined, format: (n: number) => string) {
  if (!before) return
  const change = Math.round((now / before - 1) * 100)
  return Math.abs(change) < 1 ? 'same as before' : change > 200 ? `${format(before)} before` : `${Math.abs(change)}% ${change > 0 ? 'more' : 'less'} than before`
}
type View = 'spend' | 'requests' | 'errors' | 'speed'
let seen: View = 'spend'
type By = keyof Report['top']
const groupings: Record<By, string> = { model: 'Model', key: 'Key', person: 'Person', project: 'Project' }
const nobody: Record<By, string> = { model: 'Unknown', key: 'Unknown', person: 'Keys of projects', project: 'Outside projects' }
// The list under the chart shows the same number as the chart, and who is behind it.
const lists: Record<View, { title: string; none: string; worth: (t: Top) => number; text: (n: number) => string; note?: (t: Top) => string }> = {
  spend: { title: 'Spend by', none: 'Nothing was spent.', worth: t => t.cost_nusd, text: money },
  requests: { title: 'Requests by', none: 'There were no requests.', worth: t => t.requests, text: count },
  errors: { title: 'Failures by', none: 'Nothing failed.', worth: t => t.failed, text: count, note: t => share(t.failed / t.requests) },
  speed: { title: 'First token by', none: 'No speed is known.', worth: t => t.first_token_ms?.p50 ?? 0, text: duration },
}
function Everybody({ of: report }: { of: Report }) {
  const { total, before, series, step, top, running, from, to: end } = report
  const { zone } = useControl()
  const axis = axisOf(report, zone)
  const compact = useCompact()
  const [view, setView] = useState(seen), choose = (v: View) => { seen = v; setView(v) }
  const [{ group }, prefer] = useView('overview'), by = (Object.keys(groupings) as By[]).find(g => g === group) ?? 'model'
  const points = (of: (s: Report['series'][number]) => { value: number; part?: number }): Series => axis.points.map((p, i) => ({ ...p, ...of(series[i]) }))
  const rate = (s: { failed: number; requests: number }) => s.requests ? s.failed / s.requests : 0
  const first = total.first_token_ms
  const views: Record<View, { label: string; value: string; note?: string; format: (n: number) => string; of: Parameters<typeof points>[0]; part?: string; kind?: 'line' }> = {
    spend: { label: 'Spend', value: spent(total) ?? '–', note: spent(total) && compared(total.cost_nusd, before?.cost_nusd, money) || unknownCost(total), format: roundMoney, of: s => ({ value: s.cost_nusd }) },
    requests: { label: 'Requests to providers', value: count(total.requests), note: compared(total.requests, before?.requests, count), format: short, of: s => ({ value: s.requests, part: s.failed }), part: 'failed' },
    errors: { label: 'Failed there', value: share(rate(total)), note: before ? `${share(rate(before))} before` : undefined, format: short, of: s => ({ value: s.failed, part: s.failed }) },
    speed: { label: 'First token', value: first ? duration(first.p50) : '–', note: first ? `${duration(first.p95)} for the slowest 5%` : undefined, format: duration, of: s => ({ value: s.first_token_ms?.p50 ?? 0, part: s.first_token_ms?.p95 }), part: 'for the slowest 5%', kind: 'line' },
  }
  const { label, format, of, part, kind } = views[view]
  const period = from === end ? 'today' : series.length > 7 ? '30d' : '7d'
  return <>
    <section className="panel pulse">
      <div className="figures" role="group" aria-label="What to show">{(Object.keys(views) as View[]).map(v => <button key={v} aria-pressed={v === view} onClick={() => choose(v)}><span>{views[v].label}</span><strong className="num">{views[v].value}</strong><small>{views[v].note ?? '\u00a0'}</small></button>)}</div>
      <Chart key={`${view} ${series.length}`} label={label} points={points(of)} slots={axis.slots} last={axis.last} format={format} partLabel={part} kind={kind} choose={step === 'day' ? day => { if (day) location.hash = to(view === 'errors' ? 'requests' : 'usage', view === 'errors' ? { status: 'failed', day } : { period: '30d', day }) } : undefined} />
    </section>
    <div className="overview-pair">
      <section><div className="block-head"><h2>{lists[view].title}</h2>{compact ? <select className="w-auto" aria-label={lists[view].title} value={by} onChange={e => prefer({ group: e.target.value })}>{Object.entries(groupings).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select> :
        <Segments label={lists[view].title} options={groupings} value={by} choose={g => prefer({ group: g })} />}</div>
        <Shares list={top[by]} view={view} none={view === 'spend' && total.unpriced ? 'No cost is known.' : lists[view].none} by={by} period={period} /></section>
      <section><div className="block-head"><h2>Running now</h2><a className="link text-label" href={running.count ? to('requests', { status: 'running' }) : '#requests'}>{running.count > running.items.length ? `All ${count(running.count)}` : 'All requests'}</a></div>
        {running.items.length ? <ul className="rows plain">{running.items.map(r => <Running key={r.id} of={r} />)}</ul> : <p className="quiet">Nothing is running.</p>}</section>
    </div>
  </>
}
function Shares({ list, view, none, by, period }: { list: Top[]; view: View; none: string; by: By; period: string }) {
  const { worth, text, note } = lists[view]
  const some = list.filter(worth), known = some.filter(t => t.id !== null).sort((a, b) => worth(b) - worth(a)).slice(0, 5), rest = some.find(t => t.id === null)
  const most = Math.max(...some.map(worth))
  // Money and speed are told apart in Usage. Requests are there to be read, and the failed ones by what went wrong.
  const where = (id: string | null) => {
    if (view === 'spend' || view === 'speed') return to('usage', { by: !id ? by : by === 'model' ? 'key' : 'model', period, ...id && { [by]: id } })
    return to('requests', { period, ...view === 'errors' && { status: 'failed', ...id && { by: 'result' } }, ...id ? { [by]: id } : { group: by, of: '-' } })
  }
  const row = (t: Top) => <li key={t.id ?? 'rest'} data-rest={t.id === null || undefined}><a href={where(t.id)}><span style={{ width: `${worth(t) / most * 100}%` }} /><b>{t.id ? t.name : nobody[by]}</b><i className="num">{note && <><small>{note(t)}</small>{' '}</>}{text(worth(t))}</i></a></li>
  return some.length ? <ul className="shares">{known.map(row)}{rest && row(rest)}</ul> : <p className="quiet">{none}</p>
}
function Running({ of: { id, model, provider, key, started_at } }: { of: RequestRow }) {
  const now = useNow()
  return <li className="opens"><Logo of={provider ?? 'other'} /><a className="cover two grow" href={over(id)}><strong>{model}</strong><small>{key?.name}</small></a><span className="num text-muted text-label">{Math.max(0, Math.round((now - Date.parse(started_at)) / 1000))} s</span></li>
}

// Both amounts stand side by side and are cut to cents, so they have to add up.
const left = (l: Limit) => Math.max(0, ceiling(l) - (l.used < 1e7 || l.used >= ceiling(l) ? l.used : Math.floor(l.used / 1e7) * 1e7))
// What one person needs from the gateway: how much is left, what is connected, what went wrong.
function Mine({ of: { limits, keys, projects, latest }, state }: { of: NonNullable<Report['mine']>; state: State }) {
  const { zone } = useControl()
  const held = fullest([...limits, ...keys.flatMap(k => k.limits)].filter(l => l.unit === 'nusd' && isWhole(l)))
  const computers = keys.flatMap(k => k.devices.map(d => ({ ...d, key: k.id }))).sort((a, b) => (b.last_used_at ?? '').localeCompare(a.last_used_at ?? ''))
  const month = keys.reduce((n, k) => n + k.month.cost_nusd, 0)
  const block = (title: string, link: ReactNode, body: ReactNode) => <section><div className="block-head"><h2>{title}</h2>{link}</div>{body}</section>
  return <>
    <section className="panel budget">{held ? <><div><small>Left {phrase[held.period]}</small><strong className="num">{money(left(held), true)}</strong></div>
      <div className="grow"><Meter share={held.used / ceiling(held)} tone={held.used >= ceiling(held) ? 'danger' : held.used >= ceiling(held) * .8 ? 'warning' : undefined} /><p className="budget-ends num"><small>{money(held.used, true)} used</small><small>{quantity('nusd', ceiling(held))}, starts again {onDay(held.resets_at, zone)}</small></p></div></> :
      <div><small>Used this month</small><strong className="num">{money(month)}</strong></div>}</section>
    <div className="overview-pair">
      <div className="grid content-start gap-8">
        {block('My computers', undefined, computers.length ? <ul className="rows plain">{computers.map(d => <li key={d.id} className="opens"><a className="cover two grow" href={`#keys/${d.key}`}><strong>{d.name}</strong><small>{d.tools.length ? listed.format(d.tools.map(program)) : `…${d.tail}`}</small></a><small>{d.last_used_at ? `Used ${ago(d.last_used_at, zone)}` : 'Not used yet'}</small></li>)}</ul> : <p className="quiet">{state.me.may.includes('manage_own') ? 'None is connected yet.' : `Ask ${state.ask.join(' or ')} for a key.`}</p>)}
        {block('My projects', projects.length > 5 && <a className="link text-label" href="#projects">All {count(projects.length)}</a>, projects.length ? <ul className="rows plain">{projects.toSorted((a, b) => b.month.cost_nusd - a.month.cost_nusd).slice(0, 5).map(p => <li key={p.id} className="opens"><span className="tile"><FolderOpen aria-hidden /></span><a className="cover grow" href={`#projects/${p.id}`}><strong>{p.name}</strong></a><LimitText limit={fullest(p.limits)} /></li>)}</ul> : <p className="quiet">None is open to you.</p>)}
      </div>
      {block('Latest requests', <a className="link text-label" href="#requests">All requests</a>, latest.length ? <ul className="rows plain">{latest.map(r => { const { text, tone } = resultOf(r); return <li key={r.id} className="opens"><Logo of={r.provider ?? 'other'} /><a className="cover two grow" href={over(r.id)}>{isList(r) ? <span className="text-muted">{listName}</span> : <strong>{r.model ?? r.key?.name}</strong>}<small>{startedAt(r.started_at, zone)}</small></a>{r.status === 'ok' ? <span className="num text-label">{costOf(r)}</span> : <Status tone={tone}>{text}</Status>}</li> })}</ul> : <p className="quiet">None yet.</p>)}
    </div>
  </>
}
