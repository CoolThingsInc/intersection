import { Check, ChevronLeft, ChevronRight, CircleAlert, Plus, X } from 'lucide-react'
import { useState } from 'react'
import { useGet, useSend } from '@/api/client'
import { roles, type Named, type Role, type SignIn, type Token } from '@/api/types'
import { useControl } from '@/app/control'
import { ago } from '@/lib/time'
import { listed, originOf, orphaned, plural, roleNames } from '@/lib/words'
import { Button, IconButton, Input, Loaded, Loading, Notice, Outside, Segments, Snippet, Status, Submit, Switch } from '@/ui'
import { Group } from '@/ui/group'
import { Ask, Modal } from '@/ui/modal'
import { fromProjects, Pick } from '@/ui/pick'
import { byGroup, roleBy, rulesWith, type GroupRule } from './rules'
import { useSettings } from './settings'
import { Revoke } from './tokens'

// What stands in the address of each service. The rest of the way is the same for all of them.
const services: Record<string, string> = {
  Google: 'https://accounts.google.com', 'Microsoft Entra': 'https://login.microsoftonline.com/TENANT/v2.0', Okta: 'https://NAME.okta.com', Keycloak: 'https://HOST/realms/REALM', ZITADEL: 'https://NAME.zitadel.cloud',
  Authentik: 'https://HOST/application/o/APP/', Auth0: 'https://NAME.auth0.com/', Other: 'https://…',
}
const guides: Record<string, string> = { Google: 'google', 'Microsoft Entra': 'entra', Okta: 'okta', Keycloak: 'keycloak', ZITADEL: 'zitadel', Authentik: 'authentik' }
export function SignInSettings() {
  const { settings, save, busy, sent } = useSettings()
  const list = useGet<SignIn[]>('sign-in')
  const [adding, add] = useState(false)
  const status = (s: SignIn) => !s.last_test ? <Status tone="warning">Not tested</Status> : !s.last_test.ok ? <Status tone="danger">Test failed</Status> : s.enabled ? <Status tone="positive">On</Status> : <Status>Off</Status>
  const { zone } = useControl()
  const about = (s: SignIn) => s.people ? `${plural(s.people, 'person', 'people')}${s.last_sign_in_at ? `, last sign-in ${ago(s.last_sign_in_at, zone)}` : ''}` : s.domains.length ? `Only addresses at ${listed.format(s.domains)}` : 'Nobody has come in with it yet'
  return <Loaded of={settings} rows={5}>{s => <>
    <Group title="Single sign-on" action={<Button variant="outline" onClick={() => add(true)}><Plus />Add connection</Button>}>
      {list.data ? list.data.map(c => <li key={c.id} className="opens"><a className="cover two grow" href={`#settings/sign-in/${c.id}`}><strong>{c.name}</strong><small>{about(c)}</small></a>{status(c)}<ChevronRight className="text-dim" aria-hidden /></li>) : <li><Loading rows={1} /></li>}
      {list.data && !list.data.length && <li className="text-muted">Okta, Google, Microsoft Entra, Keycloak and anything else that speaks OpenID Connect.</li>}</Group>
    <Group title="Password"><li><span className="two grow"><strong>Sign in with a password</strong><small className="wrap">{s.passwords_locked ? 'Can be switched off after an owner has signed in through a connection' : s.passwords_left ? `${plural(s.passwords_left, 'person', 'people')} still ${s.passwords_left === 1 ? 'has' : 'have'} one` : 'Nobody has one'}</small></span>
      <Switch checked={sent?.passwords ?? s.passwords} disabled={busy || s.passwords_locked && s.passwords} aria-label="Sign in with a password" onCheckedChange={passwords => save({ passwords })} /></li></Group>
    <Directory />
    {adding && <AddConnection taken={list.data ?? []} close={() => add(false)} />}</>}</Loaded>
}
// SCIM: the directory adds, changes and suspends people by itself.
function Directory() {
  const { zone, state: { public_url } } = useControl()
  const { data: tokens } = useGet<Token[]>('tokens')
  const send = useSend<{ token: Token; secret: string }>()
  const [asking, ask] = useState<Token>(), [held, hold] = useState(true)
  const scim = tokens?.filter(t => t.scim) ?? []
  return <Group title="People from a directory" action={!!scim.length && <Button variant="outline" disabled={send.isPending} onClick={() => send.mutate({ method: 'POST', path: 'tokens', body: { name: `Directory ${scim.length + 1}`, role: 'admin', scim: true, expires_at: null } })}><Plus />Add</Button>}>
    {scim.map(t => <li key={t.id}><span className="two grow"><strong>{t.name}</strong><small>…{t.tail} · {t.last_used_at ? `last heard ${ago(t.last_used_at, zone)}` : 'not heard yet'} · by {t.created_by}</small>{t.orphaned && <small className="wrap text-warning">{t.created_by} {orphaned[t.orphaned]}. Replace it with a new one</small>}</span><Button variant="outline" onClick={() => ask(t)}>Disconnect</Button></li>)}
    {!scim.length && <li><span className="two grow"><strong>SCIM</strong><small className="wrap">Whoever leaves the directory is signed out and loses their keys at once</small></span><Button variant="outline" disabled={send.isPending} onClick={() => send.mutate({ method: 'POST', path: 'tokens', body: { name: 'Directory', role: 'admin', scim: true, expires_at: null } })}>Set up</Button></li>}
    {send.error && <li><Notice error={send.error} /></li>}
    {send.data && <Modal title="Connect the directory" hold={held} close={() => { send.reset(); hold(true) }}><div className="grid gap-4"><div className="field">Address<Snippet block value={`${public_url}/scim/v2`} /></div><div className="field">Token<Snippet block value={send.data.secret} onCopied={() => hold(false)} /><small>It is not shown again</small></div></div>
      <div className="actions"><Button onClick={() => { send.reset(); hold(true) }}>Done</Button></div></Modal>}
    {asking && <Revoke of={asking} close={() => ask(undefined)} />}</Group>
}
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
function AddConnection({ taken, close }: { taken: SignIn[]; close: () => void }) {
  const { state: { public_url } } = useControl()
  const send = useSend<SignIn>()
  const [service, choose] = useState<string>()
  const [name, setName] = useState(''), [issuer, setIssuer] = useState(''), [client, setClient] = useState(''), [secret, setSecret] = useState('')
  if (!service) return <Modal title="Add a connection" close={close}><div className="presets">{Object.entries(services).map(([s, address]) => <button key={s} type="button" onClick={() => { choose(s); setName(s === 'Other' ? '' : s); setIssuer(/[A-Z…]/.test(address) ? '' : address) }}>{s === 'Other' ? 'Any other' : s}</button>)}</div></Modal>
  const id = slug(name), twin = taken.some(t => t.id === id), callback = `${public_url}/auth/${id || 'name'}/callback`
  return <Ask title={`Connect ${service === 'Other' ? 'a sign-in service' : service}`} button="Continue" ready={!!id && !twin && /^https?:\/\/\S+\.?\S*$/.test(issuer.trim()) && !!client.trim() && !!secret.trim()} busy={send.isPending} error={send.error} close={close}
    submit={() => send.mutate({ method: 'POST', path: 'sign-in', body: { name: name.trim(), issuer: issuer.trim(), client_id: client.trim(), client_secret: secret.trim() } }, { onSuccess: s => { close(); location.hash = `settings/sign-in/${s.id}` } })}>
    {(service === 'Other' || twin || slug(service) !== id) && <label className="field">Name<Input value={name} maxLength={40} autoComplete="off" onChange={e => setName(e.target.value)} />{twin && <small className="text-warning">There is a connection with this name already</small>}</label>}
    <div className="field">Redirect address to enter there<Snippet block value={callback} label="Copy address" /><small><a className="link" href={`/docs/sso${guides[service] ? `/${guides[service]}` : ''}`} target="_blank" rel="noreferrer">{guides[service] ? `Step by step for ${service}` : 'How it works'}</a></small></div>
    <label className="field">Issuer<Input value={issuer} placeholder={services[service]} autoComplete="off" spellCheck={false} onChange={e => setIssuer(e.target.value)} /></label>
    <label className="field">Client ID<Input value={client} autoComplete="off" spellCheck={false} onChange={e => setClient(e.target.value)} /></label>
    <label className="field">Client secret<Input type="password" value={secret} autoComplete="new-password" onChange={e => setSecret(e.target.value)} /><Outside /></label>
  </Ask>
}

