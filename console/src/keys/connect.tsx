import { Check, LoaderCircle, Plus } from 'lucide-react'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { cache, call, Failure, query, useGet, useSelf, useSend } from '@/api/client'
import { type Access, type Alias, type Connect as Line, type Device, type Key, type Model, type Page, type Setup } from '@/api/types'
import { useControl } from '@/app/control'
import { clock } from '@/lib/calendar'
import { providersText } from '@/lib/access'
import { limitText, listed, program as titleOf } from '@/lib/words'
import { only } from '@/providers/allowed'
import { Button, Loading, Notice, Segments, Snippet, TerminalLine } from '@/ui'
import { Modal } from '@/ui/modal'
import { keptOf } from './copy'
import { byHand, pieces } from './pieces'
import { added, Lacking, merged, ProgramFields, Programs, type Part } from './programs'
import { libraries, sampleOf } from './snippets'

const ways = { key: 'API key', computer: 'This computer', hand: 'By hand' } as const
type Way = keyof typeof ways
const same = (names: string[]) => Object.fromEntries(names.map(n => [n, n]))

// A line and what it will set up. Every line cancels the one before it, so one visit asks once.
function useLine(id: string, way: Way, device?: string) {
  const wanted = way !== 'key', hand = way === 'hand'
  const send = useSend<Line>()
  const [line, setLine] = useState<Line>(), [setup, setSetup] = useState<Setup>(), [error, setError] = useState<Error>(), [gone, end] = useState(false), [now, tick] = useState(Date.now)
  const asked = useRef(false), saving = useRef(Promise.resolve()), count = useRef(0), typing = useRef<{ name: string; timer: number }>(undefined), held = useRef<Line>(undefined), chosen = useRef<Part>({}), taken = useRef<Part>({})
  const take = (next: Line) => { held.current = next; setLine(next); setSetup(next.setup) }
  const make = useEffectEvent(() => send.mutate({ method: 'POST', path: `keys/${id}/connect`, body: { device, setup: chosen.current } }, { onSuccess: next => { take(next); taken.current = chosen.current; end(false) } }))
  useEffect(() => { if (wanted && !asked.current) { asked.current = true; make() } }, [wanted])
  useEffect(() => { const timer = setInterval(() => tick(Date.now()), 1000); return () => clearInterval(timer) }, [])
  const expired = !!line && (gone || Date.parse(line.expires_at) <= now)
  // Shown at once and saved one after the other. An expired line keeps the choice for the next one, by hand it is made at once.
  function change(part: Part) {
    if (!line || !setup) return
    setSetup(merged(setup, part)); setError(undefined)
    chosen.current = added(chosen.current, part)
    if (expired) { if (hand) make(); return }
    const mine = ++count.current
    // A name is sent once it has been typed, or together with the next change.
    clearTimeout(typing.current?.timer)
    const send = () => { const name = typing.current?.name; typing.current = undefined; save(name ? { name, ...part } : part, mine) }
    if (part.name) typing.current = { name: part.name, timer: window.setTimeout(send, 400) }; else send()
  }
  function save(part: Part, mine: number) {
    if (!line) return
    saving.current = saving.current.then(() => call<Omit<Line, 'command' | 'windows'>>('PUT', `keys/${id}/connect/${line.id}`, { setup: part })).then(
      saved => { taken.current = added(taken.current, part); if (mine === count.current) take({ ...line, ...saved }); else held.current = { ...line, ...saved } },
      (e: Error) => { if (e instanceof Failure && e.status === 410) { end(true); return } if (mine === count.current) { setSetup(held.current!.setup); chosen.current = taken.current } setError(e) })
  }
  // What the key may name does not depend on the choice.
  const open = useGet<Access>(!!line && `keys/${id}/connect/${line.id}`, { key: ['access', line?.id], keep: true }).data?.models
  return { line, setup, open, chosen, change, make, expired, error, failed: send.error, making: send.isPending }
}
type Lined = ReturnType<typeof useLine>
// Nothing to connect to is said once, not once for each program.
function Nothing({ id }: { id: string }) {
  const { may, ask, state } = useControl()
  return <div className="waiting justify-between"><span>{state.counts.providers ? 'This key has no model yet.' : 'There is no provider yet.'}{!may('manage_all') && ` Ask ${state.ask.join(' or ')}.`}</span>{state.counts.providers ? may('manage_all') && <Button variant="outline" asChild><a href={`#keys/${id}`} onClick={() => ask()}>Open key</a></Button> : may('manage_providers') && <Button variant="outline" asChild><a href="#providers?add=1" onClick={() => ask()}>Add provider</a></Button>}</div>
}
const nothing = ({ fits }: Line) => Object.values(fits).every(f => f.state === 'no_model')

