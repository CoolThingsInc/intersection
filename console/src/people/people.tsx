import { Ban, CircleCheck, Gauge, KeyRound, List, Plus, UserCheck, UserX } from 'lucide-react'
import { Fragment, useDeferredValue, useState } from 'react'
import { useGet, usePages, useSend } from '@/api/client'
import { roles, type Invite, type Named, type Page, type Person, type Role, type Section } from '@/api/types'
import { useControl, useMenuSend } from '@/app/control'
import { to, type Route } from '@/app/route'
import { LimitCell, LimitLabel, LimitTexts } from '@/limits/limit'
import { AccessRows } from '@/providers/access'
import { limits, SectionHead } from '@/keys/keys'
import { cutOff } from '@/keys/status'
import { ago, sentence, until } from '@/lib/time'
import { count, fullest, listed, plural, roleAbout, roleNames, spent } from '@/lib/words'
import { KeyRows } from '@/projects/projects'
import { Avatar, Button, Empty, Input, Loaded, SearchField, Snippet, Status } from '@/ui'
import { PageHead } from '@/ui/back'
import { Group } from '@/ui/group'
import { ActionItems, More, RightClick, type Kit } from '@/ui/menu'
import { Ask, Modal } from '@/ui/modal'
import { Chip, Choose, FilterButton, Head, sectionAt, sortsOf, useView, type Column } from '@/ui/narrow'
import { Older } from '@/ui/older'
import { useCompact } from '@/ui/viewport'

