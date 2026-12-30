import { ArrowDown, ChevronRight, Download } from 'lucide-react'
import { Fragment, useState, type ReactNode } from 'react'
import { query as search, useGet } from '@/api/client'
import { groups, type Group, type Model, type Named, type Sums, type Usage as Report, type UsageRow } from '@/api/types'
import { useControl } from '@/app/control'
import { to, type Route } from '@/app/route'
import { saveTable } from '@/lib/save'
import { axisOf, dayName, periodOf, periods, rangeOf, type PeriodName } from '@/lib/time'
import { count, duration, money, program, roundMoney, share, short, spent, unknownCost } from '@/lib/words'
import { Button, Empty, IconButton, Loaded, Segments } from '@/ui'
import { Chart } from '@/ui/chart'
import { Figure } from '@/ui/figure'
import { useCompact } from '@/ui/viewport'

const names: Record<Group, [many: string, one: string]> = { project: ['Projects', 'Project'], person: ['People', 'Person'], key: ['Keys', 'Key'], model: ['Models', 'Model'], provider: ['Providers', 'Provider'], client: ['Programs', 'Program'] }
const nobody: Partial<Record<Group, string>> = { project: 'No project', person: 'Project keys' }
const sources = { key: 'keys', person: 'people', project: 'projects', provider: 'providers' } as const
const tokensOf = ({ tokens: t }: Sums) => t.input + t.cache_read + t.cache_write + t.output
const columns = {
  cost: ['Cost', s => s.cost_nusd], requests: ['Requests', s => s.requests], tokens: ['Tokens', tokensOf], cache: ['From cache', s => s.cache_share ?? -1],
  first: ['First token', s => s.first_token_ms?.p50 ?? -1], failed: ['Failed', s => s.requests ? s.failed / s.requests : 0],
} satisfies Record<string, [string, (s: Sums) => number]>
type Column = keyof typeof columns
export const nameOf = (group: Group, row: { id: string | null; name: string | null }) => row.id === null ? nobody[group] ?? 'Unknown' : group === 'client' ? program(row.id) : row.name ?? row.id
function plan({ cost_nusd: whole, subscription_nusd: part }: Sums) { return !part ? undefined : part === whole ? 'on subscription' : `${money(part)} on subscription` }

