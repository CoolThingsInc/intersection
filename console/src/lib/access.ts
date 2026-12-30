import type { AccessRule, Account, Alias, ClosedNow, Format, Model, Named, OpenProvider, Whose } from '@/api/types'
import { allows, closes, isExcept, listed, matcher, plural } from './words'

// Who may use what. A request passes when every rule that applies to it lets it through.
export type What = 'providers' | 'models'
// A provider as far as one may see it: a member knows only its name.
export type Place = Named & { kind?: string; enabled?: boolean; accounts?: Pick<Account, 'id' | 'name' | 'enabled' | 'models'>[] }

const both = (a: OpenProvider[] | null, b: OpenProvider[] | null) => a && b ? a.flatMap(({ id, accounts }) => {
  const other = b.find(o => o.id === id)
  if (!other) return []
  const left = accounts && other.accounts ? accounts.filter(x => other.accounts!.includes(x)) : accounts ?? other.accounts
  return left && !left.length ? [] : [{ id, accounts: left }]
}) : a ?? b
// What was deleted opens nothing.
const alive = (list: OpenProvider[], places: Place[]) => list.flatMap(({ id, accounts }) => {
  const place = places.find(p => p.id === id), left = accounts && accounts.filter(a => !place?.accounts || place.accounts.some(x => x.id === a))
  return !place || left && !left.length ? [] : [{ id, accounts: left }]
})
// `null`: all of them. `places` only from somebody who sees every provider.
export function providersIn(rules: AccessRule[], places?: Place[]) {
  const list = rules.reduce<OpenProvider[] | null>((open, r) => both(open, r.providers), null)
  return list && places ? alive(list, places) : list
}
type Asked = Pick<Model, 'id' | 'provider' | 'name'>
// The name of an alias in a list opens its targets.
function letting(models: string[], aliases: Alias[]) {
  const like = matcher(models), led = new Map<string, string>(isExcept(models) ? [] : aliases.flatMap(a => a.targets.map(t => [`${t.provider}/${t.model}`, a.name] as const)).filter(([, name]) => like(name, name)))
  return (m: Asked) => like(m.id, m.name, led.get(m.id))
}
export function opener(rules: AccessRule[], aliases: Alias[] = [], places?: Place[]) {
  const open = providersIn(rules, places), lists = rules.flatMap(r => r.models ? [letting(r.models, aliases)] : [])
  const at = open && new Map(open.map(({ id, accounts }) => {
    const known = accounts && places?.find(p => p.id === id)?.accounts?.filter(a => a.enabled && accounts.includes(a.id))
    const serves = known && known.map(a => a.models ? matcher(a.models) : () => true)
    return [id, (name: string) => !serves || serves.some(like => like(name, name))]
  }))
  return (m: Asked) => (!at || !!at.get(m.provider)?.(m.name)) && lists.every(like => like(m))
}
// The list as somebody wrote it where that says everything, otherwise the models that all rules let through. `null`: all of them.
export function modelsIn(rules: AccessRule[], models: Model[], aliases: Alias[] = [], places?: Place[]): string[] | null {
  const lists = rules.flatMap(r => r.models ? [r.models] : [])
  if (!lists.length) return null
  const open = opener(rules.map(r => ({ ...r, models: null })), aliases, places), there = models.filter(opener(rules, aliases, places))
  if (there.length) return lists.find(l => { const like = letting(l, aliases); return models.filter(m => open(m) && like(m)).length === there.length }) ?? [...new Set(there.map(m => m.base))]
  if (lists.length === 1 && isExcept(lists[0])) return lists[0]
  // Nothing fits today. What remains is meant for models that nobody has seen yet, at a provider that is open.
  const homes = providersIn(rules, places)
  const shut = (p: string) => !!homes && p.includes('/') && !p.split('/')[0].includes('*') && !homes.some(h => h.id === p.split('/')[0].toLowerCase())
  return [...new Set(lists.flatMap(l => l.filter(p => !closes(p) && lists.every(other => other === l || allows(other, p)))))].filter(p => !shut(p) && !models.some(letting([p], aliases)))
}
const some = (names: string[], most = 6) => names.length > most ? `${names.slice(0, most - 1).join(', ')} and ${names.length - most + 1} more` : listed.format(names)
export const accountsText = (ids: string[], place?: Place) => {
  const names = ids.flatMap(id => place?.accounts?.find(a => a.id === id)?.name ?? [])
  return names.length === ids.length && ids.length < 3 ? listed.format(names) : plural(ids.length, 'account')
}
const namesOf = (list: OpenProvider[], places: Place[]) => {
  const at = (o: OpenProvider) => { const i = places.findIndex(p => p.id === o.id); return i < 0 ? places.length : i }
  return list.toSorted((a, b) => at(a) - at(b)).map(({ id, accounts }) => { const place = places.find(p => p.id === id); return `${place?.name ?? id}${accounts ? ` (${accountsText(accounts, place)})` : ''}` })
}
export const providersText = (list: OpenProvider[] | null, places: Place[] = []) => !list ? 'All' : list.length ? some(namesOf(list, places)) : 'None'
// For a field of one line, `room` letters wide. What does not fit is counted, and the count stands apart so that a long name cannot push it out.
export function providersLine(list: OpenProvider[] | null, places: Place[] = [], room = 36): [names: string, more?: string] {
  const names = list ? namesOf(list, places) : [], whole = names.length ? listed.format(names) : providersText(list)
  if (names.length < 2 || whole.length <= room) return [whole]
  const shown = [2, 1].find(n => n < names.length && `${names.slice(0, n).join(', ')} and ${names.length - n} more`.length <= room) ?? 1
  return [names.slice(0, shown).join(', '), ` and ${names.length - shown} more`]
}
// `All except *opus*`, `*claude* except *opus*`.
export function modelsText(list: string[] | null, words = (names: string[]) => some(names)) {
  if (!list) return 'All'
  const open = list.filter(p => !closes(p)), shut = list.filter(closes).map(p => p.slice(1))
  return [open.length ? words(open) : shut.length ? 'All' : 'None', shut.length && `except ${words(shut)}`].filter(Boolean).join(' ')
}

