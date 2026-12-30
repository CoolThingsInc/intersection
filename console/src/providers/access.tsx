import { ChevronDown, X } from 'lucide-react'
import { useId, useMemo, useState, type ReactNode } from 'react'
import { useGet, useSend } from '@/api/client'
import type { AccessRule, Alias, Key, Model, OpenProvider, Person, Project, Provider, Settings, Whose } from '@/api/types'
import { useControl, useSaved } from '@/app/control'
import { accountsText, changeOf, modelsIn, modelsText, opener, providersIn, providersText, type Place, type What } from '@/lib/access'
import { isExcept } from '@/lib/words'
import { pathOf } from '@/limits/limit'
import { Button, IconButton, Loading, Notice, Switch } from '@/ui'
import { Logo } from '@/ui/logo'
import { Ask, Modal } from '@/ui/modal'
import { Patterns } from './allowed'

// Every provider with its accounts, or for a member the names out of the models that are open to them.
export function useSeen(wanted = true) {
  const { may } = useControl(), all = may('see_all')
  const providers = useGet<Provider[]>(wanted && all && 'providers'), models = useGet<Model[]>(wanted && !all && 'models')
  const seen = useMemo((): Place[] | undefined => all ? providers.data : models.data && [...new Set(models.data.map(m => m.provider))].map(id => ({ id, name: id })), [all, providers.data, models.data])
  // `whole`: whatever is not among them does not exist.
  return { seen, whole: all ? seen : undefined, error: all ? providers.error : models.error }
}

// Two rows that say what is really open. `above`: the rule of whom a key belongs to.
export function AccessRows({ of, rule, above, note, change }: { of: Whose; rule: AccessRule | null; above?: AccessRule | null; note?: string; change: boolean }) {
  const { ask } = useControl()
  const rules = [rule, above].filter(r => !!r), listed = rules.some(r => r.models)
  const { seen, whole, error } = useSeen(rules.some(r => r.providers || r.models))
  const { data: models, error: silent } = useGet<Model[]>(listed && 'models'), { data: aliases } = useGet<Alias[]>(listed && 'aliases')
  const providers = providersIn(rules, whole)
  const names = useMemo(() => models && modelsIn(rules, models, aliases, whole), [models, aliases, whole, rule, above])
  const inherited = (what: What) => (above === undefined ? rule?.from_settings && rule[what] : !rule?.[what] && above?.[what]) && note
  const row = (what: What, label: string, text: string | undefined) => <li><span className="two"><strong>{label}</strong>{inherited(what) && <small>{note}</small>}</span>
    <span className={text === 'None' ? 'opened text-warning' : 'opened'}>{text}</span>{change && <Button variant="outline" onClick={() => ask({ kind: what, of })}>Change</Button>}</li>
  return <>{row('providers', 'Providers', providers && !seen && !error ? undefined : providersText(providers, seen))}
    {row('models', 'Models', !listed ? 'All' : names !== undefined ? modelsText(names) : silent ? modelsText(rules.find(r => r.models)!.models) : undefined)}</>
}

