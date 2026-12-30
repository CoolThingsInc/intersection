import { CircleAlert, LogOut } from 'lucide-react'
import { useEffect, useState } from 'react'
import { cache, useGet, useSend, useSession } from '@/api/client'
import type { BrowserSession, Named, Session } from '@/api/types'
import { useControl } from '@/app/control'
import type { Route } from '@/app/route'
import { ago } from '@/lib/time'
import { listed, roleNames } from '@/lib/words'
import { failureOf } from '@/setup/failures'
import { Avatar, Button, Input, Loaded, Segments, Status } from '@/ui'
import { Group } from '@/ui/group'
import { Ask } from '@/ui/modal'
import { themes, useTheme } from '@/ui/theme'

export function Me({ route: { query: { error } } }: { route: Route }) {
  const { zone, say, state: { me } } = useControl()
  const [theme, setTheme] = useTheme()
  const [asking, ask] = useState<'name' | 'password' | 'remove' | 'everywhere' | Named>()
  const { data: session } = useSession()
  // The session was read when the console opened. A way to sign in may have been added since.
  useEffect(() => void cache.invalidateQueries({ queryKey: ['session'] }), [])
  const sessions = useGet<BrowserSession[]>('sessions')
  const send = useSend<Session>(), trip = useSend<{ url: string }>()
  const [name, setName] = useState(me.name), [old, setOld] = useState(''), [password, setPassword] = useState('')
  const close = () => { ask(undefined); send.reset(); setOld(''); setPassword('') }
  // Nothing of the last person stays for the next one.
  const left = () => { cache.removeQueries({ predicate: q => q.queryKey[0] !== 'session' }); void cache.invalidateQueries({ queryKey: ['session'] }); location.replace('#overview') }
  const leave = (path: string) => send.mutate({ method: 'DELETE', path }, { onSuccess: left })
  const mine = session?.me, ways = session?.ways.sign_in ?? [], has = !!mine?.has_password
  const connected = ways.filter(s => mine?.connected.includes(s.id))
  const changed = (said: string) => ({ onSuccess: (s: Session) => { cache.setQueryData(['session'], s); close(); say({ text: said }) } })
  const change = (body: object, said: string) => send.mutate({ method: 'PATCH', path: 'me', body }, changed(said))
  // With a password the gateway asks for it. Without one a fresh sign-in is enough, and it says so when it is not fresh.
  const known = has && !!session?.ways.password
  const without = (s: Named) => [...connected.filter(c => c.id !== s.id).map(c => c.name), ...known ? ['your password'] : []]
  const current = <label className="field">Current password<Input type="password" value={old} autoComplete="current-password" onChange={e => setOld(e.target.value)} /></label>
  return <section className="narrow">
    <header className="page-head"><Avatar name={me.name} /><div className="two"><h1>{me.name}</h1><small>{me.email} · {roleNames[me.role]}</small></div><Button variant="outline" disabled={send.isPending} onClick={() => leave('session')}><LogOut />Sign out</Button></header>
    {error && <p role="alert" className="failed"><CircleAlert aria-hidden />{failureOf(error)}</p>}
    <Group title="Account">
      <li><strong className="grow">Name</strong><span className="text-muted">{me.name}</span><Button variant="outline" onClick={() => { setName(me.name); ask('name') }}>Change</Button></li>
      <li><strong className="grow">Theme</strong><Segments label="Theme" options={themes} value={theme} choose={setTheme} /></li>
    </Group>
    {(mine?.may_set_password || !!ways.length) && <Group title="How you sign in">
      {mine?.may_set_password && <li><strong className="grow">Password</strong>{!has && <span className="text-muted">None</span>}{has && !!connected.length && <Button variant="ghost" onClick={() => ask('remove')}>Remove</Button>}<Button variant="outline" onClick={() => ask('password')}>{has ? 'Change' : 'Set'}</Button></li>}
      {ways.map(s => <li key={s.id}><strong className="grow">{s.name}</strong>{connected.includes(s) ? <><Status tone="positive">Connected</Status>{!!without(s).length && <Button variant="ghost" onClick={() => ask(s)}>Remove</Button>}</> : <Button variant="outline" disabled={trip.isPending} onClick={() => trip.mutate({ method: 'POST', path: `me/sign-in/${encodeURIComponent(s.id)}` }, { onSuccess: ({ url }) => location.assign(url), onError: e => say({ text: e.message, failed: true }) })}>Connect</Button>}</li>)}
    </Group>}
    <Loaded of={sessions}>{list => <Group title="Where you are signed in" action={list.length > 1 && <Button variant="outline" onClick={() => ask('everywhere')}>Sign out everywhere</Button>}>
      {list.map(s => <li key={s.id}><span className="two grow"><strong>{[s.browser, s.system].filter(Boolean).join(' on ') || 'Unknown browser'}</strong><small>{s.current ? 'This one' : `Used ${ago(s.last_seen_at, zone)}`} · {s.address}</small></span>
        {!s.current && <Button variant="outline" disabled={send.isPending} onClick={() => send.mutate({ method: 'DELETE', path: `sessions/${s.id}` })}>Sign out</Button>}</li>)}
    </Group>}</Loaded>
    {asking === 'name' && <Ask title="Change name" button="Save" ready={!!name.trim()} busy={send.isPending} error={send.error} close={close} submit={() => change({ name: name.trim() }, 'Your name is changed')}>
      <Input aria-label="Name" value={name} maxLength={60} autoComplete="name" onChange={e => setName(e.target.value)} /></Ask>}
    {asking === 'password' && <Ask title={has ? 'Change password' : 'Set a password'} button="Save" ready={password.length >= 12 && (!has || !!old)} busy={send.isPending} error={send.error} close={close} submit={() => change({ password, old_password: old || undefined }, `The password is ${has ? 'changed' : 'set'}. Other browsers are signed out.`)}>
      {has && current}
      <label className="field">New password<Input type="password" value={password} minLength={12} autoComplete="new-password" onChange={e => setPassword(e.target.value)} /><small>At least 12 characters</small></label></Ask>}
    {asking === 'remove' && <Ask title="Remove your password?" button="Remove" danger ready={!!old} busy={send.isPending} error={send.error} close={close} submit={() => change({ password: null, old_password: old }, 'The password is removed. Other browsers are signed out.')}><p>From then on you sign in only with {listed.format(connected.map(s => s.name))}.</p>{current}</Ask>}
    {typeof asking === 'object' && <Ask title={`Remove ${asking.name}?`} button="Remove" danger ready={!known || !!old} busy={send.isPending} error={send.error} close={close} submit={() => send.mutate({ method: 'DELETE', path: `me/sign-in/${encodeURIComponent(asking.id)}`, body: known ? { old_password: old } : {} }, changed(`${asking.name} is removed. Other browsers are signed out.`))}>
      <p>From then on you sign in only with {listed.format(without(asking))}.</p>{known && current}</Ask>}
    {asking === 'everywhere' && <Ask title="Sign out everywhere?" button="Sign out" busy={send.isPending} error={send.error} close={close} submit={() => leave('sessions')}><p>This browser too. Programs that use your keys keep working.</p></Ask>}
  </section>
}