// Providers and models of everybody but a key are one rule, so the other half goes along as it is in force.
// `kept`: a rule that opens everything still says something, because the settings have one for every member.
export function changeOf(kind: Whose['kind'], now: AccessRule | null, part: Partial<AccessRule>, kept = false): Record<string, unknown> {
  if (kind === 'key') return part
  const { providers, models } = { providers: now?.providers ?? null, models: now?.models ?? null, ...part }
  return { [kind === 'settings' ? 'member_access' : 'access']: providers || models || kept ? { providers, models } : null }
}
// What closes this model by a mark in front. Such a pattern may close more than that, and then somebody has to look at it.
const shutting = ({ value }: ClosedNow, models: string[] | null) => models?.filter(p => closes(p) && !(value.includes('/') ? allows([p], value) : allows([p], `${value}/`))) ?? []
export const isWider = (now: ClosedNow, rule: AccessRule) => now.list === 'models' && shutting(now, rule.models).some(p => p.includes('*'))
// What to send to open exactly what is closed now, and nothing else. A provider is open with all its accounts.
export function allowing(now: ClosedNow, rule: AccessRule) {
  const { value, whose, list } = now, id = value.split('/')[0], providers = rule.providers ?? [], open = { id, accounts: null }
  const shut = shutting(now, rule.models)
  if (list === 'models' && shut.length) {
    // An empty list would close everything, and a model on a list that only closes would be the only one open.
    const left = rule.models!.filter(p => !shut.includes(p)), more = !left.length || allows(left, value) ? [] : [value]
    return changeOf(whose.kind, rule, { models: left.length ? [...left, ...more] : null })
  }
  return changeOf(whose.kind, rule, list === 'models' ? { models: [...rule.models ?? [], value.includes('/') ? value : `${value}/*`] } : { providers: providers.some(p => p.id === id) ? providers.map(p => p.id === id ? open : p) : [...providers, open] })
}
// What a key may name on the shared address, as the gateway says it for connecting, as far as it can be asked in this format.
export function named(open: Record<string, Format>, models: Model[], aliases: Alias[], format?: Format) {
  const speaks = (m: Model) => !format || m.formats.includes(format), has = (name: string) => Object.hasOwn(open, name)
  return { models: models.filter(m => has(m.id) && speaks(m)), aliases: aliases.filter(a => has(a.name) && (!format || open[a.name] === format || a.targets.some(t => models.some(m => m.id === `${t.provider}/${t.model}` && speaks(m))))) }
}