type Chosen = { value: OpenProvider[] | null; change: (next: OpenProvider[] | null) => void }
// `saved`: what a provider goes back to when it is switched on again. `above` and `whose`: the rule that this one cannot exceed.
type Bounds = { saved: OpenProvider[] | null; above: OpenProvider[] | null; whose: string; seen: Place[]; whole: boolean }
const everything = (above: OpenProvider[] | null, seen: Place[]): OpenProvider[] => seen.filter(p => !above || above.some(o => o.id === p.id)).map(({ id }) => ({ id, accounts: null }))
const allOf = (what: What, limited: boolean, whose: string) => limited ? `All ${what} open to ${whose}` : `All ${what}`
export function ProviderChoice({ value, change, ...bounds }: Chosen & Bounds) {
  const { saved, above, whose, seen } = bounds
  const [last, keep] = useState(value ?? saved ?? everything(above, seen))
  return <><label className="choice">{allOf('providers', !!above, whose)}<Switch checked={!value} onCheckedChange={on => { if (on && value) keep(value); change(on ? null : last) }} /></label>
    {value && <ProviderList {...bounds} value={value} change={change} />}<Follows {...bounds} value={value} /></>
}
function ProviderList({ value, change, saved, above, whose, seen, whole }: Bounds & { value: OpenProvider[]; change: (next: OpenProvider[]) => void }) {
  // Once in the list a deleted one stays on screen until it is saved, so that nothing jumps.
  const rows = whole ? seen : [...seen, ...[...value, ...saved ?? [], ...above ?? []].filter((o, i, all) => !seen.some(p => p.id === o.id) && all.findIndex(x => x.id === o.id) === i).map(({ id }): Place => ({ id, name: id }))]
  const gone = whole ? value.filter(o => !seen.some(p => p.id === o.id)) : []
  const without = (id: string) => value.filter(o => o.id !== id)
  if (!rows.length && !gone.length) return <p>There is no provider yet.</p>
  return <ul className="panel rows programs openings" aria-label="Providers">
    {rows.map(p => { const limit = above?.find(o => o.id === p.id); return <One key={p.id} of={p} mine={value.find(o => o.id === p.id)} limit={limit?.accounts ?? null} closed={!!above && !limit} whose={whose}
      change={next => change(next === null ? without(p.id) : value.some(o => o.id === p.id) ? value.map(o => o.id === p.id ? next : o) : [...value, next])} back={saved?.find(o => o.id === p.id)} /> })}
    {gone.map(({ id }) => <li key={id}><Logo of={id} /><span className="two grow"><strong>{id}</strong><small>Deleted</small></span><IconButton label={`Remove ${id}`} onClick={() => change(without(id))}><X /></IconButton></li>)}
  </ul>
}
type OneProps = { of: Place; mine?: OpenProvider; back?: OpenProvider; limit: string[] | null; closed: boolean; whose: string; change: (next: OpenProvider | null) => void }
function One({ of: { id, name, kind, enabled, accounts = [] }, mine, back, limit, closed, whose, change }: OneProps) {
  const [wide, widen] = useState(false), region = useId()
  const on = !!mine && !closed, named = mine?.accounts ?? null
  const open = accounts.filter(a => !limit || limit.includes(a.id)), gone = accounts.length || enabled !== undefined ? named?.filter(a => !accounts.some(x => x.id === a)) ?? [] : []
  const is = (account: string) => open.some(a => a.id === account) && (!named || named.includes(account))
  // All that are open is not a list: then a new one is open too. None of them is a closed provider.
  function set(next: string[]) {
    const left = open.filter(a => next.includes(a.id)).length
    change(!left && !gone.some(a => next.includes(a)) ? null : { id, accounts: left === open.length && next.every(a => accounts.some(x => x.id === a)) ? null : next })
  }
  const toggle = (account: string) => { const now = named ?? open.map(a => a.id); set(now.includes(account) ? now.filter(a => a !== account) : [...now, account]) }
  const chosen = accounts.filter(a => is(a.id)).map(a => a.id)
  const says = closed ? `Closed to ${whose}` : enabled === false ? 'Off for everybody' : undefined
  const several = on && (accounts.length > 1 || !!gone.length)
  const about = [says, on && enabled === undefined && named && accountsText(named), several && (gone.length && !chosen.length ? 'No account' : chosen.length === accounts.length ? 'All accounts' : accountsText(chosen, { id, name, accounts })), several && !!gone.length && `${gone.length} deleted`].filter(Boolean).join(', ')
  const words = <><Logo of={id} kind={kind} /><span className="two grow"><strong>{name}</strong>{about && <small>{about}</small>}</span></>
  const flip = <Switch checked={on} disabled={closed} aria-label={name} onCheckedChange={next => { change(next ? back ?? { id, accounts: null } : null); if (!next) widen(false) }} />
  return <li data-off={closed || undefined}>
    {several ? <><button type="button" className="program" aria-expanded={wide} aria-controls={region} onClick={() => widen(!wide)}>{words}<ChevronDown aria-hidden /></button>{flip}</> : <label className="program">{words}{flip}</label>}
    {several && wide && <ul id={region} className="accounts" aria-label={`Accounts of ${name}`}>
      {accounts.map(a => { const shut = !!limit && !limit.includes(a.id); return <li key={a.id}><label className="choice"><span className="two"><span>{a.name}</span>{(shut || !a.enabled) && <small>{shut ? `Closed to ${whose}` : 'Off for everybody'}</small>}</span><Switch checked={is(a.id)} disabled={shut} aria-label={`${name}, ${a.name}`} onCheckedChange={() => toggle(a.id)} /></label></li> })}
      {gone.map(a => <li key={a} className="choice"><span className="two"><span>{a}</span><small>Deleted</small></span><IconButton label={`Remove ${a}`} onClick={() => set(named!.filter(x => x !== a))}><X /></IconButton></li>)}
    </ul>}
  </li>
}
// Said only when it changes what somebody would choose.
function Follows({ value, above, seen, whole }: { value: OpenProvider[] | null } & Pick<Bounds, 'above' | 'seen' | 'whole'>) {
  const open = providersIn([{ providers: value, models: null }, { providers: above, models: null }], whole ? seen : undefined)
  if (open && !open.length) return <p role="status" className="text-label text-warning">Nothing is open, so every request will be refused.</p>
  return value && <p role="status" className="text-label text-muted">{value.some(o => o.accounts) ? 'A provider or an account added later stays closed.' : 'A provider added later stays closed.'}</p>
}

