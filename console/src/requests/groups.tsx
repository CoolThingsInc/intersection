import { ChevronRight } from 'lucide-react'
import { Fragment, useState } from 'react'
import { query as search, useGet } from '@/api/client'
import type { Filter } from '@/api/requests'
import type { Page, RequestGroup, RequestGroups, RequestRow } from '@/api/types'
import { useControl } from '@/app/control'
import { startedAt } from '@/lib/time'
import { count, duration, money, plural, program } from '@/lib/words'
import { Empty, Loaded, Status } from '@/ui'
import { Head, type Column } from '@/ui/narrow'
import { useCompact } from '@/ui/viewport'
import { causeOf, costOf, isList, listName, resultOf } from './cause'

export const groupings = { result: 'By result', model: 'By model', key: 'By key', person: 'By person', project: 'By project', provider: 'By provider', client: 'By program', session: 'By session' } as const
export type Grouping = keyof typeof groupings
const heads: Record<Grouping, string> = { session: 'Session', key: 'Key', person: 'Person', project: 'Project', model: 'Model', provider: 'Provider', client: 'Program', result: 'Result' }
const nobody: Record<Grouping, string> = { session: 'No session', key: 'Unknown key', person: 'Nobody', project: 'No project', model: 'No model', provider: 'No provider', client: 'Unknown program', result: 'Unknown' }
export const groupColumns = (by: Grouping): Column[] => [{ name: heads[by] }, { name: 'Requests', sort: 'requests', most: true }, { name: 'Failed', sort: 'failed', most: true }, { name: 'Cost', sort: 'cost', most: true }, { name: 'Last request', sort: 'last', most: true }]
// What a group is called where only its ID is known.
export const groupName = (by: Grouping, id: string | null) => id === null ? nobody[by] : by === 'session' ? 'One session' : by === 'client' ? program(id) : by !== 'result' ? id : id === 'ok' ? 'OK' : id === 'running' ? 'Running' : causeOf(id).short
const few = 5
const lost = ({ cost_nusd, unpriced }: { cost_nusd: number; unpriced: number }) => cost_nusd || !unpriced ? money(cost_nusd) : 'Unknown'

export function Groups({ by, filter, sort = '-last', change, open, narrow }: { by: Grouping; filter: Filter; sort?: string; change: (sort: string) => void; open: (id: string) => void; narrow: (group: RequestGroup) => void }) {
  const compact = useCompact(), { zone } = useControl()
  const list = useGet<RequestGroups>(`requests/groups${search({ ...filter, group: by, sort, limit: 200 })}`, { every: 30_000, keep: true })
  const [opened, toggle] = useState<string[]>([])
  const key = (g: RequestGroup) => g.id ?? ''
  const title = (g: RequestGroup) => by === 'session' && g.id ? g.key?.name ?? nobody.key : g.name ?? groupName(by, g.id)
  // Two sessions of one key differ by when they began.
  const about = (g: RequestGroup) => by === 'session' && g.id && [g.client && program(g.client), `since ${startedAt(g.first_at, zone)}`].filter(Boolean).join(', ')
  const name = (g: RequestGroup) => { const id = key(g), on = opened.includes(id); return <button className="usage-name" aria-expanded={on} onClick={() => toggle(on ? opened.filter(x => x !== id) : [...opened, id])}><ChevronRight aria-hidden /><span className="two"><strong>{title(g)}</strong>{about(g) && <small>{about(g)}</small>}</span></button> }
  const inside = (g: RequestGroup) => opened.includes(key(g)) && <Inside by={by} filter={{ ...filter, group: by, of: g.id ?? '-' }} all={g.requests} open={open} narrow={() => narrow(g)} />
  return <Loaded of={list} rows={6}>{({ items, total }) => !items.length ? <Empty>No matching requests.</Empty> : <>
    <p className="bar-note">{[plural(total.requests, 'request'), !!total.failed && `${count(total.failed)} failed`, lost(total)].filter(Boolean).join(' · ')}</p>
    {compact ? <ul className="rows list groups-list">{items.map(g => <Fragment key={key(g)}><li data-nobody={g.id === null || undefined}>{name(g)}<span className="two ml-auto num text-right"><span>{lost(g)}</span><small>{plural(g.requests, 'request')}</small></span></li>{inside(g)}</Fragment>)}</ul> :
      <div className="table-scroll"><table className="data-table groups-table" aria-label="Requests in groups"><Head columns={groupColumns(by)} sort={sort} change={change} />
        <tbody>{items.map(g => <Fragment key={key(g)}><tr data-nobody={g.id === null || undefined}><th scope="row">{name(g)}</th><td>{count(g.requests)}</td><td>{g.failed ? count(g.failed) : ''}</td><td>{lost(g)}</td><td>{startedAt(g.last_at, zone)}</td></tr>{inside(g)}</Fragment>)}</tbody></table></div>}
    {total.groups > items.length && <div className="older"><small>{count(items.length)} of {count(total.groups)}</small></div>}
  </>}</Loaded>
}
// The latest requests of a group, under it.
function Inside({ by, filter, all, open, narrow }: { by: Grouping; filter: Filter; all: number; open: (id: string) => void; narrow: () => void }) {
  const compact = useCompact(), { zone } = useControl()
  const { data, error } = useGet<Page<RequestRow>>(`requests${search({ ...filter, limit: few })}`, { every: 30_000 })
  // The group has said already what all of them share.
  const what = (r: RequestRow) => [by !== 'model' && (r.model ?? (isList(r) && listName)), by !== 'session' && by !== 'key' && (r.key?.name ?? 'Unknown key')].filter(Boolean).join(' · ')
  const result = (r: RequestRow) => { const { text, tone } = resultOf(r); return r.status === 'ok' ? <span className="text-muted">{text}</span> : <Status tone={tone}>{text}</Status> }
  const more = !!data?.next && <button className="link" onClick={narrow}>See all {count(all)}</button>
  if (!data) return compact ? <li className="part">{error?.message ?? 'Loading'}</li> : <tr className="part"><th scope="row" colSpan={5}><span>{error?.message ?? 'Loading'}</span></th></tr>
  return compact ? <>{data.items.map(r => <li className="part" key={r.id}><button className="cover two grow text-left" onClick={() => open(r.id)}><span>{result(r)}</span><small>{what(r)}</small></button><span className="two justify-items-end num"><time>{startedAt(r.started_at, zone)}</time><small>{costOf(r)}</small></span></li>)}{more && <li className="part">{more}</li>}</> :
    <>{data.items.map(r => <tr className="part opens" key={r.id} onClick={() => open(r.id)}><th scope="row"><button className="row-link two text-left"><span>{result(r)}</span><small>{what(r)}</small></button></th><td colSpan={2}>{r.duration_ms === null ? '' : duration(r.duration_ms)}</td><td>{costOf(r)}</td><td>{startedAt(r.started_at, zone)}</td></tr>)}
      {more && <tr className="part"><th scope="row" colSpan={5}><span>{more}</span></th></tr>}</>
}
