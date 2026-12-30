import { ChevronLeft, ChevronRight, LoaderCircle } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { useGet, useSend } from '@/api/client'
import type { Backup, Permission, Settings as All } from '@/api/types'
import { useControl } from '@/app/control'
import type { Route } from '@/app/route'
import { clock, ownZone, zones } from '@/lib/calendar'
import { elsewhere, moment, placeOf, until } from '@/lib/time'
import { bytes, listed } from '@/lib/words'
import { Button, CopyButton, Empty, Input, Loaded, Notice, Status, Switch } from '@/ui'
import { Group } from '@/ui/group'
import { AuditLog } from './audit'
import { ConnectionPage, SignInSettings } from './connections'
import { MemberSettings } from './members'
import { Channels, Telemetry } from './telemetry'
import { Tokens } from './tokens'

const pages: Record<string, [label: string, needs: Permission]> = {
  general: ['General', 'manage_settings'], 'sign-in': ['Sign-in', 'manage_settings'], members: ['Members', 'manage_settings'], tokens: ['API tokens', 'manage_settings'], notifications: ['Notifications', 'manage_telemetry'],
  telemetry: ['Telemetry', 'manage_telemetry'], storage: ['Storage', 'manage_settings'], backups: ['Backups', 'manage_settings'], audit: ['Audit log', 'see_all'],
}
export function Settings({ route: { rest: [asked, item], query } }: { route: Route }) {
  const { may, state: { ask } } = useControl()
  const open = Object.entries(pages).filter(([, [, needs]]) => may(needs))
  const page = asked ?? open[0]?.[0]
  const allowed = open.some(([id]) => id === page), known = page && page in pages
  const link = ([id, [label]]: typeof open[number], arrow?: boolean) => <a key={id} href={`#settings/${id}`} aria-current={!arrow && id === page ? 'page' : undefined}>{label}{arrow && <ChevronRight aria-hidden />}</a>
  const denied = <Empty>{known ? pages[page][1] === 'manage_settings' ? 'Only owners can open this.' : `Only owners and admins can open this${ask.length ? `: ${listed.format(ask)}` : ''}.` : 'There is no such page.'}</Empty>
  const only = open.length === 1
  if (only) return <section>{allowed ? <><header className="page-head"><h1>{pages[page!][0]}</h1></header><Body page={page!} item={item} query={query} /></> : denied}</section>
  return <section className="settings" data-list={!asked || undefined}>
    <nav className="settings-nav" aria-label="Settings"><h1>Settings</h1>{open.map(p => link(p))}</nav>
    <nav className="settings-menu" aria-label="Settings"><h1>Settings</h1>{open.map(p => link(p, true))}</nav>
    <div className="settings-page" data-wide={page === 'audit' || undefined}>{!allowed ? denied : item && page === 'sign-in' ? <ConnectionPage key={item} id={item} /> : <><header className="page-head"><a className="settings-back" href="#settings" aria-label="Settings"><ChevronLeft /></a><h1>{pages[page!][0]}</h1></header><Body page={page!} item={item} query={query} /></>}</div>
  </section>
}
function Body({ page, query }: { page: string; item?: string; query: Record<string, string> }): ReactNode {
  switch (page) {
    case 'general': return <General />
    case 'sign-in': return <SignInSettings />
    case 'members': return <MemberSettings />
    case 'tokens': return <Tokens />
    case 'notifications': return <Channels />
    case 'telemetry': return <Telemetry />
    case 'storage': return <Storage />
    case 'backups': return <Backups />
    default: return <AuditLog query={query} />
  }
}
// A switch or a list saves itself, a typed value waits for its button.
export function useSettings() {
  const { say } = useControl()
  const settings = useGet<All>('settings')
  const send = useSend<All>()
  const save = (body: Partial<All> & { otlp_headers?: string }, done?: () => void) => send.mutate({ method: 'PATCH', path: 'settings', body }, { onSuccess: done, onError: e => say({ text: e.message, failed: true }) })
  return { settings, save, busy: send.isPending, sent: send.isPending ? send.variables.body as Partial<All> : undefined }
}
export function Typed({ label, note, value, placeholder, check = v => !!v, save, busy, type = 'text' }: { label: string; note?: ReactNode; value: string; placeholder?: string; check?: (v: string) => boolean; save: (v: string) => void; busy: boolean; type?: string }) {
  const [typed, set] = useState<string>()
  const next = (typed ?? value).trim(), changed = typed !== undefined && next !== value
  const submit = (e: FormEvent) => { e.preventDefault(); if (changed && check(next) && !busy) save(next) }
  return <form className="typed" onSubmit={submit}><label className="field">{label}<Input type={type} value={typed ?? value} placeholder={placeholder} autoComplete="off" spellCheck={false} onChange={e => set(e.target.value)} />{note && <small>{note}</small>}</label>
    {changed && <Button type="submit" disabled={busy || !check(next)}>{busy && <LoaderCircle className="animate-spin" />}Save</Button>}</form>
}
export const isAddress = (v: string) => { try { return /^https?:$/.test(new URL(v).protocol) } catch { return false } }
function General() {
  const { state: { version } } = useControl()
  const { settings, save, busy } = useSettings()
  const newer = useGet<{ version: string; newer: string | null }>('version')
  return <Loaded of={settings} rows={4}>{s => <>
    <div className="grid gap-5">
      <Typed key={s.name} label="Name" value={s.name} busy={busy} save={name => save({ name })} note="People see it when they sign in and when they connect a computer" />
      <Typed key={s.public_url} label="Address" value={s.public_url} busy={busy} check={isAddress} save={v => save({ public_url: v.replace(/\/$/, '') })} note="Links in errors and in the connect line lead here" />
      <label className="field">Time zone<select value={s.time_zone} disabled={busy} onChange={e => save({ time_zone: e.target.value })}>{[...new Set([s.time_zone, ...zones()])].map(z => <option key={z} value={z}>{z.replaceAll('_', ' ')}</option>)}</select><small>Days, months, limits and all times here follow this clock{elsewhere(s.time_zone) && `. Yours is ${placeOf(ownZone())}`}</small></label>
    </div>
    <Group title="This installation">
      <li><span className="two grow"><strong>Fetch new prices every day</strong><small className="wrap">The only thing it asks the internet for by itself</small></span><Switch checked={s.fresh_prices} disabled={busy} aria-label="Fetch new prices every day" onCheckedChange={fresh_prices => save({ fresh_prices })} /></li>
      <li><strong className="grow">Version</strong><span>{version}</span>{newer.data?.newer && <a className="link" href="/docs/upgrade">{newer.data.newer} is out</a>}</li>
    </Group></>}</Loaded>
}
const spans = [1, 3, 7, 14, 30, 90, 180, 365]
const spanText = (n: number) => n === 365 ? '1 year' : n === 1 ? '1 day' : `${n} days`
function Storage() {
  const { say } = useControl()
  const { settings, save, busy } = useSettings()
  const days = (label: string, note: string, value: number, choices: number[], change: (n: number) => void) => <li><span className="two grow"><strong>{label}</strong><small className="wrap">{note}</small></span>
    <select className="settings-role" aria-label={label} value={value} disabled={busy} onChange={e => change(Number(e.target.value))}>{[...new Set([...choices, value])].sort((a, b) => a - b).map(n => <option key={n} value={n}>{spanText(n)}</option>)}</select></li>
  return <Loaded of={settings} rows={2}>{s => <Group title="How long to keep">
    {days('Requests', 'Totals by day are kept for good, so usage and limits do not depend on this', s.request_days, spans.filter(n => n >= 7), request_days => save({ request_days }, () => say({ text: `Requests are deleted after ${spanText(request_days)}` })))}
    {days('Recorded text', 'Prompts and answers of keys that are being recorded', s.text_days, spans.filter(n => n <= 30), text_days => save({ text_days }, () => say({ text: `Recorded text is deleted after ${spanText(text_days)}` })))}
  </Group>}</Loaded>
}
function Backups() {
  const backups = useGet<Backup[]>('backups', { every: 60_000 })
  const send = useSend<Backup>()
  const { say, zone } = useControl()
  return <>{send.error && <Notice error={send.error} />}<Loaded of={backups} rows={5}>{list => <Group title="Copies of the database" action={<Button variant="outline" disabled={send.isPending} onClick={() => send.mutate({ method: 'POST', path: 'backups' }, { onSuccess: () => say({ text: 'The backup is ready' }) })}>{send.isPending && <LoaderCircle className="animate-spin" />}Back up now</Button>}>
    {list.map(b => <li key={b.name}><span className="two grow"><strong>{until(b.at, zone) === clock(Date.parse(b.at), zone) ? `Today, ${until(b.at, zone)}` : moment(b.at, zone)}</strong><small>{b.name}, {bytes(b.bytes)}</small></span>{!b.ok && <Status tone="danger">Damaged</Status>}{b.ok && <CopyButton value={`ix restore ${b.name}`} label="Copy the command that restores it" />}</li>)}
    {!list.length && <li className="text-muted">The first one is made within an hour.</li>}</Group>}</Loaded>
    <p className="table-note">One is made every hour. Recorded text and the secret key are not in them. <a className="link" href="/docs/upgrade#backup">How to restore</a></p></>
}
