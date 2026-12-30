import { useQueryClient } from '@tanstack/react-query'
import { ArrowUp, ChevronDown, CircleStop, Download, SlidersHorizontal } from 'lucide-react'
import { useEffect, useState } from 'react'
import { query as search, useGet, useSend } from '@/api/client'
import { readOlder, useRequests, type Filter } from '@/api/requests'
import type { Named, Provider, RequestRow } from '@/api/types'
import { useControl } from '@/app/control'
import { closeRequest, over, to, type Route } from '@/app/route'
import { saveTable } from '@/lib/save'
import { dayName, hourAgo, periodOf, periods as days, rangeOf, startedAt } from '@/lib/time'
import { count, duration, plural, requestIn } from '@/lib/words'
import { Button, Empty, Hint, IconButton, Loaded, SearchField, Segments, Status } from '@/ui'
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/kit/popover'
import { Chip, Choose, Head, sortsOf, type Column } from '@/ui/narrow'
import { useNow } from '@/ui/now'
import { Older } from '@/ui/older'
import { fromEverybody, fromKeys, fromProjects, Pick } from '@/ui/pick'
import { useCompact } from '@/ui/viewport'
import { costOf, fold, isList, listName, resultOf, timesOf, wordsOf, type Folded } from './cause'
import { groupColumns, groupings, groupName, Groups, type Grouping } from './groups'
import { RequestSheet } from './request-sheet'

