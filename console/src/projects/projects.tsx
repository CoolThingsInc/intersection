import { Ban, ChevronRight, CircleCheck, CircleDollarSign, FolderGit2, Gauge, KeyRound, List, Pencil, Plus, Trash2, UsersRound, X } from 'lucide-react'
import { Fragment, useDeferredValue, useState } from 'react'
import { query, useGet, usePages, useSend } from '@/api/client'
import type { Key, Named, Page, Project, Usage } from '@/api/types'
import { useControl, useMenuSend, useSaved } from '@/app/control'
import { to, type Route } from '@/app/route'
import { fieldOf, LimitCell, LimitField, LimitLabel, LimitTexts } from '@/limits/limit'
import { AccessRows } from '@/providers/access'
import { Ending, ExpiryItems } from '@/keys/menu'
import { cutOff, endOf, statusOf } from '@/keys/status'
import { ago, rangeOf, until } from '@/lib/time'
import { count, fullest, limitFrom, limitText, listed, money, plural, program, spent } from '@/lib/words'
import { Avatar, Button, CopyButton, Empty, IconButton, Input, Loaded, SearchField, Status, Switch, TerminalLine } from '@/ui'
import { PageHead } from '@/ui/back'
import { Group } from '@/ui/group'
import { ActionItems, Menu, More, RightClick, type Kit } from '@/ui/menu'
import { Ask, Modal } from '@/ui/modal'
import { Chip, Choose, FilterButton, Head, sectionAt, sortsOf, useView, type Column } from '@/ui/narrow'
import { Older } from '@/ui/older'
import { fromEverybody, fromPeople, Pick } from '@/ui/pick'
import { useCompact } from '@/ui/viewport'
import { limits, OwnerMark, SectionHead } from '@/keys/keys'