export function Usage({ route: { query } }: { route: Route }) {
  const compact = useCompact()
  const { zone, may, ask, say } = useControl()
  const all = may('see_all')
  const shownGroups = groups.filter(g => all || g !== 'person' && g !== 'key' && g !== 'provider')
  const group = shownGroups.find(g => g === query.by) ?? (all ? 'project' : 'model')
  const period: PeriodName = periodOf(query.period) ?? 'month', { day } = query
  const only = { project: query.project, person: all ? query.person : undefined, key: query.key, model: query.model, provider: query.provider }
  const range = rangeOf(period, zone), live = period !== 'last-month' && 60_000
  const path = (dates: { from: string; to: string }) => `usage${search({ ...dates, group, ...only })}`
  const whole = useGet<Report>(path(range), { every: live, keep: true }), one = useGet<Report>(!!day && path({ from: day, to: day }), { every: live, keep: true })
  const report = day ? one : whole
  const go = (next: Record<string, string | undefined>) => location.replace(to('usage', { by: group, period, ...only, day, ...next }))
  const chips = (Object.keys(only) as (keyof typeof only)[]).filter(k => only[k])
  const total = report.data?.total
  const paid = total && total.cost_nusd - total.subscription_nusd
  return <section>
    <header className="page-head"><h1>Usage</h1>
      {compact ? <select className="w-auto" aria-label="Period" value={period} onChange={e => go({ period: e.target.value, day: undefined })}>{Object.entries(periods).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select> : <Segments label="Period" options={periods} value={period} choose={p => go({ period: p, day: undefined })} />}
      <IconButton label="Download as CSV" onClick={() => void saveTable(`usage-${group}-${day ?? `${range.from}-${range.to}`}`, path(day ? { from: day, to: day } : range)).catch((e: Error) => say({ text: e.message, failed: true }))}><Download /></IconButton></header>
    {(!!chips.length || day) && <div className="chips">{chips.map(k => <Only key={k} kind={k} id={only[k]!} clear={() => go({ [k]: undefined })} />)}{day && <button className="chip" aria-label={`Clear filter: ${dayName(day)}`} onClick={() => go({ day: undefined })}>{dayName(day)}<b aria-hidden>×</b></button>}</div>}
    <Loaded of={whole} rows={6}>{data => !!data.total.requests && <>
      <section className="panel pulse">
        <div className="figures still">
          <Figure label="Cost" value={total && (spent(total) ?? '–')} note={total && (!spent(total) ? unknownCost(total) : total.subscription_nusd ? paid ? `${money(paid)} billed` : 'on subscription' : undefined)} />
          <Figure label="Requests to providers" value={total && count(total.requests)} note={total && (total.failed ? `${share(total.failed / total.requests)} failed` : undefined)} />
          <Figure label="From cache" value={total && (total.cache_share === null ? '–' : share(total.cache_share))} note={total && (total.cache_saved_nusd ? `saved ${money(total.cache_saved_nusd)}` : undefined)} />
          <Figure label="First token" value={total && (total.first_token_ms ? duration(total.first_token_ms.p50) : '–')} note={total?.first_token_ms ? `${duration(total.first_token_ms.p95)} for the slowest 5%` : undefined} />
        </div>
        <Spending key={`${period} ${data.series.length}`} of={data} period={period} day={day} choose={next => go({ day: next })} />
      </section>
      <div className="block-head usage-head">{compact ? <select aria-label="Group by" value={group} onChange={e => go({ by: e.target.value })}>{shownGroups.map(g => <option key={g} value={g}>{names[g][0]}</option>)}</select> :
        <Segments label="Group by" options={Object.fromEntries(shownGroups.map(g => [g, names[g][0]])) as Record<Group, string>} value={group} choose={g => go({ by: g })} />}
        {!!total?.unpriced && group !== 'model' && <button className="link text-label" onClick={() => go({ by: 'model' })}>{unknownCost(total)}</button>}</div>
    </>}</Loaded>
    {report.data && report.data.group === group && (report.data.rows.length ? <Rows key={group} report={report.data} link={id => to('requests', { ...only, ...group !== 'client' && { [group]: id }, ...day ? { day } : { period } })} price={may('manage_providers') ? model => ask({ kind: 'price', model }) : undefined} /> :
      <Empty action={chips.length || day ? <Button variant="ghost" onClick={() => location.replace(to('usage', { by: group, period }))}>Clear filters</Button> : undefined}>No requests in this period.</Empty>)}
  </section>
}
function Only({ kind, id, clear }: { kind: string; id: string; clear: () => void }) {
  const { data } = useGet<Named>(kind in sources && kind !== 'provider' && `${sources[kind as 'key']}/${id}`)
  return <button className="chip" aria-label={`Clear filter: ${data?.name ?? id}`} onClick={clear}>{data?.name ?? id}<b aria-hidden>×</b></button>
}
function Spending({ of, period, day, choose }: { of: Report; period: PeriodName; day?: string; choose: (day?: string) => void }) {
  const { zone } = useControl()
  const { points, slots, last } = axisOf(of, zone, period === 'month')
  return <Chart label="Cost" points={points.map((p, i) => ({ ...p, value: of.series[i].cost_nusd }))} format={roundMoney} slots={slots} last={last} chosen={day} choose={of.step === 'day' ? choose : undefined} />
}
function Rows({ report: { rows, group }, link, price }: { report: Report; link: (id: string) => string; price?: (model: string) => void }) {
  const compact = useCompact()
  const [by, sort] = useState<Column>('cost')
  const [opened, open] = useState<string[]>([])
  const [shown, more] = useState(50)
  const inner: Group = group === 'model' ? 'key' : 'model'
  // What belongs to nobody stays last, whatever the order.
  const sorted = rows.toSorted((a, b) => Number(a.id === null) - Number(b.id === null) || columns[by][1](b) - columns[by][1](a))
  const visible = [...sorted.filter(r => r.id !== null).slice(0, shown), ...sorted.filter(r => r.id === null)]
  // Without a price the cost is unknown, but also when an answer broke off, and then no price helps.
  const { data: models } = useGet<Model[]>(!!price && 'models')
  const lacks = (model: string) => models?.some(m => m.id === model && !m.price_from)
  const note = (s: Sums, model?: string) => {
    const all = s.unpriced === s.requests
    if (s.unpriced && model && price && lacks(model)) return <button className="link small text-warning" onClick={() => price(model)}>{all ? 'No price' : `${count(s.unpriced)} without a price`}</button>
    const text = [plan(s), !!s.unpriced && (model || !s.cost_nusd) && (all ? 'Unknown' : `${count(s.unpriced)} with unknown cost`)].filter(Boolean).join(', ')
    return text && <small>{text}</small>
  }
  const cost = (s: Sums, model?: string) => <span className="two">{(!!s.cost_nusd || !s.unpriced) && <span>{money(s.cost_nusd)}</span>}{note(s, model)}</span>
  const cells = (s: Sums, requests: ReactNode, model?: string) => <><td>{cost(s, model)}</td><td>{requests}</td><td title={count(tokensOf(s))}>{short(tokensOf(s))}</td><td>{s.cache_share === null ? '' : share(s.cache_share)}</td><td>{s.first_token_ms ? duration(s.first_token_ms.p50) : ''}</td><td>{s.failed ? share(s.failed / s.requests) : ''}</td></>
  const key = (r: UsageRow) => r.id ?? ''
  const name = (r: UsageRow) => <button className="usage-name" aria-expanded={opened.includes(key(r))} disabled={!r.parts.length} onClick={() => open(on => on.includes(key(r)) ? on.filter(k => k !== key(r)) : [...on, key(r)])}><ChevronRight aria-hidden /><strong>{nameOf(group, r)}</strong></button>
  const modelOf = (r: UsageRow) => group === 'model' ? r.id ?? undefined : undefined
  return <>
    {compact ? <ul className="rows list usage-list">{visible.map(r => <Fragment key={key(r)}><li data-nobody={r.id === null || undefined}>{name(r)}<span className="ml-auto num text-right">{cost(r, modelOf(r))}</span></li>
      {opened.includes(key(r)) && r.parts.map(p => <li className="part" key={p.id}><span className="grow">{nameOf(inner, p)}</span><span className="num text-right">{cost(p, inner === 'model' ? p.id : undefined)}</span></li>)}</Fragment>)}</ul> :
    <div className="table-scroll"><table className="data-table usage-table" aria-label="Usage"><thead><tr><th scope="col">{names[group][1]}</th>{(Object.keys(columns) as Column[]).map(c => <th key={c} scope="col" aria-sort={c === by ? 'descending' : undefined}><button onClick={() => sort(c)}>{c === by && <ArrowDown aria-hidden />}{columns[c][0]}</button></th>)}</tr></thead>
      <tbody>{visible.map(r => <Fragment key={key(r)}><tr data-nobody={r.id === null || undefined}><th scope="row">{name(r)}</th>{cells(r, r.id && group !== 'client' && r.requests ? <a className="link" href={link(r.id)}>{count(r.requests)}</a> : count(r.requests), modelOf(r))}</tr>
        {opened.includes(key(r)) && r.parts.map(p => <tr className="part" key={p.id}><th scope="row"><span>{nameOf(inner, p)}</span></th>{cells(p, count(p.requests), inner === 'model' ? p.id : undefined)}</tr>)}</Fragment>)}</tbody></table></div>}
    {rows.length > shown + 1 && <div className="older"><small>{count(shown)} of {count(rows.length)}</small><Button variant="outline" onClick={() => more(n => n + 100)}>Show more</Button></div>}
  </>
}