// What was on screen stays under the cursor. New rows wait behind a button until you are back at the top.
function useStill(rows: RequestRow[]) {
  const [top, stop] = useState<string>()
  const first = rows[0]?.id
  useEffect(() => {
    const watch = () => stop(old => scrollY > 160 ? old ?? first : undefined)
    watch()
    window.addEventListener('scroll', watch, { passive: true })
    return () => window.removeEventListener('scroll', watch)
  }, [first])
  const waiting = top ? Math.max(0, rows.findIndex(r => r.id === top)) : 0
  return { shown: waiting ? rows.slice(waiting) : rows, waiting }
}
const periods = { hour: 'Last hour', ...days }
const views = { all: 'All', running: 'Running', failed: 'Failed' } as const
type Field = 'key' | 'person' | 'project' | 'model' | 'provider'
const sources = { key: 'keys', person: 'people', project: 'projects' } as const
export function Requests({ route: { request: opened, query } }: { route: Route }) {
  const compact = useCompact(), cache = useQueryClient()
  const { zone, may, ask, say, state: { me } } = useControl()
  const all = may('see_all')
  const send = useSend()
  const [text, setText] = useState('')
  const [reading, read] = useState(false), [runs, show] = useState<string[]>([])
  const status = query.status === 'running' || query.status === 'failed' ? query.status : undefined, period = query.period === 'hour' ? 'hour' : periodOf(query.period), { day } = query
  const fields: Field[] = all ? ['key', 'person', 'project', 'model', 'provider'] : ['key', 'project', 'model']
  const filter: Filter = { ...status && { status }, ...day ? { from: day, to: day } : period === 'hour' ? { from: hourAgo() } : period && rangeOf(period, zone) }
  for (const f of fields) if (query[f]) filter[f] = query[f]
  const columns: Column[] = [{ name: 'Time', sort: 'started', most: true }, { name: 'Result' }, { name: 'Model' }, { name: all ? 'Key' : 'Project' }, { name: 'Cost', sort: 'cost', most: true }, { name: 'Duration', sort: 'duration', most: true }]
  const kinds = (Object.keys(groupings) as Grouping[]).filter(g => all || g !== 'person' && g !== 'provider')
  const by = kinds.find(g => g === query.by), one = !by && query.of ? kinds.find(g => g === query.group) : undefined
  const sorts = by ? groupColumns(by) : columns, sort = sorts.some(c => c.sort && c.sort === query.sort?.replace('-', '')) ? query.sort : undefined
  // New requests come on top, and repeats stand together, only while the latest are first.
  const latest = !sort || sort === '-started'
  const listed: Filter = { ...filter, ...one && { group: one, of: query.of }, ...!latest && sort && !by && { sort } }
  const list = useRequests(listed, !by)
  const { data } = list
  const still = useStill(data?.items ?? []), { shown, waiting } = latest && !by ? still : { shown: data?.items ?? [], waiting: 0 }
  const now = useNow(shown.some(r => r.status === 'running'))
  const { reason: _, ...kept } = query
  const go = (next: Record<string, string | undefined>) => location.replace(to('requests', { ...kept, ...next }))
  // These go through every request there is, so they begin with a week. The chip takes that away.
  const week = !day && !period ? { period: '7d' } : {}
  const order = (next?: string) => { const usual = !next || next === (by ? '-last' : '-started'); go({ sort: usual ? undefined : next, ...!usual && !by && week }) }
  const open = (id: string) => { location.hash = over(id) }
  const chips = [...fields.filter(f => query[f]), ...one ? ['of'] : [], ...day ? ['day'] : period ? ['period'] : []]
  function find(value: string) {
    setText(value)
    const id = requestIn(value)
    if (id) { open(id); setText('') }
  }
  async function older() {
    if (!data?.next) return
    read(true)
    await readOlder(cache, listed, data.next).catch((e: Error) => say({ text: e.message, failed: true }))
    read(false)
  }
  const stop = (r: RequestRow) => r.status === 'running' && (may('manage_all') || may('manage_own') && r.owner?.id === me.id) && <IconButton label="Stop" disabled={send.isPending} onClick={e => { e.stopPropagation(); send.mutate({ method: 'POST', path: `requests/${r.id}/stop` }, { onSuccess: () => say({ text: 'Stopped' }), onError: e => say({ text: e.message, failed: true }) }) }}><CircleStop /></IconButton>
  const result = (r: RequestRow) => { const { text, tone } = resultOf(r); return r.status === 'ok' ? <span className="text-muted">{text}</span> : <Status tone={tone}>{text}</Status> }
  const rest = ({ more }: RequestRow) => !!more && <small>and {count(more)} more like this</small>
  const why = (r: RequestRow) => { const words = wordsOf(r); return words && <small className="why">{words}</small> }
  // New repeats come on top, so the oldest one names the run.
  const oldest = ({ row, same }: Folded) => same.at(-1)?.id ?? row.id
  const run = (f: Folded) => { const id = oldest(f), on = runs.includes(id); return !f.same.length ? rest(f.row) : <button className="run" aria-expanded={on} onClick={e => { e.stopPropagation(); show(on ? runs.filter(x => x !== id) : [...runs, id]) }}>{count(timesOf(f))} in a row<ChevronDown aria-hidden /></button> }
  const rows: Folded[] = latest ? fold(shown) : shown.map(row => ({ row, same: [] }))
  const lines = rows.flatMap(f => [{ r: f.row, f }, ...runs.includes(oldest(f)) ? f.same.map(r => ({ r, f: undefined })) : []])
  const repeated = rows.find(f => timesOf(f) > 1 && [f.row, ...f.same].some(r => r.id === opened))
  const lasts = (r: RequestRow) => r.duration_ms !== null ? duration(r.duration_ms) : r.status === 'running' ? `${Math.max(0, Math.round((now - Date.parse(r.started_at)) / 1000))} s` : ''
  const who = ({ key, owner, project }: RequestRow) => [all && owner && owner.name !== key?.name && owner.name, project && project.id !== owner?.id && project.name].filter(Boolean).join(' · ')
  const narrowed = !!status || !!chips.length
  const at = opened ? lines.findIndex(l => l.r.id === opened) : -1

  return <section>
    <header className="page-head"><h1>Requests</h1><IconButton label="Download as CSV" onClick={() => void saveTable(by ? `requests-by-${by}` : 'requests', by ? `requests/groups${search({ ...filter, group: by, sort, limit: 1000 })}` : `requests${search({ ...listed, limit: 1000 })}`).catch((e: Error) => say({ text: e.message, failed: true }))}><Download /></IconButton></header>
    <div className="bar requests-bar"><SearchField label="Request ID or error text" value={text} onChange={find} />
      <Segments label="Show" options={views} value={status ?? 'all'} choose={next => go({ status: next === 'all' ? undefined : next })} />
      <Popover><Hint label="Filter"><PopoverTrigger asChild><Button variant="outline" size="icon" aria-label="Filter" data-on={!!chips.length || undefined}><SlidersHorizontal /></Button></PopoverTrigger></Hint>
        <PopoverContent align="end" className="filter" aria-label="Filter requests" collisionPadding={12}>{compact && <Choose label="Sort" options={sortsOf(sorts)} value={sort ?? (by ? '-last' : '-started')} choose={order} />}<Filters fields={fields} query={kept} go={go} period={day ? undefined : period} /></PopoverContent></Popover>
      <select aria-label="Group" value={by ?? ''} onChange={e => go({ by: e.target.value, sort: undefined, group: undefined, of: undefined, ...!!e.target.value && week })}><option value="">No groups</option>{kinds.map(g => <option key={g} value={g}>{groupings[g]}</option>)}</select></div>
    {text.trim().length > 12 && <p role="status" className="bar-note">There is no request ID in this text.</p>}
    {!!chips.length && <div className="chips">{chips.map(f => <Chip key={f} name={f === 'of' ? groupName(one!, query.of === '-' ? null : query.of) : f === 'day' ? dayName(query[f]) : f === 'period' ? periods[query[f] as 'hour'] : query[f]} path={f in sources && (f !== 'person' || all) && `${sources[f as 'key']}/${query[f]}`} clear={() => go({ [f]: undefined, ...f === 'of' && { group: undefined } })} />)}</div>}
    {!!waiting && <Button className="new-rows" onClick={() => scrollTo({ top: 0, behavior: 'smooth' })}><ArrowUp />{waiting} new</Button>}
    {by ? <Groups key={by} by={by} filter={filter} sort={sort} change={order} open={open} narrow={({ id }) => { location.hash = to('requests', { ...kept, by: undefined, sort: undefined, ...id && (by in sources || by === 'provider') ? { [by]: id } : { group: by, of: id ?? '-' } }) }} /> :
    <Loaded of={list} rows={8}>{({ next }) => !rows.length ? narrowed ? <Empty action={<Button variant="ghost" onClick={() => location.replace('#requests')}>Clear filters</Button>}>No matching requests.</Empty> :
      <Empty action={may('manage_own') && <Button variant="outline" onClick={() => ask({ kind: 'connectMe' })}>Connect a computer</Button>}>No requests yet.</Empty> : <>
      {compact ? <ul className="rows list">{lines.map(({ r, f }) => <li key={r.id} className={f ? undefined : 'part'}><button className="cover two grow text-left" onClick={() => open(r.id)}><span>{result(r)}</span>{why(r)}<small>{[r.model ?? (isList(r) && listName), r.key?.name ?? 'Unknown key'].filter(Boolean).join(' · ')}</small></button>{f ? run(f) : rest(r)}
        <span className="two justify-items-end num"><time>{startedAt(r.started_at, zone)}</time><small>{r.status === 'running' ? lasts(r) : costOf(r)}</small></span></li>)}</ul> :
      <div className="table-scroll"><table className="data-table requests-table" aria-label="Requests"><Head columns={columns} sort={sort ?? '-started'} change={order} />
        <tbody>{lines.map(({ r, f }) => <tr key={r.id} className={f ? undefined : 'part'} onClick={() => open(r.id)}>
          <th scope="row"><button className="row-link">{startedAt(r.started_at, zone)}</button></th><td><span className="two">{result(r)}{why(r)}{f ? run(f) : rest(r)}</span></td>
          <td><span className="two">{r.model ? <span>{r.model}</span> : (isList(r) || r.reason === 'model_unreadable') && <span className="text-muted">{isList(r) ? listName : 'Not named'}</span>}{r.provider && <small>{r.provider}</small>}</span></td>
          <td>{all ? <span className="two"><span>{r.key?.name ?? <span className="text-muted">Unknown key</span>}</span>{who(r) && <small>{who(r)}</small>}</span> : r.project?.name}</td>
          <td>{r.cost_nusd === null ? <span className="text-muted">{costOf(r)}</span> : costOf(r)}</td><td><span className="lasts">{lasts(r)}{stop(r)}</span></td></tr>)}</tbody></table></div>}
      <Older pages={{ hasNextPage: !!next, isFetchingNextPage: reading, fetchNextPage: older }} shown={rows.length} label={latest ? 'Show older' : 'Show more'} /></>}</Loaded>}
    {!!waiting && <span role="status" className="sr-only">{plural(waiting, 'new request')}</span>}
    {opened && <RequestSheet id={opened} run={repeated} reason={query.reason} close={closeRequest}
      turn={at < 0 ? undefined : { newer: lines[at - 1]?.r.id, older: lines[at + 1]?.r.id, to: id => location.replace(over(id)) }} />}
  </section>
}
function Filters({ fields, query, go, period }: { fields: Field[]; query: Record<string, string>; go: (next: Record<string, string | undefined>) => void; period?: string }) {
  const { data: providers } = useGet<Provider[]>(fields.includes('provider') && 'providers')
  const names = { key: useGet<Named>(!!query.key && `keys/${query.key}`).data?.name, person: useGet<Named>(!!query.person && fields.includes('person') && `people/${query.person}`).data?.name, project: useGet<Named>(!!query.project && `projects/${query.project}`).data?.name }
  const from = { key: fromKeys, person: fromEverybody, project: fromProjects }
  const labels = { key: 'Key', person: 'Person', project: 'Project', model: 'Model', provider: 'Provider' }
  return <>
    <label className="field">Period<select value={period ?? ''} onChange={e => go({ period: e.target.value, day: undefined })}><option value="">Any</option>{Object.entries(periods).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
    {fields.map(f => <div className="field" key={f}>{labels[f]}{f === 'provider' ? <select aria-label="Provider" value={query.provider ?? ''} onChange={e => go({ provider: e.target.value })}><option value="">Any</option>{providers?.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select> :
      f === 'model' ? <Pick label="Model" value={query.model} none="Any" from={[{ path: () => 'models', shown: m => ({ id: m.id, name: m.id }) }]} choose={c => go({ model: c?.id })} /> :
      <Pick label={labels[f]} value={query[f] && (names[f] ?? query[f])} none="Any" from={[{ ...from[f], title: undefined }]} choose={c => go({ [f]: c?.id })} />}</div>)}
  </>
}
