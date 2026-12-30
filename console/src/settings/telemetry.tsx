import { Pencil, Plus, Send, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useGet, useSend } from '@/api/client'
import { events, type Channel, type Event, type Tried } from '@/api/types'
import { useControl } from '@/app/control'
import { listed } from '@/lib/words'
import { Button, Empty, Input, isOutside, Loaded, Outside, Segments, Snippet, Status, Submit, Switch } from '@/ui'
import { Group } from '@/ui/group'
import { ActionItems, More } from '@/ui/menu'
import { Ask } from '@/ui/modal'
import { isAddress, Typed, useSettings } from './settings'

export const eventNames: Record<Event, string> = { limit_near: 'Limit at 80%', limit_reached: 'Limit used up', provider_in_trouble: 'Provider in trouble', account_refused: 'Provider key refused or out of money', key_expires: 'Key expires in 3 days', project_expires: 'Project ends in 3 days', backup_late: 'No backup made', disk_low: 'Disk nearly full' }
export function Channels() {
  const { say } = useControl()
  const channels = useGet<Channel[]>('channels')
  const send = useSend(), test = useSend<Tried>()
  const [asking, ask] = useState<'new' | Channel>()
  const failed = { onError: (e: Error) => say({ text: e.message, failed: true }) }
  const button = <Button variant="outline" onClick={() => ask('new')}><Plus />Add channel</Button>
  const about = (c: Channel) => c.events.length === events.length ? 'Everything' : listed.format(c.events.map((e, i) => i ? eventNames[e][0].toLowerCase() + eventNames[e].slice(1) : eventNames[e]))
  return <>
    <Loaded of={channels}>{list => !list.length ? <Empty action={button}>Slack or any address of yours hears when a provider fails, a limit is reached or a backup is missing.</Empty> : <Group title="Who is told" action={button}>{list.map(c => <li key={c.id}>
      <span className="two grow"><strong>{c.name}</strong><small className="wrap">{about(c)}</small>{c.last_error && <small className="wrap text-danger">{c.last_error}</small>}</span>{c.last_error && <Status tone="danger">Failing</Status>}
      <Switch checked={c.enabled} disabled={send.isPending} aria-label={`Use ${c.name}`} onCheckedChange={enabled => send.mutate({ method: 'PATCH', path: `channels/${c.id}`, body: { enabled } }, failed)} />
      <More label={`Actions for ${c.name}`} content={kit => <ActionItems kit={kit} actions={[{ label: 'Send a test', icon: Send, run: () => test.mutate({ method: 'POST', path: `channels/${c.id}/test` }, { onSuccess: r => say(r.ok ? { text: `${c.name} received a test` } : { text: r.message ?? 'It did not arrive.', failed: true }), ...failed }) },
        { label: 'Change', icon: Pencil, run: () => ask(c) }, { label: 'Delete', icon: Trash2, danger: true, run: () => send.mutate({ method: 'DELETE', path: `channels/${c.id}` }, { onSuccess: () => say({ text: `${c.name} is deleted` }), ...failed }) }]} />} /></li>)}</Group>}</Loaded>
    {asking && <ChannelDialog of={asking === 'new' ? undefined : asking} close={() => ask(undefined)} />}
  </>
}
function ChannelDialog({ of, close }: { of?: Channel; close: () => void }) {
  const send = useSend()
  const [kind, setKind] = useState<Channel['kind']>(of?.kind ?? 'slack'), [name, setName] = useState(of?.name ?? ''), [url, setUrl] = useState(''), [chosen, choose] = useState<Event[]>(of?.events ?? [...events])
  return <Ask title={of ? `Change ${of.name}` : 'Add a channel'} button={of ? 'Save' : 'Add'} ready={!!name.trim() && !!chosen.length && (isAddress(url.trim()) || isOutside(url.trim()) || !!of && !url)} busy={send.isPending} error={send.error} close={close}
    submit={() => send.mutate({ method: of ? 'PATCH' : 'POST', path: `channels${of ? `/${of.id}` : ''}`, body: { name: name.trim(), events: events.filter(e => chosen.includes(e)), ...!of && { kind }, ...url && { url: url.trim() } } }, { onSuccess: close })}>
    {!of && <Segments label="Kind" options={{ slack: 'Slack', webhook: 'Webhook' }} value={kind} choose={setKind} />}
    <label className="field">Name<Input value={name} maxLength={60} placeholder={kind === 'slack' ? '#llm-alerts' : 'On-call'} autoComplete="off" onChange={e => setName(e.target.value)} /></label>
    <label className="field">{kind === 'slack' ? 'Incoming webhook of Slack' : 'Address'}<Input value={url} placeholder={of ? 'Saved' : kind === 'slack' ? 'https://hooks.slack.com/services/…' : 'https://…'} autoComplete="off" spellCheck={false} onChange={e => setUrl(e.target.value)} /><Outside /></label>
    <fieldset className="field"><legend>Tell about</legend><div className="toggles">{events.map(e => <button key={e} type="button" aria-pressed={chosen.includes(e)} onClick={() => choose(on => on.includes(e) ? on.filter(x => x !== e) : [...on, e])}>{eventNames[e]}</button>)}</div></fieldset>
  </Ask>
}
export function Telemetry() {
  const { say, may, state: { public_url } } = useControl()
  const { settings, save, busy } = useSettings()
  const test = useSend<Tried>()
  const { host, protocol } = new URL(public_url)
  return <Loaded of={settings} rows={4}>{s => <>
    <section className="group"><div className="block-head"><h2>OpenTelemetry</h2>{s.otlp_url && <form onSubmit={e => { e.preventDefault(); test.mutate({ method: 'POST', path: 'settings/otlp/test' }, { onSuccess: r => say(r.ok ? { text: 'A test trace has arrived' } : { text: r.message ?? 'It did not arrive.', failed: true }), onError: e => say({ text: e.message, failed: true }) }) }}><Submit quiet busy={test.isPending}>Send a test</Submit></form>}</div>
      <div className="grid gap-5">
        <Typed key={s.otlp_url} label="Address" value={s.otlp_url} placeholder="https://otlp.example.com" check={v => !v || isAddress(v)} busy={busy} save={otlp_url => save({ otlp_url })} note={s.otlp_error ? <span className="text-danger">{s.otlp_error}</span> : 'One trace for every request, without prompts and answers. Leave it empty to send nothing'} />
        <Typed key={`headers ${s.otlp_headers_set}`} label="Headers" type="password" value="" placeholder={s.otlp_headers_set ? 'Saved' : 'authorization=Bearer …'} busy={busy} save={otlp_headers => save({ otlp_headers }, () => say({ text: 'The headers are saved' }))} />
        {may('read_text') && <label className="choice">Send recorded text too<Switch checked={s.otlp_texts} disabled={busy || !s.otlp_url} onCheckedChange={otlp_texts => save({ otlp_texts })} /></label>}
      </div></section>
    <section className="group"><div className="block-head"><h2>Prometheus</h2></div>
      <Snippet block value={`scrape_configs:\n  - job_name: intersection\n    scheme: ${protocol.slice(0, -1)}\n    authorization:\n      credentials: ixa_…\n    static_configs:\n      - targets: ["${host}"]`} />
      <p className="table-note">Any API token that sees everything will do. {may('manage_settings') && <a className="link" href="#settings/tokens">Make one</a>}</p></section></>}</Loaded>
}
