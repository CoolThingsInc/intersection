import { Check, CircleAlert, ExternalLink, LoaderCircle, Search } from 'lucide-react'
import { useState } from 'react'
import { useGet, useSend } from '@/api/client'
import type { Billing, Preset, Provider, Test } from '@/api/types'
import { count, duration, formatNames, listed, paid } from '@/lib/words'
import { Button, Input, Loaded, Notice, Submit } from '@/ui'
import { Logo } from '@/ui/logo'
import { intoView } from '@/ui/modal'
import { cloudOf, Secret } from './secret'
import { WayFields, wayFrom, wayOf } from './way'

const addressIn = (text: string) => { try { const url = new URL(text.trim()); return /^https?:$/.test(url.protocol) ? url.href.replace(/\/(v1\/?)?$/, '') : undefined } catch { return } }
export function Presets({ choose }: { choose: (preset: Preset | string) => void }) {
  const [text, setText] = useState('')
  const presets = useGet<Preset[]>('presets')
  const address = addressIn(text)
  return <form onSubmit={e => { e.preventDefault(); if (address) choose(address) }}>
    <div className="input"><Search aria-hidden /><Input autoFocus aria-label="Provider or its address" placeholder="Provider or its address" autoComplete="off" spellCheck={false} value={text} onChange={e => setText(e.target.value)} /></div>
    <Loaded of={presets} rows={6}>{list => <div className="presets">
      {!address && list.filter(p => p.name.toLowerCase().includes(text.trim().toLowerCase())).map(p => <button key={p.id} type="button" onClick={() => choose(p)}><Logo of={p.id} />{p.name}</button>)}
      <button type="button" onClick={() => choose(address ?? '')}><Logo of="other" />{address ? 'Use this address' : 'Any other address'}</button>
    </div>}</Loaded>
  </form>
}
// The check is a real call. Its result is shown before anything is saved.
export function ProviderForm({ of, done, back }: { of: Preset | string; done: (made: Provider) => void; back: () => void }) {
  const preset = typeof of === 'string' ? undefined : of
  const { data: providers } = useGet<Provider[]>('providers')
  const [address, setAddress] = useState(preset?.address ?? of as string)
  const [secret, setSecret] = useState('')
  const [billing, setBilling] = useState<Billing>(preset?.billing ?? 'billed'), [prices, setPrices] = useState<string | null>('maker')
  const [named, setNamed] = useState<string>(), [way, setWay] = useState(wayOf), sent = wayFrom(way)
  const test = useSend<Test>(), save = useSend<Provider>()
  const twin = preset && providers?.some(p => p.id === preset.id)
  // A number is no name: 127.0.0.1 would become a provider called 0.
  const host = addressIn(address) && new URL(address).hostname
  const word = !host || /^[\d.]+$|^\[|^localhost$/.test(host) ? undefined : host.split('.').slice(-2)[0]
  const name = named ?? (twin ? `${preset.name} 2` : preset?.name ?? word ?? '')
  // Without a preset only the check knows what the address speaks. Saved without that, the gateway finds it out later.
  const speaks = !preset && test.data?.formats.length ? test.data : undefined
  const body = { name: name.trim(), preset: preset?.id, address: addressIn(address), billing, ...!preset && billing !== 'free' && { prices }, ...speaks && { formats: speaks.formats, paths: speaks.paths }, headers: sent?.headers, proxy: sent?.proxy ?? undefined, account: { name: 'Main', secret: secret.trim(), weight: 1 } }
  const ready = !!sent && !!body.name && !!body.address && (!!body.account.secret || preset?.secret === 'optional' || !preset)
  const changed = () => { if (!test.isIdle) test.reset(); save.reset() }
  const { data } = test
  const add = () => save.mutate({ method: 'POST', path: 'providers', body: { ...body, most_at_once: sent!.most_at_once } }, { onSuccess: done })
  return <form className="grid gap-4" onSubmit={e => { e.preventDefault(); if (data?.ok) add(); else test.mutate({ method: 'POST', path: 'providers/test', body: { ...body, answer: true } }) }}>
    <div className="flex items-center gap-3"><Logo of={preset?.id ?? 'other'} /><strong className="grow">{preset?.name ?? 'Another address'}</strong><button type="button" className="link text-label" onClick={back}>Change</button></div>
    {(!preset?.address || twin) && <>
      {!preset?.address && <label className="field">Address<Input autoFocus={!address} value={address} placeholder={preset?.address_hint ?? 'https://api.example.com'} autoComplete="off" spellCheck={false} onChange={e => { setAddress(e.target.value); changed() }} /></label>}
      {(!preset || twin) && <label className="field">Name<Input autoFocus={!!address && !name} value={name} maxLength={40} autoComplete="off" onChange={e => { setNamed(e.target.value); changed() }} /></label>}</>}
    <Secret cloud={cloudOf(address, preset?.id)} label={preset?.secret === 'required' ? 'API key' : 'API key, if it needs one'} autoFocus={!!address && !!name} placeholder={preset?.secret_hint ?? undefined} change={next => { setSecret(next); changed() }}
      note={<small>Stored encrypted and never shown again.{preset?.keys_url && <> <a className="link inline-flex items-center gap-1" href={preset.keys_url} target="_blank" rel="noreferrer">Get a key<ExternalLink className="size-3" /></a></>}</small>} />
    {!preset && <label className="field">Paid<select value={billing} onChange={e => { setBilling(e.target.value as Billing); changed() }}>{Object.entries(paid).map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select></label>}
    {!preset && billing !== 'free' && <label className="field">Prices<select value={prices ?? ''} onChange={e => { setPrices(e.target.value || null); changed() }}><option value="maker">What its maker charges</option><option value="">Only those you set</option></select></label>}
    <WayFields value={way} change={next => { setWay(next); changed() }} />
    {test.isPending && <div className="waiting" role="status"><LoaderCircle className="animate-spin" />Asking {body.name}</div>}
    {data && (data.ok ? <ul className="checks" role="status" ref={intoView}>
      <li><Check />It answers{data.model && <small>{data.model}, in {duration(data.ms)}</small>}</li>
      <li><Check />{count(data.models)} models found<small>{billing === 'free' ? listed.format(data.formats.map(f => formatNames[f])) : data.priced === data.models ? 'All of them have a price' : `${count(data.models - data.priced)} have no price`}</small></li>
    </ul> : <p role="alert" className="failed" ref={intoView}><CircleAlert aria-hidden />{data.message}</p>)}
    {(test.error ?? save.error) && <Notice error={(test.error ?? save.error)!} />}
    <div className="actions">{data && !data.ok && <Button variant="ghost" disabled={save.isPending} onClick={add}>Add anyway</Button>}
      <Submit busy={test.isPending || save.isPending} disabled={!ready}>{data?.ok ? `Add ${body.name}` : data ? 'Check again' : 'Check'}</Submit></div>
  </form>
}
