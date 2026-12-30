import { useState, type ReactNode } from 'react'
import { useControl } from '@/app/control'
import { Input, Outside } from '@/ui'

// What proves us to a provider: a key, or something that the gateway gets keys with. All of it goes to the server as one secret.
type Way = 'key' | 'client' | 'machine' | 'iam'
type Field = { name: string; label: string; hint?: string; hidden?: boolean; optional?: boolean; fits?: RegExp }
const role: Field = { name: 'role_arn', label: 'Role to take on, if any', hint: 'arn:aws:iam::123456789012:role/gateway', optional: true, fits: /^arn:\S+:role\/\S+$/ }
const fields: Record<Exclude<Way, 'key'>, Field[]> = {
  client: [
    { name: 'token_url', label: 'Token address', hint: 'https://login.example.com/oauth2/token', fits: /^https?:\/\/\S+$/ },
    { name: 'client_id', label: 'Client ID' },
    { name: 'client_secret', label: 'Client secret', hidden: true },
    { name: 'scope', label: 'Scope, if it needs one', optional: true },
  ],
  machine: [role],
  iam: [{ name: 'access_key_id', label: 'Access key ID', hint: 'AKIA…' }, { name: 'secret_access_key', label: 'Secret access key', hidden: true }, role],
}
// Google's file goes in as it is, so it stands in the place of a key.
const clouds = {
  aws: { key: 'An API key of Bedrock', iam: 'An access key of IAM', machine: 'The role of this machine' },
  google: { key: 'The key of a service account', machine: 'The account of this machine' },
} satisfies Record<string, Partial<Record<Way, string>>>
type Cloud = keyof typeof clouds
export const cloudOf = (address: string, preset?: string): Cloud | undefined => preset === 'bedrock' || /^https:\/\/[^/]+\.(amazonaws\.com(\.cn)?|api\.aws)(\/|$)/i.test(address.trim()) ? 'aws' : preset === 'vertex' || /^https:\/\/([\w-]+-)?aiplatform(\.\w+\.rep)?\.googleapis\.com(\/|$)/i.test(address.trim()) ? 'google' : undefined
function secretOf(way: Exclude<Way, 'key'>, typed: Record<string, string>, cloud?: Cloud) {
  if (cloud === 'google') return JSON.stringify({ cloud })
  const given = fields[way].map(f => ({ ...f, value: (typed[f.name] ?? '').trim() }))
  if (given.some(f => f.value ? f.fits && !f.fits.test(f.value) : !f.optional)) return ''
  return JSON.stringify({ ...way !== 'client' && { cloud: 'aws' }, ...Object.fromEntries(given.filter(f => f.value).map(f => [f.name, f.value])) })
}
export function Secret({ label, placeholder, autoFocus, note, cloud, change }: { label: string; placeholder?: string; autoFocus?: boolean; note?: ReactNode; cloud?: Cloud; change: (secret: string) => void }) {
  const { may } = useControl()
  const [way, setWay] = useState<Way>('key'), [key, setKey] = useState(''), [typed, setTyped] = useState<Record<string, string>>({})
  const turn = (next: Way) => { setWay(next); change(next === 'key' ? key.trim() : secretOf(next, typed, cloud)) }
  const put = (name: string, value: string) => { const next = { ...typed, [name]: value }; setTyped(next); change(secretOf(way as Exclude<Way, 'key'>, next, cloud)) }
  return <div className="grid gap-4">
    {cloud && <label className="field">Sign in with<select value={way} onChange={e => turn(e.target.value as Way)}>{Object.entries(clouds[cloud]).map(([id, text]) => (id !== 'machine' || may('manage_settings')) && <option key={id} value={id}>{text}</option>)}</select></label>}
    {way === 'key' ? <label className="field">{cloud === 'google' ? 'Its file, in JSON' : label}<Input type="password" name="provider-key" autoFocus={autoFocus} autoComplete="new-password" spellCheck={false} value={key} placeholder={placeholder} onChange={e => { setKey(e.target.value); change(e.target.value.trim()) }} />{note}<Outside /></label>
      : (cloud === 'google' ? [] : fields[way]).map((f, i) => <label className="field" key={f.name}>{f.label}<Input type={f.hidden ? 'password' : 'text'} autoFocus={!i && !f.optional} autoComplete={f.hidden ? 'new-password' : 'off'} spellCheck={false} value={typed[f.name] ?? ''} placeholder={f.hint} onChange={e => put(f.name, e.target.value)} /></label>)}
    {!cloud && <div className="field">{way === 'client' && <small>The gateway gets a new key with these before the old one ends.</small>}<button type="button" className="link w-fit text-label" onClick={() => turn(way === 'key' ? 'client' : 'key')}>{way === 'key' ? 'Use a client ID instead' : 'Use a key instead'}</button></div>}
  </div>
}
