import { Captions } from 'lucide-react'
import { useState } from 'react'
import { useGet, useSend } from '@/api/client'
import type { Device, Key, Limit } from '@/api/types'
import { useControl } from '@/app/control'
import { to } from '@/app/route'
import { LimitLabel, LimitText, LimitTexts, pathOf } from '@/limits/limit'
import { AccessRows } from '@/providers/access'
import { ago, until } from '@/lib/time'
import { count, fullest, money, spent } from '@/lib/words'
import { Button, Loaded, Status } from '@/ui'
import { PageHead } from '@/ui/back'
import { Group } from '@/ui/group'
import { Menu, More } from '@/ui/menu'
import { KeySwitch } from './keys'
import { CopyKey } from './copy'
import { ExpiryItems, KeyItems, useMayChange } from './menu'
import { usedBy } from './programs'
import { statusOf } from './status'

export function KeyPage({ id }: { id: string }) {
  const key = useGet<Key>(`keys/${id}`, { every: 10_000 })
  return <section className="narrow"><Loaded of={key} rows={6}>{k => <One of={k} />}</Loaded></section>
}
function One({ of: k }: { of: Key }) {
  const { zone, may, ask, say, state: { me } } = useControl()
  const mayChange = useMayChange(), change = mayChange(k), rules = mayChange(k, true), all = may('see_all')
  const { data: owner } = useGet<{ limits: Limit[] }>((all || k.owner.kind === 'project') && pathOf(k.owner))
  const send = useSend()
  const { text, tone, small } = statusOf(k, zone)
  const above = owner && fullest(owner.limits)
  const recording = k.recording_until && Date.parse(k.recording_until) > Date.now()
  return <>
    <PageHead back={all ? 'Keys' : 'My keys'} to="#keys" title={k.name} about={<><Status tone={tone}>{text}</Status>{small && <small>{small}</small>}</>}>
      {change && <Button onClick={() => ask({ kind: 'connect', id: k.id })}>Connect</Button>}<KeySwitch of={k} off={!change} /><More label={`Actions for ${k.name}`} content={kit => <KeyItems of={k} kit={kit} />} /></PageHead>
    <Group title="Use">
      <li><strong className="grow">Belongs to</strong>{all ? <a className="link" href={`#${pathOf(k.owner)}`}>{k.owner.name}</a> : <span>{k.owner.name}</span>}</li>
      <li><strong className="grow">This month</strong>{!!k.month.subscription_nusd && <small>{k.month.subscription_nusd === k.month.cost_nusd ? 'On subscription' : `${money(k.month.subscription_nusd)} on subscription`}</small>}<a className="link num" href={to('usage', { key: k.id, by: 'model' })}>{spent(k.month) ?? 'Unknown'}</a></li>
      <li><strong className="grow">Requests</strong><a className="link num" href={to('requests', { key: k.id })}>{count(k.month.requests)}</a></li>
    </Group>
    <Group title="Rules">
      <li><LimitLabel limits={k.limits} /><LimitTexts limits={k.limits} />{rules && <Button variant="outline" onClick={() => ask({ kind: 'limit', of: { kind: 'key', id: k.id, name: k.name } })}>Change</Button>}</li>
      {above && <li><strong className="grow">Limit of {k.owner.name}</strong><LimitText limit={above} />{may('manage_all') && <Button variant="outline" onClick={() => ask({ kind: 'limit', of: k.owner })}>Change</Button>}</li>}
      <AccessRows of={{ kind: 'key', id: k.id, name: k.name }} rule={k} above={k.owner_access} note={k.owner.id === me.id ? 'As for all your keys' : `As for ${k.owner.name}`} change={rules} />
      <li><strong className="grow">Expires</strong><span>{k.expires_at ? until(k.expires_at, zone) : 'Never'}</span>{rules && <Menu trigger={<Button variant="outline">Change</Button>} content={kit => <ExpiryItems of={{ path: `keys/${k.id}`, name: k.name, expires_at: k.expires_at }} kit={kit} />} />}</li>
      {may('read_text') && <li><span className="two grow"><strong>Text of requests</strong>{recording && <small>Recorded until {until(k.recording_until!, zone)}</small>}</span>{!recording && <span>Not recorded</span>}
        {recording ? <Button variant="outline" disabled={send.isPending} onClick={() => send.mutate({ method: 'PATCH', path: `keys/${k.id}`, body: { recording_until: null } }, { onError: e => say({ text: e.message, failed: true }) })}>Stop</Button> : <Button variant="outline" onClick={() => ask({ kind: 'record', of: k })}><Captions />Record</Button>}</li>}
    </Group>
    <Devices of={k} change={change} />
  </>
}
function Devices({ of, change }: { of: Key; change: boolean }) {
  const { id, devices } = of
  const { zone, say, ask: open } = useControl()
  const send = useSend()
  const [sure, ask] = useState<string>()
  const about = (d: Device) => { const { tools, tail, last_used_at, created_at } = d; return [tools.length ? usedBy(d) : `…${tail}`, last_used_at ? `used ${ago(last_used_at, zone)}` : `added ${until(created_at, zone)}`].join(' · ') }
  function disconnect({ id: device, name, last_used_at }: Device) {
    // Something is working through it right now.
    if (sure !== device && last_used_at && Date.parse(last_used_at) > Date.now() - 300_000) { ask(device); return }
    send.mutate({ method: 'DELETE', path: `keys/${id}/devices/${device}` }, { onSuccess: () => say({ text: `${name} is disconnected` }), onError: e => say({ text: e.message, failed: true }) })
  }
  return <Group title="Devices">{devices.length ? devices.map(d => <li key={d.id} className="device"><span className="two grow"><strong>{d.name}</strong><small className="wrap">{about(d)}</small></span>
    {d.kept && <CopyKey of={of} device={d} />}{change && !!d.tools.length && <Button variant="outline" onClick={() => open({ kind: 'connect', id, device: d })}>Set up again</Button>}
    {change && <Button variant={sure === d.id ? 'destructive' : 'outline'} disabled={send.isPending} onClick={() => disconnect(d)}>{sure === d.id ? 'Disconnect now?' : 'Disconnect'}</Button>}</li>) : <li className="text-muted">Nothing uses this key.</li>}</Group>
}