export function ConnectionPage({ id }: { id: string }) {
  const list = useGet<SignIn[]>('sign-in')
  return <Loaded of={list} rows={6}>{all => { const c = all.find(s => s.id === id); return c ? <Connection of={c} /> : <Notice error={new Error('There is no such connection.')} /> }}</Loaded>
}
function Connection({ of: c }: { of: SignIn }) {
  const { zone, say } = useControl()
  const send = useSend<SignIn>(), test = useSend<{ url: string }>()
  const [typed, type] = useState<Partial<Record<'issuer' | 'client_id' | 'scopes' | 'groups_claim' | 'domains', string>>>({})
  const [secret, setSecret] = useState('')
  const [asking, ask] = useState<'delete' | { group?: string }>()
  const patch = (body: object, done?: () => void) => send.mutate({ method: 'PATCH', path: `sign-in/${c.id}`, body }, { onSuccess: done, onError: e => say({ text: e.message, failed: true }) })
  const now = { issuer: c.issuer, client_id: c.client_id, scopes: c.scopes, groups_claim: c.groups_claim, domains: c.domains.join(', ') }
  const field = (name: keyof typeof now) => ({ value: typed[name] ?? now[name], autoComplete: 'off', spellCheck: false, onChange: (e: { target: { value: string } }) => type({ ...typed, [name]: e.target.value }) })
  const changed = !!secret || (Object.keys(typed) as (keyof typeof now)[]).some(k => typed[k]!.trim() !== now[k])
  const save = () => { const { domains, ...rest } = { ...now, ...typed }; patch({ ...rest, domains: domains.split(/[\s,]+/).filter(Boolean), ...secret && { client_secret: secret } }, () => { type({}); setSecret('') }) }
  const to = originOf(typed.issuer ?? c.issuer), moved = c.secret_set && !!to && to !== originOf(c.issuer)
  const run = () => test.mutate({ method: 'POST', path: `sign-in/${c.id}/test` }, { onSuccess: ({ url }) => location.assign(url), onError: e => say({ text: e.message, failed: true }) })
  const t = c.last_test, list = byGroup(c.rules)
  // By its name: every render makes the groups anew.
  const named = typeof asking === 'object' ? asking.group : undefined, chosen = list.find(g => g.group === named)
  const gets = t?.came && roleBy(c, t.came.groups)
  return <>
    <header className="page-head"><a className="settings-back on" href="#settings/sign-in" aria-label="Sign-in"><ChevronLeft /></a><h1>{c.name}</h1>{!t?.ok && <small>Test it first</small>}<Switch checked={c.enabled} disabled={send.isPending || !t?.ok && !c.enabled} aria-label={`Use ${c.name}`} onCheckedChange={enabled => patch({ enabled })} /></header>
    <form className="grid gap-4" onSubmit={e => { e.preventDefault(); save() }}>
      <div className="field">Redirect address to enter in {c.name}<Snippet block value={c.callback_url} label="Copy address" /></div>
      <label className="field">Issuer<Input {...field('issuer')} /></label>
      <div className="grid gap-4 sm:grid-cols-2"><label className="field">Client ID<Input {...field('client_id')} /></label><label className="field">Client secret<Input type="password" autoComplete="new-password" placeholder={moved ? '' : c.secret_set ? 'Saved' : 'None'} value={secret} onChange={e => setSecret(e.target.value)} /></label></div>
      {moved && <p>The saved secret is not sent to another server. Enter the one for {to.replace(/^https?:\/\//, '')}, now or later.</p>}
      <details className="more-fields"><summary>More</summary><div className="grid gap-4 sm:grid-cols-2 pt-3"><label className="field">Scopes<Input {...field('scopes')} placeholder="openid profile email" /></label><label className="field">Field with the groups<Input {...field('groups_claim')} /></label></div></details>
      {changed && <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => { type({}); setSecret('') }}>Undo</Button><Submit busy={send.isPending}>Save</Submit></div>}
    </form>
    <section className="group panel tested" data-failed={t && !t.ok || undefined}>
      <div className="tested-head">{t ? t.ok ? <Check aria-hidden /> : <CircleAlert aria-hidden /> : null}<span className="two grow"><strong>{!t ? 'Not tested yet' : t.ok ? 'Test sign-in worked' : 'Test sign-in failed'}</strong><small className="wrap">{t ? `${t.by}, ${ago(t.at, zone)}` : `Sign in with ${c.name} as yourself. Nothing changes here, you only see what comes.`}</small></span>
        <Button variant={t ? 'outline' : 'default'} disabled={test.isPending || changed} onClick={run}>{t ? 'Test again' : 'Test sign-in'}</Button></div>
      {t?.message && <p>{t.message}</p>}
      {t?.came && <><dl>{([['Name', t.came.name], ['Email', t.came.email], ['Groups', t.came.groups.join(', ') || 'None came']] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v ?? 'Did not come'}</dd></div>)}</dl>
        <p>{gets?.role ? <>{t.came.name ?? t.by} would come in as <strong>{roleNames[gets.role]}</strong>{gets.group ? `, because of the group ${gets.group}` : ', the role of everyone else'}.</> : `${t.came.name ?? t.by} would be refused: no group gives a role.`}</p></>}
    </section>
    <Group title="Groups" action={<Button variant="outline" onClick={() => ask({})}><Plus />Add group</Button>}>
      {list.map(g => <li key={g.group}><span className="two grow"><strong>{g.group}</strong>{!!g.projects.length && <small className="wrap"><Projects ids={g.projects} /></small>}</span><span>{g.role ? roleNames[g.role] : <span className="text-muted">No role</span>}</span><Button variant="outline" onClick={() => ask({ group: g.group })}>Change</Button></li>)}
      <li><strong className="grow text-muted">Everyone else</strong><select className="settings-role" aria-label="Role of everyone else" value={c.default_role ?? ''} disabled={send.isPending} onChange={e => patch({ default_role: e.target.value || null })}><option value="">Is refused</option>{roles.filter(r => r !== 'owner').map(r => <option key={r} value={r}>{roleNames[r]}</option>)}</select></li></Group>
    <p className="table-note">Roles of people who came from {c.name} change as soon as you change this. With several groups, the strongest role counts.</p>
    <Group title="Who may come in">
      <li><form className="contents" onSubmit={e => { e.preventDefault(); save() }}><strong className="grow">Addresses at</strong><span className="settings-select"><Input {...field('domains')} placeholder="Any" aria-label="Domains" /></span>{typed.domains !== undefined && typed.domains !== now.domains && <Submit busy={send.isPending}>Save</Submit>}</form></li>
      <li><span className="two grow"><strong>Trust its addresses</strong><small className="wrap">For services that do not say whether an email was confirmed, like Microsoft Entra and Authentik</small></span><Switch checked={c.trust_email} disabled={send.isPending} aria-label="Trust its addresses" onCheckedChange={trust_email => patch({ trust_email })} /></li></Group>
    <Button variant="outline" className="mt-8 text-danger" onClick={() => ask('delete')}>Delete this connection</Button>
    {asking === 'delete' && <Delete of={c} close={() => ask(undefined)} />}
    {typeof asking === 'object' && (chosen || named === undefined) && <GroupDialog of={chosen} taken={list.map(g => g.group)} came={t?.came?.groups ?? []} busy={send.isPending} close={() => ask(undefined)}
      save={next => patch(rulesWith(c.rules, named, next), () => ask(undefined))} />}
  </>
}
function Projects({ ids }: { ids: string[] }) {
  const { data } = useGet<{ items: Named[] }>(fromProjects.path(''))
  return <>Opens {listed.format(ids.map(id => data?.items.find(p => p.id === id)?.name ?? id))}</>
}
function GroupDialog({ of, taken, came, busy, save, close }: { of?: GroupRule; taken: string[]; came: string[]; busy: boolean; save: (next?: GroupRule) => void; close: () => void }) {
  const [group, setGroup] = useState(of?.group ?? ''), [role, setRole] = useState<Role | ''>(of ? of.role ?? '' : 'member'), [projects, setProjects] = useState(of?.projects ?? [])
  const name = group.trim(), free = came.filter(g => !taken.includes(g))
  return <Ask title={of ? of.group : 'Add a group'} button={of ? 'Save' : 'Add'} ready={!!name && (!!role || !!projects.length) && (!!of || !taken.includes(name))} busy={busy} close={close} submit={() => save({ group: name, role: role || null, projects })}>
    {!of && <label className="field">Group<Input value={group} autoComplete="off" spellCheck={false} onChange={e => setGroup(e.target.value)} />{!!free.length && <small>Came in the test: {free.map((g, i) => <span key={g}>{!!i && ', '}<button type="button" className="link" onClick={() => setGroup(g)}>{g}</button></span>)}</small>}</label>}
    <div className="field">Role<Segments label="Role" options={{ '': 'None', viewer: 'Viewer', member: 'Member', admin: 'Admin', owner: 'Owner' }} value={role} choose={setRole} /></div>
    <div className="field">Opens projects<Pick label="Add a project" ask="Add a project" from={[{ ...fromProjects, title: undefined }]} choose={c => { if (c && !projects.includes(c.id)) setProjects([...projects, c.id]) }} />
      {!!projects.length && <ul className="panel rows">{projects.map(p => <li key={p}><span className="grow">{p}</span><IconButton label={`Remove ${p}`} onClick={() => setProjects(projects.filter(x => x !== p))}><X /></IconButton></li>)}</ul>}</div>
    {of && <button type="button" className="link text-danger text-label justify-self-start" onClick={() => save()}>Remove this group</button>}
  </Ask>
}
function Delete({ of, close }: { of: SignIn; close: () => void }) {
  const send = useSend()
  return <Ask title={`Delete ${of.name}?`} button="Delete" danger busy={send.isPending} error={send.error} close={close} submit={() => send.mutate({ method: 'DELETE', path: `sign-in/${of.id}` }, { onSuccess: () => { close(); location.replace('#settings/sign-in') } })}>
    <p>{of.people ? `${plural(of.people, 'person', 'people')} will not be able to sign in with it. Their accounts and keys stay.` : 'Nobody uses it.'}</p></Ask>
}