function Computer({ id, again, of: { line, setup, open, change, make, expired, error, making }, connected }: { id: string; again?: Device; of: Lined; connected?: (device: Device) => void }) {
  const { zone } = useControl()
  const { data: key } = useGet<Key>(!!line && `keys/${id}`, { every: 2000 })
  const device = line && key?.devices.find(d => d.connect_id === line.id && d.tools.length)
  const tell = useEffectEvent(() => { if (device) { connected?.(device); void cache.invalidateQueries() } })
  useEffect(() => tell(), [device?.id])
  if (!line || !setup) return <Loading label="Making a line" rows={4} />
  if (device) return <p role="status" className="flex gap-2"><Check className="text-positive mt-0.5" />{device.name} is connected: {listed.format(device.tools.map(titleOf))}.</p>
  if (nothing(line)) return <Nothing id={id} />
  return <>
    <Programs setup={setup} fits={line.fits} used={again?.tools} open={open} change={change} />
    {expired ? <div role="status" className="waiting justify-between">This line has expired.<Button variant="outline" disabled={making} onClick={() => make()}>New line</Button></div> : <div className="next-step">
      <p>Run this on that computer. It asks before it changes anything.</p>
      <TerminalLine unix={line.command} windows={line.windows} />
      <div className="waits" role="status"><LoaderCircle className="animate-spin" />Waiting for the computer until {clock(Date.parse(line.expires_at), zone)}</div></div>}
    {error && <Notice error={error} />}
  </>
}
// The same choices, for whoever writes them into the files alone.
function ByHand({ id, of: { line, setup, open, change, error }, secret, tool, choose }: { id: string; of: Lined; secret?: string; tool: string; choose: (p: string) => void }) {
  const { state: { name: title } } = useControl()
  // What the script would be told. It is asked for again after every saved choice.
  const { data: access, error: failed } = useGet<Access>(!!secret && !!line && `keys/${id}/connect/${line.id}`, { key: ['access', line?.id, line?.setup], keep: true })
  if (!line || !setup) return <Loading rows={4} />
  if (nothing(line)) return <Nothing id={id} />
  const fit = line.fits[tool], choice = setup.programs[tool], props = { of: tool, setup, fit, open, change }
  return <>
    <Segments label="Program" options={Object.fromEntries(Object.keys(setup.programs).filter(byHand).map(p => [p, titleOf(p)]))} value={tool} choose={choose} />
    {fit.state === 'no_model' ? <p className="text-muted">{fit.why}</p> : fit.state === 'needs_model' && !choice.model ? <><p>{fit.why}</p><div className="tuning"><Lacking {...props} /></div></> : <>
      <div className="tuning">{<ProgramFields {...props} />}</div>{error && <Notice error={error} />}
      {secret && !access && (failed ? <Notice error={failed} /> : <Loading rows={2} />)}
      {secret && access && <Pieces of={pieces(tool, { ...access, ...access.programs[tool], title }, secret).map(({ file, text }) => ({ label: file === 'shell' ? 'In your shell profile' : file, text }))} />}</>}
  </>
}
function Pieces({ of }: { of: { label?: string; text: string }[] }) {
  return <div className="grid gap-3">{of.map(({ label, text }) => <div className="grid gap-2" key={label ?? text}>{label && <p>{label}</p>}<Snippet block value={text} /></div>)}</div>
}
// The secret is made only when somebody needs to see it. `fresh`: nothing uses this key yet, so asking for it is enough.
export function ConnectBody({ id, device, start = 'computer', fresh, connected }: { id: string; device?: Device; start?: Way; fresh?: boolean; connected?: (device: Device) => void }) {
  const { state: { public_url } } = useControl()
  const [way, choose] = useState<Way>(start), [tool, setTool] = useState('claude-code'), [library, setLibrary] = useState('curl')
  const send = useSend<{ secret: string }>()
  const { data: key } = useGet<Key>(`keys/${id}`), kept = key && keptOf(key)
  const line = useLine(id, way, device?.id)
  const secret = send.data?.secret, bare = way === 'key', server = bare ? secret : undefined
  const { data: models } = useGet<Model[]>(!!server && 'models'), { data: aliases } = useGet<Alias[]>(!!server && 'aliases'), self = useSelf(server)
  // The sample asks for something that the key may really use. `null`: there is nothing.
  const sample = models && aliases && self.data && sampleOf(self.data.models, models, aliases)
  const fit = line.line?.fits[tool], ready = bare || !!fit && (fit.state === 'ready' || fit.state === 'needs_model' && !!line.setup?.programs[tool].model)
  const make = () => send.mutate({ method: 'POST', path: `keys/${id}/devices`, body: bare ? { name: 'API key' } : { name: titleOf(tool), setup: added(line.chosen.current, { programs: { [tool]: { on: true } } }) } })
  // The one that is there already, so that asking twice does not make two.
  const show = () => bare && kept ? send.mutate({ method: 'POST', path: `keys/${id}/devices/${kept.id}/secret` }) : make()
  const showNow = useEffectEvent(() => { if (send.isIdle) show() })
  useEffect(() => { if (fresh && bare) showNow() }, [fresh, bare])
  if (line.failed && !bare) return <Notice error={line.failed} retry={() => line.make()} />
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
    {!device && <Segments label="Where the key will be used" options={ways} value={way} choose={choose} />}
    {way === 'computer' ? <Computer id={id} again={device} of={line} connected={connected} /> : <>
      {secret && <div className="field">Key<Snippet block value={secret} label="Copy key" /></div>}
      {way === 'hand' ? <ByHand id={id} of={line} secret={secret} tool={tool} choose={setTool} /> : secret && <><Segments label="Library" options={same(Object.keys(libraries))} value={library} choose={setLibrary} />
        {sample === null && library === 'curl' ? <Nothing id={id} /> : sample !== undefined || self.error ? <Pieces of={libraries[library](public_url, secret, sample ?? { model: 'openai/gpt-6.3-astra', format: 'chat' })} /> : <Loading rows={2} />}</>}
      {!secret && ready && <Button className="justify-self-start" disabled={send.isPending} onClick={show}>{send.isPending && <LoaderCircle className="animate-spin" />}Show the key</Button>}
      {bare && kept && !send.isPending && <Button variant="ghost" className="justify-self-start" onClick={make}><Plus />Add another secret to {key.name}</Button>}
      {send.isError && <Notice error={send.error} />}
    </>}
  </div>
}
// What a program gets with it, the rule of its owner included.
function mayUse({ providers, models, owner_access: above }: Key) {
  const places = providers ?? above?.providers, names = models ?? above?.models
  return [places && providersText(places), names ? only(names) : !places && 'All models'].filter(Boolean).join(' · ')
}
export function Connect({ id, device, close }: { id: string; device?: Device; close: () => void }) {
  const { data: key, error } = useGet<Key>(`keys/${id}`)
  return <Modal title={device ? `Set up ${device.name} again` : key ? `Connect ${key.name}` : 'Connect'} close={close}>
    {key && <p className="mb-4 text-muted">{[key.owner.name, mayUse(key), key.limits.length ? listed.format(key.limits.map(limitText)) : 'No limit'].join(' · ')}</p>}
    {key ? <ConnectBody id={id} device={device} start={device ? 'computer' : 'key'} fresh={!key.devices.length} /> : error ? <Notice error={error} /> : <Loading rows={2} />}
    <div className="actions"><Button onClick={close}>Done</Button></div>
  </Modal>
}
// One's own key. It is made on the way when there is none.
export function useOwnKey() {
  const { state: { me } } = useControl()
  const own = useGet<Page<Key>>(`keys${query({ person: me.id })}`)
  const send = useSend<Key>()
  const make = useEffectEvent(() => send.mutate({ method: 'POST', path: 'keys', body: { name: me.name, owner: { kind: 'person', id: me.id }, limits: [] } }))
  const asked = useRef(false)
  const none = own.data && !own.data.items.length
  useEffect(() => { if (none && !asked.current) { asked.current = true; make() } }, [none])
  return { id: own.data?.items[0]?.id ?? send.data?.id, error: own.error ?? send.error }
}
export function ConnectMe({ close }: { close: () => void }) {
  const { id, error } = useOwnKey()
  return <Modal title="Connect a computer" close={close}>
    {id ? <ConnectBody id={id} /> : error ? <Notice error={error} /> : <Loading rows={2} />}
    <div className="actions"><Button onClick={close}>Done</Button></div>
  </Modal>
}
