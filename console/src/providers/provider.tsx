import { Check, CircleAlert, Info, Pencil, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { cache, useGet, useSend } from '@/api/client'
import { formats, type Account, type Provider, type Rest, type Test } from '@/api/types'
import { useControl } from '@/app/control'
import { to } from '@/app/route'
import { moment, until } from '@/lib/time'
import { count, duration, formatNames, listed, paid, share, spent, unknownCost } from '@/lib/words'
import { Button, CopyButton, Loaded, Notice, Status, Submit, Switch } from '@/ui'
import { PageHead } from '@/ui/back'
import { Group } from '@/ui/group'
import { ActionItems, More } from '@/ui/menu'
import { Figure } from '@/ui/figure'
import { only } from './allowed'
import { Health, ProviderItems, ProviderSwitch, statusOf, unseen } from './providers'

export function ProviderPage({ id }: { id: string }) {
  const all = useGet<Provider[]>('providers', { every: 15_000 })
  return <section className="narrow"><Loaded of={all} rows={6}>{list => { const p = list.find(p => p.id === id); return p ? <One of={p} last={list.length} /> : <><PageHead back="Providers" to="#providers" title={id} /><Notice error={new Error('There is no such provider.')} /></> }}</Loaded></section>
}
function One({ of: p, last }: { of: Provider; last: number }) {
  const { zone, may, ask, state: { public_url } } = useControl()
  const change = may('manage_providers')
  const test = useSend<Test>()
  // What a person has just seen is newer than what requests have shown.
  const { text, tone } = test.data && !test.data.ok ? { text: 'Failed the test', tone: 'danger' as const } : statusOf(p, zone)
  // The gateway reads the list of models right after a provider is added or answers a test.
  const quiet = !!unseen(p)
  useEffect(() => {
    if (!quiet) return
    const timer = setInterval(() => void cache.invalidateQueries({ queryKey: ['providers'] }), 400), end = setTimeout(() => clearInterval(timer), 6000)
    return () => { clearInterval(timer); clearTimeout(end) }
  }, [quiet, test.data])
  const first = p.day.first_token_ms
  const base = `${public_url}/${p.id}`
  const on = p.accounts.filter(a => a.enabled), off = p.accounts.filter(a => !a.enabled)
  // Only accounts with the same list of models share its requests. Whoever is alone with a list takes them all.
  const lists = Object.groupBy(on, listOf)
  const row = (a: Account) => { const same = lists[listOf(a)] ?? [], all = same.reduce((n, x) => n + x.weight, 0); return <AccountRow key={a.id} of={a} provider={p} part={a.enabled && same.length > 1 && all ? a.weight / all : undefined} /> }
  return <>
    <PageHead back="Providers" to="#providers" title={p.name} about={<Status tone={tone}>{text}</Status>}>
      {change && <form onSubmit={e => { e.preventDefault(); test.mutate({ method: 'POST', path: 'providers/test', body: { id: p.id, answer: true } }) }}><Submit quiet busy={test.isPending}>Test</Submit></form>}
      <ProviderSwitch of={p} /><More label={`Actions for ${p.name}`} content={kit => <ProviderItems of={p} last={last} kit={kit} />} /></PageHead>
    {test.error && <Notice error={test.error} />}<Result of={test.isPending ? undefined : test.data} news={p.news} />
    <section className="panel day"><div className="figures still">
      <Figure label="Requests today" value={count(p.day.requests)} note={p.day.failed ? `${share(p.day.failed / p.day.requests)} failed` : undefined} /><Figure label="First token" value={first ? duration(first.p50) : '–'} note={first ? `${duration(first.p95)} for the slowest 5%` : undefined} />
      <Figure label="Tokens a second" value={p.day.tokens_per_second ? count(p.day.tokens_per_second.p50) : '–'} note={p.day.tokens_per_second ? `${count(p.day.tokens_per_second.p95)} for the slowest 5%` : undefined} />
      <Figure label="This month" value={spent(p.month) ?? '–'} note={!spent(p.month) ? unknownCost(p.month) : p.billing === 'subscription' ? 'on subscription' : p.billing === 'free' ? 'free' : undefined} /></div>
      <div className="day-strip"><Health of={p.health} /><div className="chart-dates"><span>24 hours ago</span><a className="link" href={to('requests', { provider: p.id, status: 'failed' })}>Failed requests</a></div></div></section>
    <Group title="Accounts" action={change && <Button variant="outline" onClick={() => ask({ kind: 'account', provider: p })}><Plus />Add account</Button>}>
      {on.map(row)}{off.length > 3 ? <li className="off"><details><summary>{count(off.length)} switched off</summary><ul className="rows">{off.map(row)}</ul></details></li> : off.map(row)}
      {!p.accounts.length && <li className="text-muted">There is no key for this provider yet.</li>}</Group>
    <Group title="Connection" action={change && <Button variant="outline" onClick={() => ask({ kind: 'connection', of: p })}>Change</Button>}>
      <li><strong className="grow">Address</strong><span className="truncate">{p.address}</span></li>
      {formats.map(f => p.paths[f] && <li key={f}><span className="grow">{formatNames[f]}</span><span className="truncate">{p.paths[f]}</span></li>)}
      <li><span className="two flex-none"><strong>Speaks</strong>{p.untested && <small>Assumed until it answers</small>}</span><span className="grow text-right">{listed.format(p.formats.map(f => formatNames[f]))}</span></li>
      {p.formats.length > 1 && <li><strong className="flex-none">Native formats</strong><span className="grow text-right">{p.native.length ? listed.format(p.native.map(r => `${formatNames[r.format]} for ${r.models}`)) : <span className="text-muted">From the catalogue</span>}</span>{change && <Button variant="outline" onClick={() => ask({ kind: 'formats', of: p })}>Change</Button>}</li>}
      <li><strong className="grow">Paid</strong><span>{paid[p.billing]}</span></li>
      {p.proxy && <li><strong className="grow">Proxy</strong><span className="truncate">{p.proxy === 'none' ? 'None, straight to the provider' : p.proxy}</span></li>}
      {!!p.most_at_once && <li><strong className="grow">Requests at once</strong><span className="num">{count(p.most_at_once)}</span></li>}
      {p.headers.map(h => <li key={h.name}><span className="two flex-none"><strong>{h.name}</strong><small>Header of every request</small></span><span className="grow truncate text-right">{h.value}</span></li>)}
    </Group>
    <Group title="Use">
      <li><strong className="grow">Models</strong>{p.models_at ? <a className="link num" href={to('providers/models', { provider: p.id })}>{count(p.models)}</a> : <span className="text-muted">Not asked yet</span>}</li>
      <li><span className="two grow"><strong>Order</strong><small className="wrap">When several serve the same model, the first one answers</small></span><span className="num">{p.position} of {last}</span></li>
      <li><span className="two grow"><strong>Its own address</strong><small className="wrap">Requests to it never go anywhere else</small></span><code>{base}</code><CopyButton value={base} label="Copy" /></li>
    </Group>
  </>
}
const listOf = ({ models }: Account) => models?.map(m => m.toLowerCase()).sort().join('\n') ?? ''
export function Result({ of: r, news }: { of?: Test; news?: string | null }) {
  return <>{r && !r.ok && <p role="alert" className="failed"><CircleAlert aria-hidden />{r.message}</p>}
    {(r?.ok || news) && <ul className="checks" role="status">
      {r?.ok && <><li><Check />It answers{r.model && <small>{r.model}, in {duration(r.ms)}</small>}</li><li><Check />{count(r.models)} models found</li></>}
      {news && <li><Info />{news}</li>}</ul>}</>
}
// A provider counts each model apart: one that is out of capacity leaves its neighbours alone.
const rests = { limited: ['has reached its rate limit', 'have reached their rate limit', 'until'], overloaded: ['is overloaded', 'are overloaded', 'until'], missing: ['is not there', 'are not there', 'asked again'] } as const
const restText = (list: Rest[], zone: string) => (Object.keys(rests) as Rest['why'][]).flatMap(why => {
  const same = list.filter(r => r.why === why), [one, many, then] = rests[why]
  return same.length ? `${same.length === 1 ? `${same[0].model} ${one}` : `${same.length} models ${many}`}${why === 'missing' ? ',' : ''} ${then} ${why === 'missing' ? moment(same.map(r => r.until).sort()[0], zone) : until(same.map(r => r.until).sort().at(-1)!, zone)}` : []
}).join('; ')
function AccountRow({ of: a, provider, part }: { of: Account; provider: Provider; part?: number }) {
  const { zone, may, ask, say } = useControl()
  const send = useSend()
  const [sure, doubt] = useState(false)
  const change = may('manage_providers'), path = `providers/${provider.id}/accounts/${a.id}`
  const failed = { onError: (e: Error) => say({ text: e.message, failed: true }) }
  const state = a.state === 'needs_key' ? <Status tone="danger">Needs its key again</Status> : a.state === 'refused' ? <Status tone="danger">Key refused</Status> : a.state === 'unpaid' ? <Status tone="danger">No money left</Status> : a.state === 'resting' ? <Status tone="warning">Resting until {until(a.until!, zone)}</Status> : a.state === 'off' ? <Status>Off</Status> : unseen(provider) ? <Status>{unseen(provider)}</Status> : <Status tone="positive">Works</Status>
  const asks = change && (a.state === 'refused' || a.state === 'needs_key')
  return <li className={asks ? 'crowded' : undefined}><span className="two grow"><strong>{a.name}</strong><small className="wrap">{[a.source ?? (a.tail === 'machine' ? 'Signs in as this machine' : a.tail ? `…${a.tail}` : 'No key'), only(a.models), part !== undefined && (part ? `${share(part)} of ${a.models ? 'these ' : ''}requests` : 'only when the others do not work'), !!a.failed && `${count(a.failed)} failed today`].filter(Boolean).join(' · ')}</small>{!!a.resting.length && <small className="wrap text-warning">{restText(a.resting, zone)}</small>}</span>{state}
    {asks && <Button onClick={() => ask({ kind: 'account', provider, of: a })}>{a.state === 'refused' ? 'Replace key' : 'Enter key'}</Button>}
    {sure ? <Button variant="destructive" disabled={send.isPending} onBlur={() => doubt(false)} onClick={() => send.mutate({ method: 'DELETE', path }, failed)}>Remove now?</Button> : change && <><Switch checked={send.isPending ? !a.enabled : a.enabled} disabled={send.isPending} aria-label={`Use ${a.name}`} onCheckedChange={enabled => send.mutate({ method: 'PATCH', path, body: { enabled } }, failed)} />
      <More label={`Actions for ${a.name}`} content={kit => <ActionItems kit={kit} actions={[{ label: 'Change', icon: Pencil, run: () => ask({ kind: 'account', provider, of: a }) }, { label: 'Remove', icon: Trash2, danger: true, run: () => doubt(true) }]} />} /></>}</li>
}
