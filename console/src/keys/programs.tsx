import { ChevronDown } from 'lucide-react'
import { useId, useState } from 'react'
import { useGet } from '@/api/client'
import { type Alias, type Choice, type Device, type Fit, type Format, type Model, type ModelField, type Program, type Setup } from '@/api/types'
import { useControl } from '@/app/control'
import { named } from '@/lib/access'
import { gather } from '@/lib/catalog'
import { listed, program as titleOf } from '@/lib/words'
import { Input, Switch } from '@/ui'
import { Logo } from '@/ui/logo'
import { Pick, type Choice as Item, type Source } from '@/ui/pick'

export type Part = { name?: string; programs?: Partial<Record<Program, Partial<Choice>>> }
export const merged = (setup: Setup, part: Part): Setup => ({ name: part.name ?? setup.name, programs: Object.fromEntries(Object.entries(setup.programs).map(([p, c]) => [p, { ...c, ...part.programs?.[p] }])) })
// What somebody has chosen so far, without what only follows from the key.
export const added = (a: Part, b: Part): Part => ({ ...a, ...b, programs: { ...a.programs, ...Object.fromEntries(Object.entries(b.programs ?? {}).map(([p, c]) => [p, { ...a.programs?.[p], ...c }])) } })
// The one format a program speaks. The others take any.
const speaks: Partial<Record<Program, Format>> = { 'claude-code': 'messages', codex: 'responses' }
export const namesProvider = (p: Program, { how }: Choice) => p === 'codex' || how === 'own'
// The names under which the models stand in the program: `acme/…` or `anthropic/…` and `openai/…`.
const under = (names: string[]) => listed.format(names.map(n => `${n}/…`))