const stateOf = (p: Person) => !p.active ? <Status tone="warning">Suspended</Status> : p.blocked && <Status tone="warning">Keys blocked</Status>
// Admins change everybody but owners.
function useMayChange() {
  const { may } = useControl()
  return (p: Person) => may('manage_people') && (p.role !== 'owner' || may('manage_settings'))
}
function Items({ of: p, kit }: { of: Person; kit: Kit }) {
  const { may, ask, say, state: { me } } = useControl()
  const send = useMenuSend()
  const change = useMayChange()(p)
  const set = (body: object, text: string) => () => send.mutate({ method: 'PATCH', path: `people/${p.id}`, body }, () => say({ text }))
  return <ActionItems kit={kit} actions={[
    { label: 'Requests', icon: List, href: to('requests', { person: p.id }) },
    may('manage_all') && p.active && { label: 'New key', icon: KeyRound, run: () => ask({ kind: 'newKey', owner: { kind: 'person', id: p.id, name: p.name } }) },
    may('manage_all') && { label: 'Set limit', icon: Gauge, run: () => ask({ kind: 'limit', of: { kind: 'person', id: p.id, name: p.name } }) },
    change && !p.active && { label: 'Restore', icon: UserCheck, run: set({ active: true }, `${p.name} may come back`) },
    change && p.active && p.blocked && { label: 'Unblock keys', icon: CircleCheck, run: set({ blocked: false }, `Keys of ${p.name} work again`) },
    change && p.active && !p.blocked && { label: 'Block keys', icon: Ban, danger: true, run: () => ask({ kind: 'blockPerson', of: p }) },
    change && p.active && p.id !== me.id && { label: 'Suspend', icon: UserX, danger: true, run: () => ask({ kind: 'suspend', of: p }) },
  ]} />
}
export function PeoplePage({ route }: { route: Route }) { const [id] = route.rest; return id ? <PersonPage key={id} id={id} /> : <People route={route} /> }
const columns: Column[] = [{ name: 'Person', sort: 'name' }, { name: 'Role', sort: 'role' }, { name: 'This month', sort: 'spent', most: true }, { name: 'Limit', sort: 'limit', most: true }, { name: 'Last here', sort: 'seen', most: true }, { name: '' }]
const groups = { '': 'No groups', role: 'By role' }
const unseen = { '': 'Any time', 7: 'Not for 7 days', 30: 'Not for 30 days', 90: 'Not for 90 days' }
function People({ route: { query: asked } }: { route: Route }) {
  const { may, ask } = useControl(), compact = useCompact()
  const [{ sort, group }, see] = useView('people')
  const { role, unseen_days, has_limit } = asked, narrow = { role, unseen_days, has_limit, sort, group }
  const go = (next: Record<string, string | undefined>) => location.replace(to('people', { ...asked, ...next }))
  const chips = Object.entries({ role: role && (roleNames[role as Role] ?? role), unseen_days: unseen_days && `Not here for ${unseen_days} days`, has_limit: has_limit && limits[has_limit] }).flatMap(([field, name]) => name ? [{ field, name }] : [])
  const [text, setText] = useState(''), [opened, open] = useState(false)
  const search = useDeferredValue(text.trim())
  // Whoever left stays in the history, but not between those who are here. The search finds both.
  const pages = usePages<Person>('people', { ...search ? { search } : { active: 'true' }, ...narrow }, 30_000)
  const { data: invites } = useGet<Invite[]>(may('manage_people') && 'invites')
  const gone = useGet<Page<Person>>('people?active=false&limit=1', { every: 30_000 }).data?.total ?? 0
  return <section>
    <header className="page-head"><h1>People</h1>{may('manage_people') && <Button onClick={() => ask({ kind: 'invite' })}><Plus />Invite</Button>}</header>
    {!!invites?.length && !search && !chips.length && <Invites list={invites} />}
    <div className="bar list-bar"><SearchField label="Name, email or group" value={text} onChange={setText} />
      <FilterButton label="Filter people" on={!!chips.length}>
        {compact && <Choose label="Sort" options={sortsOf(columns)} value={sort} choose={next => see({ sort: next })} />}
        <Choose label="Role" options={{ '': 'Any', ...roleNames }} value={role} choose={next => go({ role: next })} />
        <Choose label="Last here" options={unseen} value={unseen_days} choose={next => go({ unseen_days: next })} />
        <Choose label="Limit" options={limits} value={has_limit} choose={next => go({ has_limit: next })} />
      </FilterButton>
      <select aria-label="Group" value={group ?? ''} onChange={e => see({ group: e.target.value })}>{Object.entries(groups).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></div>
    {!!chips.length && <div className="chips">{chips.map(c => <Chip key={c.field} name={c.name} clear={() => go({ [c.field]: undefined })} />)}</div>}
    <Loaded of={{ ...pages, data: pages.items } as never} rows={5}>{(list: Person[]) => !list.length ? <Empty action={<Button variant="ghost" onClick={() => { setText(''); location.replace('#people') }}>Clear filters</Button>}>No matching people.</Empty> : <>
      <Rows list={list} sections={pages.sections} sort={sort} change={next => see({ sort: next })} /><Older pages={pages} shown={list.length} total={pages.total} />
      {!search && !chips.length && !!gone && <details className="gone" open={opened} onToggle={e => open(e.currentTarget.open)}><summary>{count(gone)} suspended</summary>{opened && <Gone />}</details>}</>}</Loaded>
  </section>
}
function Gone() {
  const pages = usePages<Person>('people', { active: 'false' }, 30_000)
  return <Loaded of={{ ...pages, data: pages.items } as never} rows={2}>{(list: Person[]) => <><Rows list={list} gone /><Older pages={pages} shown={list.length} total={pages.total} /></>}</Loaded>
}
// `gone`: the line above says that all of these are suspended.
function Rows({ list, gone, sections, sort, change = () => {} }: { list: Person[]; gone?: boolean; sections?: Section[]; sort?: string; change?: (sort: string) => void }) {
  const compact = useCompact()
  const { zone } = useControl()
  const role = (p: Person) => !gone && stateOf(p) || roleNames[p.role]
  const head = (i: number, span?: number) => { const s = sectionAt(sections, i); return s && <SectionHead of={s} title={roleNames[s.id as Role]} unit="person" many="people" span={span} /> }
  return compact ? <ul className="rows list">{list.map((p, i) => <Fragment key={p.id}>{head(i)}<RightClick content={kit => <Items of={p} kit={kit} />}><li><Avatar name={p.name} />
    <a className="cover two grow" href={`#people/${p.id}`}><strong>{p.name}</strong><small>{role(p)}</small></a><span className="num">{spent(p.month) ?? 'Unknown'}</span><More label={`Actions for ${p.name}`} content={kit => <Items of={p} kit={kit} />} /></li></RightClick></Fragment>)}</ul> :
    <div className="table-scroll"><table className="data-table people-table" aria-label={gone ? 'Suspended people' : 'People'}><Head columns={gone ? columns.map(({ name }) => ({ name })) : columns} sort={sort} change={change} />
      <tbody>{list.map((p, i) => <Fragment key={p.id}>{head(i, columns.length)}<RightClick content={kit => <Items of={p} kit={kit} />}><tr onClick={() => { location.hash = `people/${p.id}` }}>
        <th scope="row"><span className="named"><Avatar name={p.name} /><a className="two" href={`#people/${p.id}`} onClick={e => e.stopPropagation()}><strong>{p.name}</strong><small>{p.email}</small></a></span></th>
        <td>{role(p)}</td><td>{spent(p.month) ?? 'Unknown'}</td><td><LimitCell of={{ kind: 'person', id: p.id, name: p.name }} limit={fullest(p.limits)} /></td>
        <td>{p.last_seen_at ? sentence(ago(p.last_seen_at, zone)) : <span className="text-muted">Never</span>}</td><td onClick={e => e.stopPropagation()}><More label={`Actions for ${p.name}`} content={kit => <Items of={p} kit={kit} />} /></td></tr></RightClick></Fragment>)}</tbody></table></div>
}
function Invites({ list }: { list: Invite[] }) {
  const { zone, say } = useControl()
  const send = useSend()
  return <Group title="Invited">{list.map(i => <li key={i.id}><span className="two grow"><strong>{i.email}</strong><small>{roleNames[i.role]}, invited by {i.created_by}, until {until(i.expires_at, zone)}</small></span>
    <Button variant="outline" disabled={send.isPending} onClick={() => void send.mutateAsync({ method: 'DELETE', path: `invites/${i.id}` }).then(() => say({ text: `The link for ${i.email} does not work any more` }), (e: Error) => say({ text: e.message, failed: true }))}>Withdraw</Button></li>)}</Group>
}
function PersonPage({ id }: { id: string }) {
  const person = useGet<Person>(`people/${id}`, { every: 30_000 })
  return <section className="narrow"><Loaded of={person} rows={6}>{p => <One of={p} />}</Loaded></section>
}
function RoleSelect({ of: p }: { of: Person }) {
  const { may, say, state: { me } } = useControl()
  const send = useSend()
  const change = useMayChange()(p)
  if (!change || p.role_from) return <span>{roleNames[p.role]}</span>
  return <select className="role-select" aria-label="Role" value={send.isPending ? (send.variables.body as { role: Role }).role : p.role} disabled={send.isPending || p.id === me.id}
    onChange={e => send.mutate({ method: 'PATCH', path: `people/${p.id}`, body: { role: e.target.value } }, { onError: e => say({ text: e.message, failed: true }) })}>
    {roles.filter(r => r !== 'owner' || may('manage_settings')).map(r => <option key={r} value={r}>{roleNames[r]}</option>)}</select>
}
function One({ of: p }: { of: Person }) {
  const { zone, may, ask, state: { me } } = useControl()
  // Owners only, and one's own are on one's own page.
  const { data: ways } = useGet<Named[]>(may('manage_settings') && p.id !== me.id && !!p.connected.length && 'sign-in')
  const change = useMayChange()(p)
  const [leaving, remove] = useState<Named>()
  return <>
    <PageHead back="People" to="#people" title={p.name} about={<>{stateOf(p)}<small>{p.email}</small></>}><More label={`Actions for ${p.name}`} content={kit => <Items of={p} kit={kit} />} /></PageHead>
    <Group title="Access">
      <li><span className="two grow"><strong>Role</strong><small className="wrap">{p.role_from ? `From the group ${p.role_from.group} in ${p.role_from.sign_in}` : roleAbout[p.role]}</small></span><RoleSelect of={p} /></li>
      {!!p.groups.length && <li><strong className="grow">Groups</strong><span className="text-right">{listed.format(p.groups)}</span></li>}
      {ways?.filter(s => p.connected.includes(s.id)).map(s => <li key={s.id}><strong className="grow">Signs in with {s.name}</strong><Button variant="outline" onClick={() => remove(s)}>Remove</Button></li>)}
      <li><strong className="grow">Last here</strong><span>{p.last_seen_at ? sentence(ago(p.last_seen_at, zone)) : 'Never'}</span></li>
    </Group>
    <Group title="Use">
      <li><strong className="grow">This month</strong><a className="link num" href={to('usage', { person: p.id, by: 'model' })}>{spent(p.month) ?? 'Unknown'}</a></li>
      <li><strong className="grow">Requests</strong><a className="link num" href={to('requests', { person: p.id })}>{count(p.month.requests)}</a></li>
      <li><LimitLabel limits={p.limits} /><LimitTexts limits={p.limits} />{may('manage_all') && <Button variant="outline" onClick={() => ask({ kind: 'limit', of: { kind: 'person', id: p.id, name: p.name } })}>Change</Button>}</li>
      <AccessRows of={{ kind: 'person', id: p.id, name: p.name }} rule={p.access} note="As for every member" change={change} />
    </Group>
    <Group title="Keys" action={may('manage_all') && p.active && <Button variant="outline" onClick={() => ask({ kind: 'newKey', owner: { kind: 'person', id: p.id, name: p.name } })}><Plus />New key</Button>}><KeyRows kind="person" id={p.id} /></Group>
    {leaving && <RemoveWay of={p} way={leaving} close={() => remove(undefined)} />}
  </>
}
function RemoveWay({ of: p, way, close }: { of: Person; way: Named; close: () => void }) {
  const { say } = useControl()
  const send = useSend()
  return <Ask title={`Remove ${way.name} from ${p.name}?`} button="Remove" danger busy={send.isPending} error={send.error} close={close} submit={() => send.mutate({ method: 'DELETE', path: `people/${p.id}/sign-in/${encodeURIComponent(way.id)}` }, { onSuccess: () => { close(); say({ text: `${way.name} is removed from ${p.name}` }) } })}>
    <p>{p.name} is signed out everywhere and has to sign in another way. Their keys keep working.</p></Ask>
}
export function InviteDialog({ close }: { close: () => void }) {
  const { may } = useControl()
  const send = useSend<{ invite: Invite; url: string }>()
  const [email, setEmail] = useState(''), [role, setRole] = useState<Role>('member')
  const [held, hold] = useState(true)
  if (send.data) return <Modal title={`Send this link to ${send.data.invite.email}`} hold={held} close={close}>
    <Snippet value={send.data.url} label="Copy link" onCopied={() => hold(false)} /><p className="mt-3 text-muted">It works once, for seven days, and is not shown again.</p>
    <div className="actions"><Button onClick={close}>Done</Button></div></Modal>
  return <Ask title="Invite a person" button="Make a link" ready={/^\S+@\S+\.\S+$/.test(email.trim())} busy={send.isPending} error={send.error} close={close} submit={() => send.mutate({ method: 'POST', path: 'invites', body: { email: email.trim(), role } })}>
    <label className="field">Email<Input type="email" value={email} autoComplete="off" onChange={e => setEmail(e.target.value)} /></label>
    <label className="field">Role<select value={role} onChange={e => setRole(e.target.value as Role)}>{roles.filter(r => r !== 'owner' || may('manage_settings')).map(r => <option key={r} value={r}>{roleNames[r]}</option>)}</select><small>{roleAbout[role]}</small></label>
  </Ask>
}
type Props = { of: Person; close: () => void }
export function BlockPerson({ of: { id, name, keys, running }, close }: Props) {
  const { say } = useControl()
  const send = useSend(), undo = useSend()
  return <Ask title={`Block keys of ${name}?`} button="Block" danger busy={send.isPending} error={send.error} close={close}
    submit={() => send.mutate({ method: 'PATCH', path: `people/${id}`, body: { blocked: true } }, { onSuccess: () => { close(); say({ text: `Keys of ${name} are blocked`, undo: () => undo.mutate({ method: 'PATCH', path: `people/${id}`, body: { blocked: false } }) }) } })}>
    <p>{[keys && `${plural(keys, 'key')} ${keys === 1 ? 'stops' : 'stop'} at once.`, cutOff(running), `${name} can still sign in here.`].filter(Boolean).join(' ')}</p></Ask>
}
export function Suspend({ of: { id, name, keys, running }, close }: Props) {
  const { say } = useControl()
  const send = useSend()
  return <Ask title={`Suspend ${name}?`} button="Suspend" danger busy={send.isPending} error={send.error} close={close} submit={() => send.mutate({ method: 'PATCH', path: `people/${id}`, body: { active: false } }, { onSuccess: () => { close(); say({ text: `${name} is suspended` }) } })}>
    <p>{[`${name} is signed out everywhere.`, keys && `${plural(keys, 'key')} ${keys === 1 ? 'stops' : 'stop'} at once.`, cutOff(running), 'Keys of projects keep working.'].filter(Boolean).join(' ')}</p></Ask>
}
