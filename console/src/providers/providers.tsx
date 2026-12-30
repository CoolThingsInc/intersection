import { ArrowDown, ArrowUp, KeyRound, List, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useGet, useSend } from '@/api/client'
import type { Preset, Provider } from '@/api/types'
import { useControl, useMenuSend } from '@/app/control'
import { to, type Route } from '@/app/route'
import { until } from '@/lib/time'
import { count, duration, plural, spent } from '@/lib/words'
import { causeOf } from '@/requests/cause'
import { Button, Empty, Loaded, Status, Switch, type Tone } from '@/ui'
import { Logo } from '@/ui/logo'
import { ActionItems, More, RightClick, type Kit } from '@/ui/menu'
import { Modal } from '@/ui/modal'
import { useCompact } from '@/ui/viewport'
import { Aliases } from './aliases'
import { Models } from './models'
import { ProviderPage } from './provider'
import { Presets, ProviderForm } from './provider-form'

// Without a list of models and without a request nothing shows that it works. Bedrock has no list.
export const unseen = ({ untested, models_at, month }: Provider) => untested ? 'Has not answered yet' : !models_at && !month.requests ? 'Not used yet' : undefined
export function statusOf(p: Provider, zone: string): { text: string; tone?: Tone } {
  const { enabled, trouble, accounts } = p, quiet = unseen(p)
  const on = accounts.filter(a => a.enabled)
  if (!enabled) return { text: 'Off' }
  if (!on.length) return { text: 'No account is on', tone: 'danger' }
  const [refused, unpaid, lost] = (['refused', 'unpaid', 'needs_key'] as const).map(state => on.filter(a => a.state === state).length)
  // One is named, so that nobody has to open the provider to see which.
  const some = (state: string, n: number, one: string, many: string) => ({ text: n === 1 ? `${on.find(a => a.state === state)!.name} ${one}` : `${n} of ${on.length} ${many}`, tone: 'warning' as const })
  if (refused + unpaid + lost === on.length) return { text: refused === on.length ? 'Its key is refused' : unpaid === on.length ? 'No money left' : lost === on.length ? 'Needs its key again' : 'No key works', tone: 'danger' }
  if (trouble) return { text: `${causeOf(trouble.reason).short} since ${until(trouble.since, zone)}`, tone: 'danger' }
  if (refused) return some('refused', refused, 'is refused', 'keys are refused')
  if (lost) return some('needs_key', lost, 'needs its key again', 'accounts need their key again')
  if (unpaid) return some('unpaid', unpaid, 'has no money left', 'accounts have no money left')
  if (quiet) return { text: quiet }
  if (on.every(a => a.state === 'resting')) return { text: `Resting until ${until(on.map(a => a.until ?? '').sort()[0], zone)}`, tone: 'warning' }
  return { text: 'Works', tone: 'positive' }
}
const words = ['Worked', 'Some requests failed', 'Most requests failed'], none = 'No requests'
// The last day in half hours. The words beside it carry the meaning, the strip shows when it began.
export function Health({ of: { levels } }: { of: Provider['health'] }) {
  const bad = levels.filter(l => l > 0).length
  return <span className="health" role="img" aria-label={levels.every(l => l < 0) ? 'No requests in the last day' : bad ? `Trouble in ${bad} of the last ${levels.length} half hours` : 'No trouble in the last day'}>{levels.map((l, i) => <i key={i} data-level={l} title={words[l] ?? none} />)}</span>
}
export function ProviderSwitch({ of: { id, name, enabled } }: { of: Provider }) {
  const { may, say } = useControl()
  const send = useSend()
  return <Switch checked={send.isPending ? !enabled : enabled} disabled={send.isPending || !may('manage_providers')} aria-label={`Use ${name}`} onClick={e => e.stopPropagation()}
    onCheckedChange={on => send.mutate({ method: 'PATCH', path: `providers/${id}`, body: { enabled: on } }, { onSuccess: () => say({ text: on ? `Requests go to ${name} again` : `Nothing is sent to ${name} any more` }), onError: e => say({ text: e.message, failed: true }) })} />
}
export function ProviderItems({ of: p, last, kit }: { of: Provider; last: number; kit: Kit }) {
  const { may, ask } = useControl()
  const send = useMenuSend()
  const change = may('manage_providers')
  const move = (by: number) => () => send.mutate({ method: 'PATCH', path: `providers/${p.id}`, body: { position: p.position + by } })
  return <ActionItems kit={kit} actions={[
    { label: 'Requests', icon: List, href: to('requests', { provider: p.id }) },
    // Which one of several is chosen on the page of the provider.
    change && p.accounts.length === 1 && { label: 'Replace key', icon: KeyRound, run: () => ask({ kind: 'account', provider: p, of: p.accounts[0] }) },
    change && { label: 'Rename', icon: Pencil, run: () => ask({ kind: 'renameProvider', of: p }) },
    change && { label: 'Move up', icon: ArrowUp, disabled: p.position <= 1, run: move(-1) }, change && { label: 'Move down', icon: ArrowDown, disabled: p.position >= last, run: move(1) },
    change && { label: 'Delete', icon: Trash2, danger: true, run: () => ask({ kind: 'deleteProvider', of: p }) },
  ]} />
}
export function Providers({ route: { rest: [tab], query } }: { route: Route }) {
  const { may, ask } = useControl()
  const all = may('see_all'), change = may('manage_providers')
  if (tab && tab !== 'models' && tab !== 'aliases') return <ProviderPage key={tab} id={tab} />
  const shown = tab ?? (all ? 'providers' : 'models')
  const tabs = { ...all && { providers: 'Providers' }, models: 'Models', aliases: 'Aliases' }
  return <section>
    <header className="page-head"><h1>{all ? 'Providers' : 'Models'}</h1>{change && shown === 'providers' && <Button asChild><a href="#providers?add=1"><Plus />Add provider</a></Button>}{change && shown === 'aliases' && <Button onClick={() => ask({ kind: 'alias' })}><Plus />New alias</Button>}</header>
    <nav className="tabs" aria-label="Providers">{Object.entries(tabs).map(([id, label]) => <a key={id} href={id === 'providers' ? '#providers' : `#providers/${id}`} aria-current={id === shown ? 'page' : undefined}>{label}</a>)}</nav>
    {shown === 'models' ? <Models provider={query.provider} free={!!query.free} /> : shown === 'aliases' ? <Aliases /> : <All />}
    {!!query.add && change && <AddProvider close={() => { location.replace('#providers') }} />}
  </section>
}
function All() {
  const compact = useCompact()
  const { zone, may } = useControl()
  const list = useGet<Provider[]>('providers', { every: 15_000 })
  const about = ({ accounts, address }: Provider) => accounts.length > 1 ? accounts.some(a => !a.enabled) ? `${accounts.filter(a => a.enabled).length} of ${plural(accounts.length, 'account')}` : plural(accounts.length, 'account') : accounts[0]?.source ? accounts[0].name : accounts[0]?.tail ? `…${accounts[0].tail}` : address
  return <Loaded of={list} rows={5}>{all => !all.length ? <Empty action={may('manage_providers') && <Button asChild><a href="#providers?add=1"><Plus />Add provider</a></Button>}>A provider answers the requests: Anthropic, OpenAI or a server of your own.</Empty> : compact ?
    <ul className="rows list">{all.map(p => { const { text, tone } = statusOf(p, zone); return <RightClick key={p.id} content={kit => <ProviderItems of={p} last={all.length} kit={kit} />}><li><Logo of={p.id} kind={p.kind} /><a className="cover two grow" href={`#providers/${p.id}`}><strong>{p.name}</strong><small><Status tone={tone}>{text}</Status></small></a>
      <ProviderSwitch of={p} /><More label={`Actions for ${p.name}`} content={kit => <ProviderItems of={p} last={all.length} kit={kit} />} /></li></RightClick> })}</ul> :
    <div className="table-scroll"><table className="data-table provider-table" aria-label="Providers"><thead><tr>{['Provider', 'Now', 'Last 24 hours', 'Requests', 'First token', 'This month', 'On', ''].map(h => <th key={h} scope="col">{h || <span className="sr-only">Actions</span>}</th>)}</tr></thead>
      <tbody>{all.map(p => { const { text, tone } = statusOf(p, zone); return <RightClick key={p.id} content={kit => <ProviderItems of={p} last={all.length} kit={kit} />}><tr onClick={() => { location.hash = `providers/${p.id}` }}>
        <th scope="row"><span className="named"><Logo of={p.id} kind={p.kind} /><a className="two" href={`#providers/${p.id}`} onClick={e => e.stopPropagation()}><strong>{p.name}</strong><small>{about(p)}</small></a></span></th>
        <td><Status tone={tone}>{text}</Status></td><td><Health of={p.health} /></td><td>{p.day.requests ? count(p.day.requests) : ''}</td><td>{p.day.first_token_ms ? duration(p.day.first_token_ms.p50) : ''}</td>
        <td><span className="two"><span>{!p.month.requests ? '' : spent(p.month) ?? 'Unknown'}</span>{p.billing === 'subscription' && !!p.month.cost_nusd && <small>on subscription</small>}</span></td><td><ProviderSwitch of={p} /></td>
        <td onClick={e => e.stopPropagation()}><More label={`Actions for ${p.name}`} content={kit => <ProviderItems of={p} last={all.length} kit={kit} />} /></td></tr></RightClick> })}</tbody></table></div>}</Loaded>
}
function AddProvider({ close }: { close: () => void }) {
  const [chosen, choose] = useState<Preset | string>()
  return <Modal title="Add a provider" close={close}>{chosen === undefined ? <Presets choose={choose} /> : <ProviderForm of={chosen} done={p => { location.replace(`#providers/${p.id}`) }} back={() => choose(undefined)} />}</Modal>
}