function effect(p: Program, { name, programs }: Setup, fit: Fit, acme: string, used?: boolean) {
  const { on, how } = programs[p], model = programs[p].model ?? fit.uses?.model
  if (!on) return used ? 'Goes back to how it was' : 'Stays as it is'
  const text = p === 'claude-code' ? `Goes through ${acme}, not your Claude sign-in` : p === 'codex' ? how === 'asked' ? `Goes through ${acme} only with codex -p ${name}` : `Always goes through ${acme}` : how === 'own' || how === 'instead' ? `Shows models from ${acme} as ${under(how === 'instead' ? fit.instead ?? [] : [name])}` : `Goes through ${acme}`
  return model ? `${text}, starts with ${model}` : text
}
// What differs from the usual on a connected computer. The usual needs no words.
export function usedBy({ tools, setup }: Device) {
  return listed.format(tools.map(t => {
    const c = setup?.programs[t as Program]
    const how = c && [c.how === 'asked' && `only with codex -p ${setup.name}`, c.how === 'instead' && 'under the usual names', c.model && `starts with ${c.model}`].filter(Boolean).join(', ')
    return how ? `${titleOf(t)} (${how})` : titleOf(t)
  }))
}
// What the gateway says that the key may name and can hold a conversation: `models` of Access.
export type Open = Record<string, Format>
// Models by their names on the shared address, only those this program can talk to. Its own format comes first.
function useModels(p: Program, open: Open = {}, homes?: string[]): Source[] {
  const { data: models = [] } = useGet<Model[]>('models')
  const format = speaks[p]
  // In the place of `anthropic` a program has only the models of Anthropic.
  const home = (m: Model) => !homes || !!m.maker && homes.includes(m.maker) && m.native === (m.maker === 'anthropic' ? 'messages' : 'responses')
  const all = (list: Model[], own: boolean): Item[] => gather(named(open, list, [], format).models.filter(home)).filter(f => (!format || f.pairs.some(m => m.native === format)) === own).map(f => ({ id: f.base, name: f.base, mark: <Logo of={f.pairs[0].provider} /> }))
  return [{ path: () => 'models', all: list => all(list as Model[], true) }, { path: () => 'models', title: `Translated for ${titleOf(p)}`, all: list => all(list as Model[], false) },
    { path: () => 'aliases', title: 'Aliases', all: list => homes ? [] : named(open, models, list as unknown as Alias[], format).aliases.map(({ name }) => ({ id: name, name })) }]
}
type FieldsProps = { of: Program; setup: Setup; fit: Fit; open?: Open; change: (part: Part) => void }
export function ProgramFields({ of: p, setup, fit, open, change }: FieldsProps) {
  const { state: { name: acme } } = useControl()
  const c = setup.programs[p], from = useModels(p, open, c.how === 'instead' ? fit.instead : undefined), title = titleOf(p)
  const set = (next: Partial<Choice>) => change({ programs: { [p]: next } })
  const model = (field: ModelField, label: string, own = 'Its own choice') => <div className="setting" key={field}><span>{label}</span>
    <Pick label={`${title}: ${label}`} value={c[field] ?? undefined} none={fit.state !== 'ready' && field === 'model' ? undefined : fit.uses?.[field] ?? own} ask="Choose a model" from={from} choose={m => set({ [field]: m?.id ?? null })} /></div>
  const how = (label: string, options: Record<string, string>) => <label className="setting"><span>{label}</span><select value={c.how} onChange={e => set({ how: e.target.value })}>{Object.entries(options).map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select></label>
  return <>
    {p === 'codex' && how(`Goes through ${acme}`, { default: 'Always', asked: `Only with codex -p ${setup.name}` })}
    {(c.how === 'own' && !!fit.instead?.length || c.how === 'instead') && how('Shows models as', { own: under([setup.name]), instead: under(fit.instead ?? []) })}
    {namesProvider(p, c) && <NameIn title={title} value={setup.name} change={name => change({ name })} />}
    {model('model', 'Starts with')}
    {'fast' in c && model('fast', 'Small tasks go to')}
    {p === 'claude-code' && ['Opus', 'Sonnet', 'Haiku'].map(m => model(m.toLowerCase() as ModelField, `When it asks for ${m}, it gets`, m))}
  </>
}
// One name for all programs: the others show it while it is typed.
function NameIn({ title, value, change }: { title: string; value: string; change: (name: string) => void }) {
  const [text, type] = useState<string>()
  return <label className="setting"><span>Name in {title}</span><Input value={text ?? value} maxLength={40} autoComplete="off" autoCapitalize="off" spellCheck={false} onBlur={() => type(undefined)}
    onChange={e => { const next = e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name = next.replace(/^-+|-+$/g, ''); type(next); if (name && name !== value) change(name) }} /></label>
}
// `used`: the programs that a computer already has connected.
// What the line will set up as it is comes first, then what lacks a choice.
const order = ['ready', 'needs_model', 'no_model']
export function Programs({ setup, fits, used, open, change }: { used?: string[]; setup: Setup; fits: Record<Program, Fit>; open?: Open; change: (part: Part) => void }) {
  return <ul className="panel rows programs" aria-label="Programs">{Object.keys(setup.programs).toSorted((a, b) => order.indexOf(fits[a].state) - order.indexOf(fits[b].state)).map(p => <Row key={p} of={p} used={used?.includes(p)} setup={setup} fit={fits[p]} open={open} change={change} />)}</ul>
}
function Row({ used, ...props }: FieldsProps & { used?: boolean }) {
  const { of: p, setup, fit, change } = props
  const [wide, widen] = useState(false), id = useId()
  const { state: { name: acme } } = useControl()
  const c = setup.programs[p], title = titleOf(p), lacks = fit.state === 'needs_model' && !c.model
  const words = <><Logo of={p} /><span className="two grow"><strong>{title}</strong><small className="wrap">{fit.state === 'no_model' || lacks ? fit.why : effect(p, setup, fit, acme, used)}</small></span></>
  return <li data-off={fit.state === 'no_model' || undefined}>
    {c.on ? <button type="button" className="program" aria-expanded={wide} aria-controls={id} onClick={() => widen(!wide)}>{words}<ChevronDown aria-hidden /></button> : <div className="program">{words}</div>}
    {!lacks && <Switch checked={c.on} disabled={fit.state === 'no_model'} aria-label={`Set up ${title}`} onCheckedChange={on => change({ programs: { [p]: { on } } })} />}
    {lacks && <div className="tuning"><Lacking {...props} /></div>}
    {c.on && wide && <div id={id} className="tuning">{<ProgramFields {...props} />}</div>}
  </li>
}
export function Lacking({ of: p, open, change }: FieldsProps) {
  return <div className="setting"><span>Starts with</span><Pick label={`${titleOf(p)}: Starts with`} ask="Choose a model" from={useModels(p, open)} choose={m => { if (m) change({ programs: { [p]: { on: true, model: m.id } } }) }} /></div>
}
