import { CircleAlert, LoaderCircle } from 'lucide-react'
import { useEffect, useEffectEvent, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { cache, useGet, useSend } from '@/api/client'
import type { Invite, Session } from '@/api/types'
import type { Route } from '@/app/route'
import { roleAbout, roleNames } from '@/lib/words'
import { Button, Input, Notice, Submit } from '@/ui'
import { Mark } from '@/ui/mark'
import { failureOf } from './failures'

type Ways = Session['ways']
const Card = ({ name, before, children }: { name: string; before?: ReactNode; children: ReactNode }) => <main className="setup"><div className="setup-mark"><Mark />{name}</div>{before}<section className="setup-card">{children}</section></main>
// Nothing of the last person stays for the next one.
const enter = (session: Session) => { cache.removeQueries({ predicate: q => q.queryKey[0] !== 'session' }); cache.setQueryData(['session'], session) }
function SingleSignOn({ ways, first }: { ways: Ways; first: boolean }) {
  // The page that was asked for comes back after the trip.
  const back = /^#(sign-in|join|login|setup)/.test(location.hash) ? '' : `?to=${encodeURIComponent(location.hash)}`
  return <div className="grid gap-2">{ways.sign_in.map(({ id, name }, i) => <Button key={id} variant={first && !i ? 'default' : 'outline'} asChild><a href={`/auth/${id}${back}`}>Continue with {name}</a></Button>)}</div>
}
export function SignIn({ session: { ways, name }, route: { page, query } }: { session: Session; route: Route }) {
  const send = useSend<Session>()
  const failure = page === 'sign-in' && query.error
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    send.mutate({ method: 'POST', path: 'session', body: Object.fromEntries(new FormData(e.currentTarget)) }, { onSuccess: session => { if (page === 'sign-in') location.replace('#overview'); enter(session) } })
  }
  const other = !!ways.sign_in.length
  return <Card name={name} before={page === 'requests' && query.reason && <Refused reason={query.reason} />}>
    <h1>Sign in</h1>
    {failure && <p role="alert" className="failed mb-4"><CircleAlert aria-hidden />{failureOf(failure)}</p>}
    {other && <SingleSignOn ways={ways} first />}
    {other && ways.password && <div className="or">or</div>}
    {ways.password && <form className="grid gap-4" onSubmit={submit}>
      <label className="field">Email<Input name="email" type="email" required autoFocus={!other} autoComplete="username" /></label>
      <label className="field">Password<Input name="password" type="password" required autoComplete="current-password" /></label>
      {send.isError && <Notice error={send.error} />}
      <Button type="submit" variant={other ? 'outline' : 'default'} disabled={send.isPending}>{send.isPending && <LoaderCircle className="animate-spin" />}Sign in</Button>
    </form>}
  </Card>
}
// People arrive here from an error in their program. The page names no key and no person: anybody may open the link.
function Refused({ reason }: { reason: string }) {
  const { data } = useGet<{ code: string; title: string }[]>('reasons')
  const [copied, copy] = useState(false)
  const title = data?.find(r => r.code === reason)?.title
  return <section className="refused"><p><strong>{title ? `${title}.` : 'The gateway refused a request.'}</strong></p><p>Sign in to see the request. No account here? Send this link to whoever gave you the key.</p>
    <div><Button variant="outline" onClick={() => void navigator.clipboard.writeText(location.href).then(() => copy(true), () => {})}>{copied ? 'Copied' : 'Copy link'}</Button>{title && <Button variant="ghost" asChild><a href={`/docs/errors/${reason}`}>What it means</a></Button>}</div></section>
}
export function OneTimeLink({ code, name }: { code: string; name: string }) {
  const send = useSend<Session>()
  const go = useEffectEvent(() => send.mutate({ method: 'POST', path: 'session', body: { code } }, { onSuccess: session => { location.replace('#overview'); enter(session) } }))
  const asked = useRef(false)
  useEffect(() => { if (!asked.current) go(); asked.current = true }, [])
  return <Card name={name}><h1>{send.isError ? 'This link does not work' : 'Signing in'}</h1>{send.isError ? <><Notice error={send.error} /><Button className="mt-4 w-full" variant="outline" asChild><a href="#sign-in">Sign in another way</a></Button></> : <LoaderCircle className="animate-spin" />}</Card>
}
export function Join({ code, name, ways }: { code: string; name: string; ways: Ways }) {
  const look = useSend<Invite>(), send = useSend<Session>()
  const open = useEffectEvent(() => look.mutate({ method: 'POST', path: 'invites/open', body: { code } }))
  useEffect(() => open(), [code])
  const invite = look.data
  if (look.isError) return <Card name={name}><h1>This invitation does not work</h1><p>{look.error.message} Ask for a new link.</p><Button className="mt-5 w-full" variant="outline" asChild><a href="#sign-in">Sign in</a></Button></Card>
  if (!invite) return <Card name={name}><h1>Opening the invitation</h1><LoaderCircle className="animate-spin" /></Card>
  const other = !!ways.sign_in.length
  return <Card name={name}>
    <h1>Join {name}</h1>
    <p className="setup-about">{invite.created_by} invited <strong>{invite.email}</strong> as {roleNames[invite.role]}. <span className="text-muted">{roleAbout[invite.role]}.</span></p>
    {other && <SingleSignOn ways={ways} first />}
    {other && ways.password && <div className="or">or choose a password</div>}
    {ways.password && <form className="grid gap-4" onSubmit={e => {
      e.preventDefault()
      const { person, password } = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
      send.mutate({ method: 'POST', path: 'invites/accept', body: { code, name: person.trim(), password } }, { onSuccess: session => { location.replace('#overview'); enter(session) } })
    }}>
      <input type="hidden" name="username" autoComplete="username" value={invite.email} />
      <label className="field">Name<Input name="person" required maxLength={60} autoFocus={!other} autoComplete="name" /></label>
      <label className="field">Password<Input name="password" type="password" required minLength={12} autoComplete="new-password" /><small>At least 12 characters</small></label>
      {send.isError && <Notice error={send.error} />}
      <Submit busy={send.isPending}>Join</Submit>
    </form>}
  </Card>
}
