import { useState } from 'react'
import { useSend } from '@/api/client'
import { formats, type Account, type Billing, type Format, type Provider, type Test } from '@/api/types'
import { useControl, useSaved } from '@/app/control'
import { formatNames, originOf, paid, share } from '@/lib/words'
import { Input, Outside, Switch } from '@/ui'
import { Ask } from '@/ui/modal'
import { Allowed } from './allowed'
import { Result } from './provider'
import { cloudOf, Secret } from './secret'
import { WayFields, wayFrom, wayOf } from './way'

export function AccountDialog({ provider, of: a, close }: { provider: Provider; of?: Account; close: () => void }) {
  const send = useSend(), saved = useSaved(close), test = useSend<Test>()
  const free = ['Main', 'Reserve'].find(n => !provider.accounts.some(x => x.name === n)) ?? `Reserve ${provider.accounts.length}`
  const lost = a?.state === 'needs_key', [keyless, leave] = useState(false)
  const [name, setName] = useState(a?.name ?? free), [secret, setSecret] = useState(''), [weight, setWeight] = useState(String(a?.weight ?? 1))
  const [models, allow] = useState(a?.models ?? null)
  const parts = Number(weight), typed = secret.trim(), others = provider.accounts.length > (a ? 1 : 0)
  const rest = provider.accounts.filter(x => x.enabled && x.id !== a?.id).reduce((n, x) => n + x.weight, 0)
  const save = () => send.mutate({ method: a ? 'PATCH' : 'POST', path: `providers/${provider.id}/accounts${a ? `/${a.id}` : ''}`, body: { name: name.trim(), weight: parts, models, ...(typed || keyless) && { secret: keyless ? '' : typed } } }, { onSuccess: saved(!a ? `${provider.name} has another key, ${name.trim()}` : typed ? `${name.trim()} of ${provider.name} has its new key` : `${name.trim()} of ${provider.name} is saved`) })
  // A new key is tried first. When it fails, the second press saves it all the same.
  const check = () => test.mutate({ method: 'POST', path: 'providers/test', body: { id: provider.id, account: { secret: typed, models }, answer: true } }, { onSuccess: r => { if (r.ok) save() } })
  return <Ask title={a ? `Change ${a.name} of ${provider.name}` : `Add an account of ${provider.name}`} button={test.data && !test.data.ok ? 'Save anyway' : a ? 'Save' : 'Add'} ready={!!name.trim() && (!models || !!models.length) && Number.isInteger(parts) && parts >= 0 && !!weight.trim() && (!!a || !!typed)} busy={send.isPending || test.isPending} error={send.error ?? test.error} close={close} submit={() => { if (typed && !keyless && !test.data) check(); else save() }}>
    <label className="field">Name<Input value={name} maxLength={40} autoComplete="off" onChange={e => setName(e.target.value)} /></label>
    {!keyless && <Secret cloud={cloudOf(provider.address)} label={a && !lost ? 'New key' : 'API key'} autoFocus={lost || a?.state === 'refused'} placeholder={a ? a.tail === 'machine' ? 'Signs in as this machine' : a.tail ? `…${a.tail}` : a.source ?? '' : ''} change={next => { setSecret(next); test.reset() }} />}
    {lost && <label className="choice">This server asks for no key<Switch checked={keyless} onCheckedChange={leave} /></label>}
    {others && <label className="field">Share<Input inputMode="numeric" className="w-24" value={weight} onChange={e => setWeight(e.target.value)} /><small>{parts === 0 && weight.trim() ? 'Used only when the others do not work.' : `Gets ${share(parts / (parts + rest) || 0)} of requests. One conversation stays with one account. With 0 it is used only when the others do not work.`}</small></label>}
    <Allowed value={models} saved={a?.models ?? null} change={next => { allow(next); test.reset() }} provider={provider} />
    {test.data && <Result of={test.data} />}
  </Ask>
}
export function Connection({ of: p, close }: { of: Provider; close: () => void }) {
  const send = useSend(), saved = useSaved(close)
  const [address, setAddress] = useState(p.address), [billing, setBilling] = useState<Billing>(p.billing), [speaks, setSpeaks] = useState<Format[]>(p.formats), [prices, setPrices] = useState(p.prices)
  const [way, setWay] = useState(() => wayOf(p)), sent = wayFrom(way)
  // A key goes to the server that it was entered for, and to no other. Without TLS a proxy on the way reads it too.
  const [keys, setKeys] = useState<Record<string, string>>({}), to = originOf(address), read = way.by === 'proxy' && way.proxy.trim() !== p.proxy && /^http:/i.test(address), moved = !!to && to !== originOf(p.address) || !!to && read
  const held = p.accounts.filter(a => a.tail || a.source || a.state === 'needs_key')
  const accounts = moved ? held.flatMap(({ id }) => keys[id]?.trim() ? [{ id, secret: keys[id].trim() }] : []) : []
  // A provider with a price list of its own keeps it.
  const unlisted = (p.prices === null || p.prices === 'maker') && billing !== 'free'
  return <Ask title={`Connection to ${p.name}`} button="Save" ready={/^https?:\/\/\S+$/.test(address.trim()) && !!speaks.length && !!sent} busy={send.isPending} error={send.error} close={close} submit={() => send.mutate({ method: 'PATCH', path: `providers/${p.id}`, body: { address: address.trim(), billing, formats: speaks, ...sent, ...unlisted && { prices }, ...accounts.length && { accounts } } }, { onSuccess: saved(`Connection to ${p.name} is saved`) })}>
    <label className="field">Address<Input value={address} autoComplete="off" spellCheck={false} onChange={e => setAddress(e.target.value)} /></label>
    {moved && !!held.length && <><p>{read ? 'Without https the proxy can read what goes through it.' : `The saved ${held.length === 1 ? 'key is' : 'keys are'} not sent to another server.`} Enter {held.length === 1 ? 'the key' : 'the keys'} for {new URL(address).host}, now or later.</p>
      {held.map(a => <label className="field" key={a.id}>Key of {a.name}<Input type="password" autoComplete="new-password" spellCheck={false} value={keys[a.id] ?? ''} onChange={e => setKeys({ ...keys, [a.id]: e.target.value })} /></label>)}<Outside /></>}
    <label className="field">Paid<select value={billing} onChange={e => setBilling(e.target.value as Billing)}>{Object.entries(paid).map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select></label>
    {unlisted && <label className="field">Prices<select value={prices ?? ''} onChange={e => setPrices(e.target.value || null)}><option value="maker">What the maker of each model charges</option><option value="">Only those you set</option></select></label>}
    <fieldset className="field"><legend>Speaks</legend><div className="toggles">{formats.map(f => <button key={f} type="button" aria-pressed={speaks.includes(f)} onClick={() => setSpeaks(on => on.includes(f) ? on.filter(x => x !== f) : [...on, f])}>{formatNames[f]}</button>)}</div></fieldset>
    <WayFields value={way} change={setWay} />
  </Ask>
}
export function DeleteProvider({ of: p, close }: { of: Provider; close: () => void }) {
  const { say } = useControl()
  const send = useSend()
  return <Ask title={`Delete ${p.name}?`} button="Delete" danger busy={send.isPending} error={send.error} close={close} submit={() => send.mutate({ method: 'DELETE', path: `providers/${p.id}` }, { onSuccess: () => { close(); say({ text: `${p.name} is deleted` }); if (location.hash.startsWith(`#providers/${p.id}`)) location.replace('#providers') } })}>
    <p>Its keys are erased, and requests to its models are refused. The usage stays.</p></Ask>
}