type Subject = { now: AccessRule | null; above: AccessRule | null; whose: string; role?: Person['role'] }
export function AccessDialog({ what, of, close }: { what: What; of: Whose; close: () => void }) {
  const { may, state: { me } } = useControl()
  const held = useGet<Key | Person | Project | Settings>(of.kind === 'settings' ? 'settings' : pathOf({ kind: of.kind, id: of.id }))
  const title = `${what === 'providers' ? 'Providers' : 'Models'} ${of.kind === 'settings' ? 'for every member' : `of ${of.name}`}`
  const { seen, whole, error } = useSeen()
  const subject = ((): Subject | undefined => {
    const d = held.data
    if (!d) return
    if ('owner_access' in d) return { now: { providers: d.providers, models: d.models }, above: d.owner_access, whose: d.owner.id === me.id ? 'you' : d.owner.name }
    return { now: 'member_access' in d ? d.member_access : d.access, above: null, whose: of.name, role: 'role' in d ? d.role : undefined }
  })()
  // What members have when nobody has given them a rule of their own.
  const usualOf = !!subject && (subject.role === 'member' || subject.role === 'viewer') && !subject.now?.from_settings && may('manage_telemetry')
  const settings = useGet<Settings>(usualOf && 'settings')
  const usual = subject?.now?.from_settings ? subject.now : usualOf ? settings.data?.member_access ?? null : null
  // The form starts from what is there when it opens. A later refresh must not move the ground.
  const [fresh, start] = useState(false)
  if (!fresh && subject && seen && !held.isFetching && (!usualOf || settings.data)) start(true)
  const failed = held.error ?? error ?? (usualOf ? settings.error : null)
  return fresh && subject && seen ? <Form {...{ what, of, title, usual, seen, whole: !!whole, close }} {...subject} /> : <Modal title={title} close={close}>{failed ? <Notice error={failed} /> : <Loading rows={4} />}</Modal>
}
type Mode = 'usual' | 'all' | 'except' | 'chosen'
function Form({ what, of, title, now, above, whose, usual, seen, whole, close }: Subject & { what: What; of: Whose; title: string; usual: AccessRule | null; seen: Place[]; whole: boolean; close: () => void }) {
  const send = useSend(), done = useSaved(close)
  const [saved] = useState(now), limit = above?.[what] ?? null, other = what === 'providers' ? 'models' : 'providers'
  const [mode, choose] = useState<Mode>(saved?.from_settings ? 'usual' : what === 'models' && isExcept(saved?.models ?? null) ? 'except' : saved?.[what] ? 'chosen' : 'all')
  const [providers, setProviders] = useState(saved?.providers ?? everything(above?.providers ?? null, seen)), [models, setModels] = useState(isExcept(saved?.models ?? null) ? [] : saved?.models ?? []), [shut, setShut] = useState(isExcept(saved?.models ?? null) ? saved!.models!.map(p => p.slice(1)) : [])
  const value = mode === 'all' ? null : what === 'providers' ? providers : mode === 'except' ? shut.map(p => `!${p}`) : models
  // One rule holds both halves, so going back to that of the settings moves the other half too, and says so.
  const twofold = !!usual && JSON.stringify(now?.[other] ?? null) !== JSON.stringify(usual[other])
  const body = () => mode === 'usual' ? { access: null } : changeOf(of.kind, now, { [what]: value }, !!usual)
  const said = () => {
    if (mode === 'usual') return 'what every member may'
    const text = what === 'providers' ? providersText(value as OpenProvider[] | null, seen) : modelsText(value as string[] | null)
    return text === 'All' ? `all ${what}` : text === 'None' ? `no ${what === 'providers' ? 'provider' : 'model'}` : mode === 'except' ? text.replace('All', `all ${what}`) : `only ${text}`
  }
  const bounds = { saved: saved?.providers ?? null, above: above?.providers ?? null, whose, seen, whole }
  const fitting = { rules: [{ providers: now?.providers ?? null, models: null }, ...above ? [above] : []], places: whole ? seen : undefined }
  const list = what === 'providers' ? mode === 'chosen' && <ProviderList {...bounds} value={providers} change={setProviders} /> :
    mode === 'chosen' ? <Fitting key="these" {...fitting} value={models} change={setModels} /> : mode === 'except' && <Fitting key="except" {...fitting} value={shut} change={setShut} shuts />
  const option = (id: Mode, text: string, about?: string) => <label className="option"><input type="radio" name="open" checked={mode === id} onChange={() => choose(id)} /><span className="two"><span>{text}</span>{about && <small className="wrap">{about}</small>}</span></label>
  return <Ask title={title} button="Save" ready={what === 'providers' || (mode === 'chosen' ? !!models.length : mode !== 'except' || !!shut.length)} busy={send.isPending} error={send.error} close={close} submit={() => send.mutate({ method: 'PATCH', path: of.kind === 'settings' ? 'settings' : pathOf({ kind: of.kind, id: of.id }), body: body() }, { onSuccess: done(`${of.kind === 'settings' ? 'Every member' : of.name} may use ${said()}`) })}>
    {usual || what === 'models' ? <div role="radiogroup" aria-label={title} className="options">{usual && option('usual', twofold ? 'Providers and models as for every member' : 'As for every member', twofold ? `${providersText(usual.providers, seen)}. ${usual.models ? modelsText(usual.models) : 'All models'}` : what === 'providers' ? providersText(usual.providers, seen) : modelsText(usual.models))}{option('all', allOf(what, !usual && !!limit, whose))}{what === 'models' && option('except', 'All except')}{option('chosen', 'Only these')}</div> :
      <label className="choice">{allOf(what, !!limit, whose)}<Switch checked={mode === 'all'} onCheckedChange={on => choose(on ? 'all' : 'chosen')} /></label>}
    {list}
    {what === 'providers' && mode !== 'usual' && <Follows value={mode === 'all' ? null : providers} above={bounds.above} seen={seen} whole={whole} />}
  </Ask>
}
// Only models that would get through everything else.
function Fitting({ rules, places, ...rest }: { rules: AccessRule[]; places?: Place[]; value: string[]; change: (next: string[]) => void; shuts?: boolean }): ReactNode {
  const { data: aliases } = useGet<Alias[]>('aliases')
  const key = JSON.stringify(rules)
  return <Patterns {...rest} open={useMemo(() => opener(JSON.parse(key) as AccessRule[], aliases, places), [key, aliases, places])} />
}