const endingOf = (p: Project) => ({ path: `projects/${p.id}`, name: p.name, expires_at: p.expires_at, never: 'has no end date' })
// Why nothing works for it.
function Stopped({ of: p }: { of: Project }) {
  const { zone } = useControl(), text = p.blocked ? 'Blocked' : endOf(p, zone).ended
  return text && <Status tone="warning">{text}</Status>
}
function Items({ of: p, kit }: { of: Project; kit: Kit }) {
  const { may, ask, say } = useControl()
  const send = useMenuSend()
  const change = may('manage_all')
  return <ActionItems kit={kit} actions={[
    { label: 'Requests', icon: List, href: to('requests', { project: p.id }) },
    change && { label: 'New key', icon: KeyRound, run: () => ask({ kind: 'newKey', owner: { kind: 'project', id: p.id, name: p.name } }) },
    change && { label: 'Set limit', icon: Gauge, run: () => ask({ kind: 'limit', of: { kind: 'project', id: p.id, name: p.name } }) },
    change && { label: 'Who pays', icon: CircleDollarSign, run: () => ask({ kind: 'payer', of: p }) },
    change && { label: 'Members', icon: UsersRound, run: () => ask({ kind: 'members', of: p }) },
    { label: 'Connect a repository', icon: FolderGit2, run: () => ask({ kind: 'repository', of: p }) },
    change && { label: 'Rename', icon: Pencil, run: () => ask({ kind: 'renameProject', of: p }) },
    change && p.blocked && { label: 'Unblock', icon: CircleCheck, run: () => send.mutate({ method: 'PATCH', path: `projects/${p.id}`, body: { blocked: false } }, () => say({ text: `${p.name} works again` })) },
    change && !p.blocked && { label: 'Block', icon: Ban, danger: true, run: () => ask({ kind: 'blockProject', of: p }) },
    change && { label: 'Delete', icon: Trash2, danger: true, run: () => ask({ kind: 'deleteProject', of: p }) },
  ]}>{change && <><kit.Separator /><Ending of={endingOf(p)} kit={kit} label="Ends" /></>}</ActionItems>
}
export function ProjectsPage({ route }: { route: Route }) { const [id] = route.rest; return id ? <ProjectPage key={id} id={id} /> : <Projects route={route} /> }
const states = { '': 'Any', ok: 'Working', limited: 'Limit reached', ended: 'Ended', blocked: 'Blocked' } as const
const groups = { '': 'No groups', state: 'By status', open_to: 'By who may use it' }
const heads: Record<string, string> = { ...states, everybody: 'Open to everybody', chosen: 'Open to chosen people' }
function Projects({ route: { query: asked } }: { route: Route }) {
  const compact = useCompact()
  const { may, ask, zone } = useControl()
  const [text, setText] = useState('')
  const search = useDeferredValue(text.trim())
  const [{ sort, group }, see] = useView('projects')
  const { state, person, has_limit } = asked, all = may('see_all')
  const pages = usePages<Project>('projects', { search, state, person, has_limit, sort, group }, 30_000)
  const go = (next: Record<string, string | undefined>) => location.replace(to('projects', { ...asked, ...next }))
  const chips = [state && { field: 'state', name: heads[state] ?? state }, person && { field: 'person', name: person, path: `people/${person}` }, has_limit && { field: 'has_limit', name: limits[has_limit] }].filter(c => !!c)
  const { data: chosen } = useGet<Named>(!!person && all && `people/${person}`)
  const columns: Column[] = [{ name: 'Project', sort: 'name' }, { name: all ? 'This month' : 'By me', sort: 'spent', most: true }, { name: 'Limit', sort: 'limit', most: true }, { name: 'Keys', sort: 'keys', most: true }, { name: 'Open to' }, { name: '' }]
  const make = may('manage_all') && <Button onClick={() => ask({ kind: 'newProject' })}><Plus />New project</Button>
  const people = (p: Project) => p.members ? plural(p.members.length, 'person', 'people') : 'Everybody'
  return <section>
    <header className="page-head"><h1>Projects</h1>{make}</header>
    <div className="bar list-bar"><SearchField label="Find a project" value={text} onChange={setText} />
      <FilterButton label="Filter projects" on={!!chips.length}>
        {compact && <Choose label="Sort" options={sortsOf(columns)} value={sort} choose={next => see({ sort: next })} />}
        <Choose label="Status" options={states} value={state} choose={next => go({ state: next })} />
        {all && <div className="field">Person who may use it<Pick label="Person who may use it" value={person && (chosen?.name ?? person)} none="Any" from={[{ ...fromEverybody }]} choose={c => go({ person: c?.id })} /></div>}
        <Choose label="Limit" options={limits} value={has_limit} choose={next => go({ has_limit: next })} />
      </FilterButton>
      <select aria-label="Group" value={group ?? ''} onChange={e => see({ group: e.target.value })}>{Object.entries(groups).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></div>
    {!!chips.length && <div className="chips">{chips.map(c => <Chip key={c.field} name={c.name} path={all && c.path} clear={() => go({ [c.field]: undefined })} />)}</div>}
    <Loaded of={{ ...pages, data: pages.items } as never} rows={5}>{(list: Project[]) => !list.length ? search || chips.length ? <Empty action={<Button variant="ghost" onClick={() => { setText(''); location.replace('#projects') }}>Clear filters</Button>}>No matching projects.</Empty> :
      <Empty action={make}>{may('see_all') ? 'A project is what the money goes to: a product, a customer, a study.' : 'No project is open to you.'}</Empty> : <>
      {compact ? <ul className="rows list">{list.map((p, i) => { const held = fullest(p.limits), head = sectionAt(pages.sections, i); return <Fragment key={p.id}>{head && <SectionHead of={head} title={heads[head.id]} unit="project" />}<RightClick content={kit => <Items of={p} kit={kit} />}><li><OwnerMark kind="project" name={p.name} />
        <a className="cover two grow" href={`#projects/${p.id}`}><strong>{p.name}</strong><small>{p.blocked || endOf(p, zone).ended ? <Stopped of={p} /> : held ? `${held.unit === 'nusd' ? money(held.used, true) : count(held.used)} of ${limitText(held)}` : plural(p.keys, 'key')}</small></a><span className="num">{spent(p.month) ?? 'Unknown'}</span><More label={`Actions for ${p.name}`} content={kit => <Items of={p} kit={kit} />} /></li></RightClick></Fragment> })}</ul> :
      <div className="table-scroll"><table className="data-table projects-table" aria-label="Projects"><Head columns={columns} sort={sort} change={next => see({ sort: next })} />
        <tbody>{list.map((p, i) => { const head = sectionAt(pages.sections, i); return <Fragment key={p.id}>{head && <SectionHead of={head} title={heads[head.id]} unit="project" span={columns.length} />}<RightClick content={kit => <Items of={p} kit={kit} />}><tr onClick={() => { location.hash = `projects/${p.id}` }}>
          <th scope="row"><span className="named"><OwnerMark kind="project" name={p.name} /><a className="two" href={`#projects/${p.id}`} onClick={e => e.stopPropagation()}><strong>{p.name}</strong>{p.blocked || endOf(p, zone).ended ? <small><Stopped of={p} /></small> : endOf(p, zone).small && <small>{endOf(p, zone).small}</small>}</a></span></th>
          <td>{spent(p.month) ?? 'Unknown'}</td><td><LimitCell of={{ kind: 'project', id: p.id, name: p.name }} limit={fullest(p.limits)} /></td><td>{all && p.keys ? <a className="cell-link num" href={to('keys', { project: p.id })} onClick={e => e.stopPropagation()}>{count(p.keys)}<ChevronRight aria-hidden /></a> : count(p.keys)}</td><td>{people(p)}</td>
          <td onClick={e => e.stopPropagation()}><More label={`Actions for ${p.name}`} content={kit => <Items of={p} kit={kit} />} /></td></tr></RightClick></Fragment> })}</tbody></table></div>}
      <Older pages={pages} shown={list.length} total={pages.total} /></>}</Loaded>
  </section>
}
function ProjectPage({ id }: { id: string }) {
  const project = useGet<Project>(`projects/${id}`, { every: 30_000 })
  return <section className="narrow"><Loaded of={project} rows={6}>{p => <One of={p} />}</Loaded></section>
}
// Keys of one owner: enough to see and open them, the rest is on the page of the key.
export function KeyRows({ kind, id }: { kind: 'person' | 'project'; id: string }) {
  const { zone } = useControl()
  const { data } = useGet<Page<Key>>(`keys${query({ [kind]: id, limit: 10 })}`, { every: 30_000 })
  if (!data) return null
  return <>{data.items.map(k => { const { text, tone, small } = statusOf(k, zone); return <li key={k.id} className="opens"><a className="cover two grow" href={`#keys/${k.id}`}><strong>{k.name}</strong><small><Status tone={tone}>{text}{small && `, ${small}`}</Status></small></a><span className="num">{money(k.month.cost_nusd)}</span></li> })}
    {!data.items.length && <li className="text-muted">No keys.</li>}{!!data.next && <li><a className="link" href={to('keys', { [kind]: id })}>All {count(data.total ?? 0)} keys</a></li>}</>
}
function One({ of: p }: { of: Project }) {
  const { may, ask, say, zone, state: { me } } = useControl()
  const send = useSend()
  const change = may('manage_all'), all = may('see_all')
  const mine = p.members?.map(m => m.id === me.id ? 'You' : m.name)
  return <>
    <PageHead back="Projects" to="#projects" title={p.name} about={(p.blocked || endOf(p, zone).ended) && <Stopped of={p} />}><More label={`Actions for ${p.name}`} content={kit => <Items of={p} kit={kit} />} /></PageHead>
    <Group title="Use">
      <li><strong className="grow">{all ? 'This month' : 'By me this month'}</strong><a className="link num" href={to('usage', { project: p.id, by: 'model' })}>{spent(p.month) ?? 'Unknown'}</a></li>
      <li><strong className="grow">Requests</strong><a className="link num" href={to('requests', { project: p.id })}>{count(p.month.requests)}</a></li>
      <li><LimitLabel limits={p.limits} /><LimitTexts limits={p.limits} />{change && <Button variant="outline" onClick={() => ask({ kind: 'limit', of: { kind: 'project', id: p.id, name: p.name } })}>Change</Button>}</li>
      <li><span className="two grow"><strong>Who pays</strong><small className="wrap">When somebody works here with a key of their own</small></span><span>{p.pays_alone ? 'Only the project' : 'The project and the person, both in full'}</span>{change && <Button variant="outline" onClick={() => ask({ kind: 'payer', of: p })}>Change</Button>}</li>
      <li><strong className="grow">Ends</strong><span>{p.expires_at ? until(p.expires_at, zone) : 'Never'}</span>{change && <Menu trigger={<Button variant="outline">Change</Button>} content={kit => <ExpiryItems of={endingOf(p)} kit={kit} />} />}</li>
      <AccessRows of={{ kind: 'project', id: p.id, name: p.name }} rule={p.access} change={change} />
    </Group>
    <Group title="Who may use it">
      <li><span className="two grow"><strong>Open to</strong>{mine && <small className="wrap">{mine.length ? listed.format(mine) : 'Nobody with a key of their own'}</small>}</span>{!mine && <span>Everybody</span>}{change && <Button variant="outline" onClick={() => ask({ kind: 'members', of: p })}>Change</Button>}</li>
      <li><span className="two grow"><strong>Header</strong><small className="wrap">A request with it counts for this project</small></span><code>x-ix-project: {p.id}</code><CopyButton value={`x-ix-project: ${p.id}`} label="Copy" /></li>
    </Group>
    <Group title="Repositories" action={<Button variant="outline" onClick={() => ask({ kind: 'repository', of: p })}>Connect</Button>}>
      {p.repositories.map(r => <li key={r}><span className="grow truncate">{r}</span>{change && <IconButton label={`Disconnect ${r}`} disabled={send.isPending} onClick={() => send.mutate({ method: 'PATCH', path: `projects/${p.id}`, body: { repositories: p.repositories.filter(x => x !== r) } }, { onError: e => say({ text: e.message, failed: true }) })}><X /></IconButton>}</li>)}
      {!p.repositories.length && <li className="text-muted">Codex counts for this project by itself inside a connected repository.</li>}
    </Group>
    {all && <Group title="Keys" action={change && <Button variant="outline" onClick={() => ask({ kind: 'newKey', owner: { kind: 'project', id: p.id, name: p.name } })}><Plus />New key</Button>}><KeyRows kind="project" id={p.id} /></Group>}
  </>
}

type Props = { of: Project; close: () => void }
export function NewProject({ close }: { close: () => void }) {
  const { say } = useControl()
  const send = useSend<Project>()
  const [name, setName] = useState(''), [limit, setLimit] = useState(fieldOf('nusd')), money = limitFrom('nusd', limit)
  const [members, setMembers] = useState<Named[] | null>(null)
  return <Ask title="New project" button="Create" ready={!!name.trim() && money !== undefined} busy={send.isPending} error={send.error} close={close} submit={() => send.mutate({ method: 'POST', path: 'projects', body: { name: name.trim(), limits: money ? [money] : [], ...members && { members: members.map(m => m.id) } } }, { onSuccess: p => { close(); say({ text: `${p.name} is created`, open: `#projects/${p.id}` }) } })}>
    <label className="field">Name<Input value={name} maxLength={60} autoComplete="off" onChange={e => setName(e.target.value)} /></label>
    <LimitField unit="nusd" label="Limit" field={limit} change={setLimit} />
    <OpenTo value={members} change={setMembers} /></Ask>
}
// Whose own keys may name the project.
function OpenTo({ value, saved, change }: { value: Named[] | null; saved?: Named[] | null; change: (next: Named[] | null) => void }) {
  return <><label className="choice">Open to everybody<Switch checked={!value} onCheckedChange={on => change(on ? null : saved ?? [])} /></label>
    {value && <><Pick label="Add a person" ask="Add a person" from={[{ ...fromPeople, title: undefined }]} choose={c => { if (c && !value.some(m => m.id === c.id)) change([...value, c]) }} />
      {!!value.length && <ul className="panel rows">{value.map(m => <li key={m.id}><Avatar name={m.name} size="sm" /><span className="grow">{m.name}</span><IconButton label={`Remove ${m.name}`} onClick={() => change(value.filter(x => x !== m))}><X /></IconButton></li>)}</ul>}</>}</>
}
export function Payer({ of: { id, name, pays_alone, limits }, close }: Props) {
  const send = useSend(), done = useSaved(close)
  const [alone, choose] = useState(pays_alone), [field, setField] = useState(fieldOf('nusd'))
  // Nobody else's limit holds then, so there has to be one here.
  const missing = alone && !limits.some(l => l.unit === 'nusd'), money = missing ? limitFrom('nusd', field) : null
  const option = (to: boolean, text: string, about: string) => <label className="option"><input type="radio" name="payer" checked={alone === to} onChange={() => choose(to)} /><span className="two"><span>{text}</span><small className="wrap">{about}</small></span></label>
  return <Ask title={`Who pays for work in ${name}`} button="Save" ready={!missing || !!money} busy={send.isPending} error={send.error} close={close} submit={() => send.mutate({ method: 'PATCH', path: `projects/${id}`, body: { pays_alone: alone, ...money && { limits: [...limits, money] } } }, { onSuccess: done(alone ? `Only ${name} pays now` : `${name} and its people pay now`) })}>
    <div role="radiogroup" aria-label="Who pays" className="options">{option(false, 'The project and the person', 'It uses up the limits of both')}{option(true, 'Only the project', 'The limit of the person and of their key stays as it is')}</div>
    {missing && <LimitField unit="nusd" label={`Limit of ${name}`} field={field} change={setField} none="Needed" />}
  </Ask>
}
export function Members({ of: { id, name, members: saved }, close }: Props) {
  const send = useSend(), done = useSaved(close)
  const [members, setMembers] = useState<Named[] | null>(saved)
  return <Ask title={`Who may use ${name}`} button="Save" busy={send.isPending} error={send.error} close={close} submit={() => send.mutate({ method: 'PATCH', path: `projects/${id}`, body: { members: members && members.map(m => m.id) } }, { onSuccess: done(`Members of ${name} are saved`) })}>
    <OpenTo value={members} saved={saved} change={setMembers} />
  </Ask>
}
export function Repository({ of, close }: Props) {
  const { state: { public_url } } = useControl(), address = `${public_url}/connect/project/${of.id}`
  return <Modal title={`Connect a repository to ${of.name}`} close={close}>
    <p className="mb-3">Run inside the repository, on a connected computer:</p><TerminalLine unix={`curl -fsS ${address} | sh`} windows={`powershell -c "irm ${address}.ps1 | iex"`} />
    <div className="actions"><Button onClick={close}>Done</Button></div></Modal>
}
export function BlockProject({ of: { id, name, keys, running }, close }: Props) {
  const { say } = useControl()
  const send = useSend(), undo = useSend()
  return <Ask title={`Block ${name}?`} button="Block" danger busy={send.isPending} error={send.error} close={close}
    submit={() => send.mutate({ method: 'PATCH', path: `projects/${id}`, body: { blocked: true } }, { onSuccess: () => { close(); say({ text: `${name} is blocked`, undo: () => undo.mutate({ method: 'PATCH', path: `projects/${id}`, body: { blocked: false } }) }) } })}>
    <p>{[keys && `${plural(keys, 'key')} ${keys === 1 ? 'stops' : 'stop'} at once.`, cutOff(running), 'Requests that name it will be refused too.'].filter(Boolean).join(' ')}</p></Ask>
}
// Everything that stops with it is on screen before anybody says yes, and exactly that is deleted: with another number of keys the
// gateway refuses.
export function DeleteProject({ of: { id, name, running, repositories }, close }: Props) {
  const { say, zone } = useControl()
  const send = useSend()
  const keys = useGet<Page<Key>>(`keys${query({ project: id, sort: '-used', limit: 200 })}`), n = keys.data?.total ?? 0
  const { data: use } = useGet<Usage>(`usage${query({ ...rangeOf('30d', zone), group: 'person', project: id })}`)
  const others = use?.rows.flatMap(r => r.id && r.name ? [r.name] : []) ?? []
  const where = (k: Key) => k.devices.map(d => [d.name, ...d.tools.map(program)].join(', ')).join(' · ') || 'Not connected'
  return <Ask title={`Delete ${name}?`} button={n ? `Delete project and ${plural(n, 'key')}` : 'Delete project'} danger ready={!!keys.data} busy={send.isPending} error={send.error} close={close}
    submit={() => send.mutate({ method: 'DELETE', path: `projects/${id}${query({ keys: n || undefined })}` }, { onError: () => void keys.refetch(), onSuccess: () => { close(); say({ text: n ? `${name} and ${plural(n, 'key')} are deleted` : `${name} is deleted` }); if (location.hash.startsWith(`#projects/${id}`)) location.replace('#projects') } })}>
    <Loaded of={keys} rows={2}>{({ items }) => <>
      {!!n && <><p>{n === 1 ? 'This key stops' : 'These keys stop'} working at once and cannot be restored. {cutOff(running)}</p>
        <ul className="panel rows doomed" aria-label="Keys that will be deleted">{items.map(k => { const at = k.last_used_at, now = !!k.running || !!at && Date.now() - Date.parse(at) < 86_400_000; return <li key={k.id}><span className="two grow"><strong>{k.name}</strong><small className="wrap">{where(k)}</small></span><span className="two justify-items-end"><Status tone={now ? 'positive' : undefined}>{k.running ? `${k.running} running` : at ? `Used ${ago(at, zone)}` : 'Never used'}</Status><small className="num">{spent(k.month) ?? 'Unknown'} this month</small></span></li> })}
          {n > items.length && <li className="text-muted">and {count(n - items.length)} more</li>}</ul></>}
      <p>{[!!others.length && `${listed.format(others)} named this project with ${others.length === 1 ? 'a key' : 'keys'} of their own in the last 30 days. Such requests will be refused.`, !!repositories.length && `${listed.format(repositories)} will be disconnected.`, !others.length && 'Requests that name it will be refused.', 'Its usage stays.'].filter(Boolean).join(' ')}</p></>}</Loaded></Ask>
}
