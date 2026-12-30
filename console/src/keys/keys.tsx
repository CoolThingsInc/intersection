import { ChevronRight, FolderOpen, Plus } from 'lucide-react'
import { Fragment, useDeferredValue, useState } from 'react'
import { useGet, usePages, useSend } from '@/api/client'
import type { Key, Named, Provider, Section } from '@/api/types'
import { useControl } from '@/app/control'
import { to, type Route } from '@/app/route'
import { LimitCell } from '@/limits/limit'
import { limitText, money, percent, plural, spent } from '@/lib/words'
import { Avatar, Button, Empty, Loaded, SearchField, Status, Switch } from '@/ui'
import { only } from '@/providers/allowed'
import { Chip, Choose, FilterButton, Head, sectionAt, sortsOf, useView, type Column } from '@/ui/narrow'
import { Older } from '@/ui/older'
import { fromEverybody, fromProjects, Pick } from '@/ui/pick'
import { More, RightClick } from '@/ui/menu'
import { useCompact } from '@/ui/viewport'
import { CopyKey } from './copy'
import { KeyPage } from './key'
import { KeyItems, useMayChange } from './menu'
import { statusOf } from './status'

const states = { '': 'Any', ok: 'Working', limited: 'Limit reached', expired: 'Expired', off: 'Off', owner_blocked: 'Owner blocked or suspended' } as const
const groups = { '': 'No groups', owner: 'By owner', state: 'By status' }
const unused = { '': 'Any time', 7: 'Not for 7 days', 30: 'Not for 30 days', 90: 'Not for 90 days' }
export const limits: Record<string, string> = { '': 'Any', true: 'With a limit', false: 'Without a limit' }
export const OwnerMark = ({ kind, name }: { kind: 'person' | 'project'; name: string }) => kind === 'person' ? <Avatar name={name} /> : <span className="tile"><FolderOpen aria-hidden /></span>
export function KeySwitch({ of, off }: { of: Key; off: boolean }) {
  const { id, name, enabled, running, state } = of
  const { ask, say } = useControl()
  const send = useSend()
  const stopped = state === 'expired' || state === 'owner_blocked' || state === 'owner_suspended' || state === 'project_expired'
  return <Switch checked={send.isPending ? !enabled : enabled} disabled={off || send.isPending || stopped} aria-label={`Use ${name}`} onClick={e => e.stopPropagation()}
    onCheckedChange={on => { if (!on && running) ask({ kind: 'turnOff', of }); else send.mutate({ method: 'PATCH', path: `keys/${id}`, body: { enabled: on } }, { onSuccess: () => say({ text: on ? `${name} works again` : `${name} is off: its requests are refused` }), onError: e => say({ text: e.message, failed: true }) }) }} />
}
const pageOf = ({ kind, id }: { kind: 'person' | 'project'; id: string }) => `#${kind === 'person' ? 'people' : 'projects'}/${id}`
// What the rows below it have in common. `span`: how many columns the table has, none in a list on a phone.
export function SectionHead({ of: s, title, unit, many, span }: { of: Section; title?: string; unit: string; many?: string; span?: number }) {
  const owner = s.kind === 'person' || s.kind === 'project' ? { kind: s.kind, id: s.id } : undefined
  const text = <span className="section">{owner ? <><OwnerMark kind={owner.kind} name={s.name} /><a className="link" href={pageOf(owner)}>{s.name}</a></> : <strong>{title ?? s.name}</strong>}<small className="num">{plural(s.rows, unit, many)} · {money(s.cost_nusd)} this month</small></span>
  return span ? <tr className="section-row"><th colSpan={span} scope="rowgroup">{text}</th></tr> : <li className="section-row">{text}</li>
}
export function KeysPage({ route }: { route: Route }) {
  const id = route.rest[0]
  return id ? <KeyPage key={id} id={id} /> : <Keys route={route} />
}
function Keys({ route: { query: asked } }: { route: Route }) {
  const compact = useCompact()
  const { zone, may, ask, state: { me, ask: whom } } = useControl()
  const mayChange = useMayChange()
  const all = may('see_all')
  const [text, setText] = useState('')
  const search = useDeferredValue(text.trim())
  const [{ sort, group: chosen }, see] = useView('keys'), group = all ? chosen : undefined
  const { person, project, provider, unused_days, has_limit } = asked, state = asked.state && asked.state in states ? asked.state : undefined
  const pages = usePages<Key>('keys', { search, state, person, project, provider, unused_days, has_limit, sort, group }, 30_000)
  const { data: providers } = useGet<Provider[]>(all && 'providers')
  const names = { person: useGet<Named>(!!person && all && `people/${person}`).data?.name, project: useGet<Named>(!!project && `projects/${project}`).data?.name }
  const go = (next: Record<string, string | undefined>) => location.replace(to('keys', { ...asked, ...next }))
  const chips = Object.entries({ state: state && states[state as 'ok'], person: person && (names.person ?? person), project: project && (names.project ?? project), provider: provider && `May use ${providers?.find(p => p.id === provider)?.name ?? provider}`,
    unused_days: unused_days && `Not used for ${unused_days} days`, has_limit: has_limit && limits[has_limit] }).flatMap(([field, name]) => name ? [{ field, name }] : [])
  const narrowed = !!(search || chips.length)
  // Under the name of an owner nobody needs it in every row again.
  const whose = all && group !== 'owner'
  const columns: Column[] = [{ name: 'Key', sort: 'name' }, ...whose ? [{ name: 'Belongs to', sort: 'owner' }] : [], { name: 'This month', sort: 'spent', most: true }, { name: 'Limit', sort: 'limit', most: true }, { name: 'Status', sort: 'used', most: true }, { name: 'On' }, { name: '' }]
  const make = all ? may('manage_all') && <Button onClick={() => ask({ kind: 'newKey' })}><Plus />New key</Button> : may('manage_own') && <Button onClick={() => ask({ kind: 'connectMe' })}>Connect a computer</Button>
  const another = !all && may('manage_own') && !!pages.items?.length && <Button variant="outline" onClick={() => ask({ kind: 'newKey' })}>New key</Button>
  const about = ({ name, owner, devices, models }: Key) => [compact && owner.name !== name && whose && owner.name, devices.length === 1 ? devices[0].name : devices.length ? plural(devices.length, 'device') : 'Not connected', only(models)].filter(Boolean).join(' · ')
  const status = (k: Key) => { const { text, tone, small } = statusOf(k, zone); return <span className="two"><span><Status tone={tone}>{text}</Status></span>{small && <small className="under-status">{small}</small>}</span> }
  return <section>
    <header className="page-head"><h1>{all ? 'Keys' : 'My keys'}</h1>{another}{make}</header>
    {all && <div className="bar list-bar"><SearchField label="Key, owner or device" value={text} onChange={setText} />
      <FilterButton label="Filter keys" on={!!chips.length}>
        {compact && <Choose label="Sort" options={sortsOf(columns)} value={sort} choose={next => see({ sort: next })} />}
        <Choose label="Status" options={states} value={state} choose={next => go({ state: next })} />
        <div className="field">Project<Pick label="Project" value={project && (names.project ?? project)} none="Any" from={[{ ...fromProjects, title: undefined }]} choose={c => go({ project: c?.id, person: undefined })} /></div>
        <div className="field">Person<Pick label="Person" value={person && (names.person ?? person)} none="Any" from={[{ ...fromEverybody }]} choose={c => go({ person: c?.id, project: undefined })} /></div>
        <Choose label="May use" options={{ '': 'Any provider', ...Object.fromEntries(providers?.map(p => [p.id, p.name]) ?? []) }} value={provider} choose={next => go({ provider: next })} />
        <Choose label="Used" options={unused} value={unused_days} choose={next => go({ unused_days: next })} />
        <Choose label="Limit" options={limits} value={has_limit} choose={next => go({ has_limit: next })} />
      </FilterButton>
      <select aria-label="Group" value={group ?? ''} onChange={e => see({ group: e.target.value })}>{Object.entries(groups).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></div>}
    {!!chips.length && <div className="chips">{chips.map(c => <Chip key={c.field} name={c.name} clear={() => go({ [c.field]: undefined })} />)}</div>}
    <Loaded of={{ ...pages, data: pages.items } as never} rows={6}>{(keys: Key[]) => !keys.length ? narrowed ? <Empty action={<Button variant="ghost" onClick={() => { setText(''); location.replace('#keys') }}>Clear filters</Button>}>No matching keys.</Empty> :
      <Empty action={make}>{all ? 'No keys yet.' : may('manage_own') ? `No keys yet, ${me.name.split(' ')[0]}.` : `No keys yet. Ask ${whom.join(' or ')} for one.`}</Empty> : <>
      {compact ? <ul className="rows list">{keys.map((k, i) => { const held = k.nearest?.limit, head = sectionAt(pages.sections, i); return <Fragment key={k.id}>{head && <SectionHead of={head} title={states[head.id as 'ok']} unit="key" />}<RightClick content={kit => <KeyItems of={k} kit={kit} />}><li>
        {whose && <OwnerMark {...k.owner} />}<a className="cover two grow" href={`#keys/${k.id}`}><strong>{k.name}</strong><small><Status tone={statusOf(k, zone).tone}>{statusOf(k, zone).text}</Status></small><small className="wrap">{[about(k), held && `${percent(held)}% of ${limitText(held)}`, k.nearest?.owner.kind === 'key' && k.limits.length > 1 && `and ${k.limits.length - 1} more`].filter(Boolean).join(' · ')}</small></a>
        <KeySwitch of={k} off={!mayChange(k)} /><More label={`Actions for ${k.name}`} content={kit => <KeyItems of={k} kit={kit} />} /></li></RightClick></Fragment> })}</ul> :
      <div className="table-scroll"><table className="data-table keys-table" data-all={whose || undefined} aria-label="Keys"><Head columns={columns} sort={sort} change={next => see({ sort: next })} />
        <tbody>{keys.map((k, i) => { const { cost_nusd, subscription_nusd } = k.month, head = sectionAt(pages.sections, i); return <Fragment key={k.id}>{head && <SectionHead of={head} title={states[head.id as 'ok']} unit="key" span={columns.length} />}<RightClick content={kit => <KeyItems of={k} kit={kit} />}><tr onClick={() => { location.hash = `keys/${k.id}` }}>
          <th scope="row"><a className="two" href={`#keys/${k.id}`} onClick={e => e.stopPropagation()}><strong>{k.name}</strong><small className="wrap">{about(k)}</small></a></th>
          {whose && <td><a className="cell-link" href={pageOf(k.owner)} onClick={e => e.stopPropagation()}><OwnerMark {...k.owner} /><span className="two"><span>{k.owner.name}</span><small>{k.owner.kind === 'person' ? 'Person' : 'Project'}</small></span><ChevronRight aria-hidden /></a></td>}
          <td><span className="two"><span>{spent(k.month) ?? 'Unknown'}</span>{!!cost_nusd && subscription_nusd === cost_nusd && <small>on subscription</small>}</span></td>
          <td><LimitCell of={k.nearest?.owner ?? { kind: 'key', id: k.id, name: k.name }} limit={k.nearest?.limit} own={(!k.nearest || k.nearest.owner.kind === 'key') && mayChange(k, true)} whose={k.nearest && k.nearest.owner.kind !== 'key' ? k.nearest.owner.name : undefined} more={k.nearest?.owner.kind === 'key' ? k.limits.length - 1 : 0} /></td><td>{status(k)}</td>
          <td><KeySwitch of={k} off={!mayChange(k)} /></td><td onClick={e => e.stopPropagation()}><span className="flex justify-end"><CopyKey of={k} /><More label={`Actions for ${k.name}`} content={kit => <KeyItems of={k} kit={kit} />} /></span></td></tr></RightClick></Fragment> })}</tbody></table></div>}
      <Older pages={pages} shown={keys.length} total={pages.total} /></>}</Loaded>
  </section>
}
