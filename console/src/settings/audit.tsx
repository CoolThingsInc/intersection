import { Download, X } from 'lucide-react'
import { useDeferredValue, useState } from 'react'
import { query as search, usePages, useGet } from '@/api/client'
import type { AccessRule, Deed, LimitInput, Named, OpenProvider, Provider } from '@/api/types'
import { useControl } from '@/app/control'
import { modelsText, providersText } from '@/lib/access'
import { saveTable } from '@/lib/save'
import { fullTime, startedAt, until } from '@/lib/time'
import { limitText, listed } from '@/lib/words'
import { Button, Empty, IconButton, Loaded, SearchField } from '@/ui'
import { Older } from '@/ui/older'
import { useCompact } from '@/ui/viewport'
import { changesOf, halves, ruleText } from './changes'
import { eventNames } from './telemetry'

const verbs: Record<string, string> = { create: 'added', change: 'changed', delete: 'deleted', connect: 'connected', stop: 'stopped', invite: 'invited', sign_in: 'signed in', sign_in_failed: 'failed to sign in', sign_out: 'signed out', make_link: 'made a sign-in link for', read: 'read the text of', copy: 'copied', try: 'tried' }
const kinds: Record<string, string> = { key: 'key', project: 'project', person: '', provider: 'provider', account: 'account', alias: 'alias', price: 'price', sign_in: 'sign-in', token: 'token', channel: 'channel', device: 'device', invite: 'invitation', request: 'request', address: '', settings: '' }
const pageOf: Record<string, string> = { key: 'keys', project: 'projects', person: 'people', request: 'requests', provider: 'providers' }
const fields: Record<string, string> = { recording_until: 'recorded until', expires_at: 'expires', pays_alone: 'pays alone', most_at_once: 'requests at once', proxy_password: 'password of the proxy', time_zone: 'time zone', public_url: 'address', request_days: 'days to keep requests', text_days: 'days to keep text', own_keys: 'members make their own keys', member_limit_nusd: 'limit for each member', client_id: 'client ID', connected: 'signs in with', default_role: 'role of everyone else', active: 'may sign in', way: 'with' }
function shown(value: unknown, zone: string): string {
  if (value === null || value === undefined || value === '') return 'nothing'
  if (typeof value === 'boolean') return value ? 'on' : 'off'
  if (Array.isArray(value) && value.length && value.every(v => v in eventNames)) return listed.format(value.map(v => eventNames[v as keyof typeof eventNames].toLowerCase()))
  if (Array.isArray(value)) return value.length ? listed.format(value.map(v => v && typeof v === 'object' && 'amount' in v ? limitText(v as LimitInput) : v && typeof v === 'object' ? Object.values(v).filter(Boolean).join(' ') : String(v))) : 'none'
  if (typeof value === 'string') return /^\d{4}-\d\d-\d\dT/.test(value) ? until(value, zone) : value
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}
const opens = /^(providers|models)( for every member)?$/
function Changes({ of }: { of: Deed }) {
  const { zone } = useControl()
  const all = changesOf(of)
  const { data: providers } = useGet<Provider[]>(all.some(([f]) => f.startsWith('providers') || halves[f]) && 'providers')
  const list = (field: string, value: unknown) => (field.startsWith('providers') ? providersText(value as OpenProvider[] | null, providers) : modelsText(value as string[] | null)).replace(/^(All|None)$/, w => w.toLowerCase())
  return all.length ? <small className="wrap">{all.map(([field, [was, now]], i) => <span key={field}>{!!i && '; '}{halves[field] ? ruleText(field, now as AccessRule | null, list) : field === 'password' ? now === false ? 'password removed' : 'a new password' : field === 'origin' && now === 'scim' ? 'managed by the directory from now on' : field === 'result' ? `It ${shown(now, zone)}` : opens.test(field) && of.target.kind !== 'provider' && of.target.kind !== 'account' ? `${field}: ${of.action === 'create' ? '' : `${list(field, was)} → `}${list(field, now)}` : <>{fields[field] ?? field.replaceAll('_', ' ')}: {of.action === 'create' || was === null || was === undefined ? shown(now, zone) : of.action === 'delete' ? shown(was, zone) : `${shown(was, zone)} → ${shown(now, zone)}`}</>}</span>)}</small> : null
}
function Did({ of: { actor: who, action, target: what, changes } }: { of: Deed }) {
  // Some things have no name of their own.
  const actor = who.kind === 'device' && who.name === who.id ? { ...who, name: 'A computer' } : who
  const target = what.kind === 'invite' && what.name === what.id ? { ...what, name: String(changes.email?.find(Boolean) ?? what.name) } : what
  const own = actor.id === target.id && target.kind === 'person' || /^sign_/.test(action), page = pageOf[target.kind]
  const name = page ? <a className="link" href={`#${page}/${target.id}`}>{target.name}</a> : target.name
  // A person makes a secret, a computer connects itself.
  if (target.kind === 'device' && actor.kind !== 'device' && action !== 'delete') return <span>{actor.name} {action === 'create' ? 'made' : verbs[action] ?? action} the secret {target.name}</span>
  // Single sign-on lets a person in: the person is who signed in.
  if (own) return <span>{target.kind === 'person' ? name : actor.name} {verbs[action] ?? action}{actor.id !== target.id && ` with ${actor.name}`}</span>
  return <span>{actor.name} {verbs[action] ?? action.replaceAll('_', ' ')} {target.kind === 'settings' ? 'the settings' : <>{action === 'invite' ? '' : kinds[target.kind] ?? target.kind} {name}</>}{action === 'try' && ' for a new provider'}</span>
}
export function AuditLog({ query }: { query: Record<string, string> }) {
  const compact = useCompact()
  const { zone, say } = useControl()
  const [text, setText] = useState('')
  const find = useDeferredValue(text.trim()), { person } = query
  const pages = usePages<Deed>('audit', { search: find, person }, 30_000)
  const { data: who } = useGet<Named>(!!person && `people/${person}`)
  return <>
    <div className="bar"><SearchField label="Name or action" value={text} onChange={setText} />{person && <a className="chip" href="#settings/audit">{who?.name ?? person}<X /></a>}
      <IconButton label="Download as CSV" className="ml-auto" onClick={() => void saveTable('audit', `audit${search({ search: find, person, limit: 10_000 })}`).catch((e: Error) => say({ text: e.message, failed: true }))}><Download /></IconButton></div>
    <Loaded of={{ ...pages, data: pages.items } as never} rows={8}>{(list: Deed[]) => !list.length ? <Empty action={find || person ? <Button variant="ghost" onClick={() => { setText(''); location.replace('#settings/audit') }}>Clear filters</Button> : undefined}>{find || person ? 'Nothing found.' : 'Nothing has happened yet.'}</Empty> : <>
      <ol className="rows deeds">{list.map(d => <li key={d.id}><span className="two grow"><Did of={d} /><Changes of={d} /></span>{!compact && d.address && <small>{d.address}</small>}<time dateTime={d.at} title={fullTime(d.at, zone)}>{startedAt(d.at, zone)}</time></li>)}</ol>
      <Older pages={pages} shown={list.length} label="Show older" /></>}</Loaded>
  </>
}
