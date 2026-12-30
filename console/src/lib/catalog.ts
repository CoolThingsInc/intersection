import type { Model, Provider } from '@/api/types'
import { quantity } from '@/lib/words'

// One model and everybody who has it, in the order in which they would answer.
export type Family = { base: string; pairs: Pair[] }
export type Pair = Model & { words: string; free: boolean }
// People write `5.6` where a name says `5-6`, and the other way round.
const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9*]+/g, '-')
// How a name has to be written for `searcher`.
export const sought = (text: string) => `-${plain(text)}-`
const tight = (text: string) => text.replaceAll('-', '')
export const isFree = ({ price, price_from }: Model) => price_from === 'free' || !!price && !price.input_nusd && !price.output_nusd && !price.minute_nusd && !price.characters_nusd
// What is not billed by the token.
export const otherwise = ({ price }: Model) => price?.minute_nusd ? `${quantity('nusd', price.minute_nusd)} a minute` : price?.characters_nusd ? `${quantity('nusd', price.characters_nusd)} a million letters` : undefined
export function gather(models: Model[], providers: Pick<Provider, 'id' | 'name'>[] = []): Family[] {
  // Who may not see the providers has them in the order of the list.
  const place = new Map([...new Set([...providers.map(p => p.id), ...models.map(m => m.provider)])].map((id, i) => [id, i])), names = new Map(providers.map(p => [p.id, p.name]))
  const at = (m: Model) => place.get(m.provider)!
  const families = new Map<string, Family>()
  for (const m of models.toSorted((a, b) => at(a) - at(b) || order.compare(a.base, b.base))) {
    const free = isFree(m), words = sought(`${m.id} ${names.get(m.provider) ?? ''} ${m.maker ?? ''} ${m.base}${free ? ' free' : ''}`)
    const pair = { ...m, free, words }, family = families.get(m.base)
    if (family) family.pairs.push(pair); else families.set(m.base, { base: m.base, pairs: [pair] })
  }
  return [...families.values()]
}
const order = new Intl.Collator('en', { numeric: true })
// Every word has to be somewhere in the pair, in any order. `gpt5.5` finds `gpt-5.5` too, as only mixed words may run over a dash.
export function searcher(text: string) {
  const words = text.trim().split(/\s+/).map(plain).map(w => w.replace(/^-+|-+$/g, '')).filter(Boolean).map(w => ({ w, mixed: /[a-z]/.test(w) && /\d/.test(w) ? tight(w) : undefined }))
  // 0: does not fit. More: better, a word at the start of a part counts more than one in its middle.
  return (pair: { words: string }) => {
    let score = 1
    for (const { w, mixed } of words) {
      if (pair.words.includes(`-${w}`)) score += 2
      else if (pair.words.includes(w)) score += 1
      else if (!mixed || !tight(pair.words).includes(mixed)) return 0
    }
    return score
  }
}
export type Narrow = { text: string; provider?: string; free?: boolean }
// The rows, and how many of them each provider would show if one chose it.
export function narrowed(families: Family[], { text, provider, free }: Narrow) {
  const fits = searcher(text), counts = new Map<string, number>()
  let all = 0, gratis = 0
  const rows: (Family & { score: number })[] = []
  for (const { base, pairs } of families) {
    const found = pairs.map(pair => ({ pair, score: fits(pair) })).filter(f => f.score)
    if (!found.length) continue
    const costless = found.some(f => f.pair.free && (!provider || f.pair.provider === provider))
    if (costless) gratis++
    if (!free || found.some(f => f.pair.free)) all++
    for (const id of new Set(found.filter(f => !free || f.pair.free).map(f => f.pair.provider))) counts.set(id, (counts.get(id) ?? 0) + 1)
    const hits = found.filter(f => (!provider || f.pair.provider === provider) && (!free || f.pair.free))
    // The search chooses the row. Only the filters take providers out of it.
    if (hits.length) rows.push({ base, pairs: pairs.filter(p => (!provider || p.provider === provider) && (!free || p.free)), score: Math.max(...hits.map(h => h.score)) })
  }
  return { rows: text.trim() ? rows.sort((a, b) => b.score - a.score) : rows, counts, all, free: gratis }
}
// What to put into a list of allowed models for what somebody has typed. `fits` counts the models of a pattern.
export function patternFor(typed: string, fits: (pattern: string) => number) {
  if (typed.includes('*')) return { pattern: typed, count: fits(typed) }
  // `openrouter/anth` is the beginning of a full name.
  const words = typed.split(/\s+/), before = typed.includes('/') ? '' : '*'
  return [words, words.map(w => w.replaceAll('.', '-'))].map(list => `${before}${list.join('*')}*`).map(pattern => ({ pattern, count: fits(pattern) })).find(p => p.count)
}
