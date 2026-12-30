import { Check, LoaderCircle } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { cache, query, useGet, useSend } from '@/api/client'
import type { Page, Preset, RequestRow, Session } from '@/api/types'
import { ConnectBody, useOwnKey } from '@/keys/connect'
import { ownZone } from '@/lib/calendar'
import { duration, money } from '@/lib/words'
import { Presets, ProviderForm } from '@/providers/provider-form'
import { isList, resultOf } from '@/requests/cause'
import { Button, Input, Loading, Notice, Status, Submit } from '@/ui'
import { Logo } from '@/ui/logo'
import { Mark } from '@/ui/mark'

const steps = ['You', 'Provider', 'First request']
function Steps({ at, title, wide, children }: { at: number; title: string; wide?: boolean; children: ReactNode }) {
  return <main className="setup">
    <div className="setup-mark"><Mark />Intersection</div>
    <ol className="setup-steps">{steps.map((s, i) => <li key={s} aria-current={i === at ? 'step' : undefined} data-done={i < at || undefined}>{i < at ? <Check aria-label="Done" /> : <b>{i + 1}</b>}{s}</li>)}</ol>
    <section className="setup-card" data-wide={wide || undefined} key={title}><h1>{title}</h1>{children}</section>
  </main>
}
export function SetupAccount({ code }: { code?: string }) {
  const send = useSend<Session>()
  if (!code) return <main className="setup"><div className="setup-mark"><Mark />Intersection</div>
    <section className="setup-card"><h1>Nobody has signed in yet</h1><p>Open the link that the gateway printed when it started. To see it again, run <code>ix setup</code> on the server.</p></section></main>
  return <Steps at={0} title="Create your account">
    <form className="grid gap-4" onSubmit={e => {
      e.preventDefault()
      const { name, email, password } = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
      send.mutate({ method: 'POST', path: 'setup', body: { code, name: name.trim(), email: email.trim(), password, time_zone: ownZone(), public_url: location.origin } }, { onSuccess: session => { location.replace('#setup/provider'); cache.setQueryData(['session'], session) } })
    }}>
      <label className="field">Name<Input name="name" autoFocus required maxLength={60} autoComplete="name" /></label>
      <label className="field">Email<Input name="email" type="email" required autoComplete="email" /></label>
      <label className="field">Password<Input name="password" type="password" required minLength={12} autoComplete="new-password" /><small>At least 12 characters. Single sign-on can be added later.</small></label>
      {send.isError && <Notice error={send.error} />}
      <Submit busy={send.isPending}>Continue</Submit>
    </form>
  </Steps>
}
export function SetupSteps({ step }: { step: 'provider' | 'request' }) {
  const [chosen, choose] = useState<Preset | string>()
  if (step === 'provider') return <Steps at={1} title="Add a provider">
    {chosen === undefined ? <Presets choose={choose} /> : <ProviderForm of={chosen} done={() => location.replace('#setup/request')} back={() => choose(undefined)} />}
    <a className="setup-skip" href="#overview">Skip for now</a>
  </Steps>
  return <FirstRequest />
}
function FirstRequest() {
  const { id, error } = useOwnKey()
  const { data } = useGet<Page<RequestRow>>(!!id && `requests${query({ key: id, limit: 20 })}`, { every: 2000 })
  // An own key may have been in use before: only what comes after this step counts.
  const [before, remember] = useState<string | null>()
  if (data && before === undefined) remember(data.items[0]?.id ?? null)
  const seen = data?.items.findIndex(r => r.id === before) ?? -1
  // Asking for the list of models proves nothing about a provider yet.
  const first = before === undefined ? undefined : data?.items.slice(0, seen < 0 ? undefined : seen).findLast(r => !isList(r))
  const result = first && resultOf(first)
  if (first && first.status !== 'running') return <Steps at={3} title={first.status === 'ok' ? 'It works' : 'The first request arrived'}><div className="grid gap-5">
    <div className="panel arrived"><Logo of={first.provider ?? 'other'} /><span className="two grow"><strong>{first.model ?? first.key?.name}</strong>{first.model && <small>{first.key?.name}</small>}</span>
      <span className="two justify-items-end"><Status tone={first.status === 'ok' ? 'positive' : 'danger'}>{result!.text}</Status><small className="num">{[first.duration_ms !== null && duration(first.duration_ms), first.cost_nusd !== null && money(first.cost_nusd)].filter(Boolean).join(' · ')}</small></span></div>
    <Button asChild><a href={first.status === 'ok' ? '#overview' : `#requests/${first.id}`}>{first.status === 'ok' ? 'Open the console' : 'See why it failed'}</a></Button></div></Steps>
  return <Steps at={2} title="Send the first request">
    {id ? <ConnectBody id={id} /> : error ? <Notice error={error} /> : <Loading rows={2} />}
    {first && <div className="waiting mt-4" role="status"><LoaderCircle className="animate-spin" />{first.model} is answering</div>}
    <a className="setup-skip" href="#overview">Skip for now</a>
  </Steps>
}
