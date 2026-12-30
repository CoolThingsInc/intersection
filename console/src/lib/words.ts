import type { Limit, LimitInput, Period, Unit } from '@/api/types'

// Every screen calls the same amount the same way.
const cents = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD' })
// An amount that somebody has set is shown as it is, to the last digit.
const exactly = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 9, trailingZeroDisplay: 'stripIfInteger' })
const round = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 })
const small = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', maximumSignificantDigits: 2 })
const number = new Intl.NumberFormat('en'), digits = new Intl.NumberFormat('en', { maximumFractionDigits: 9 })
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
export const count = (n: number) => number.format(n)
export const typed = (n: number) => digits.format(n)
export const short = (n: number) => compact.format(n)
export const plural = (n: number, one: string, many = one + 's') => `${count(n)} ${n === 1 ? one : many}`
export const listed = new Intl.ListFormat('en', { type: 'conjunction' })
// Never rounds up, like the error texts of the gateway: nobody has spent more than it says.
const mills = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 3 })
export function money(nusd: number, exact = false) {
  if (!nusd) return '$0'
  // Cents alone would not add up to their sum.
  if (nusd >= 1e7 && nusd < 1e9) return mills.format(Math.floor(nusd / 1e6) / 1000)
  if (nusd >= 1e7) return cents.format(Math.floor(nusd / 1e7) / 100)
  const step = 10 ** Math.max(0, String(Math.floor(nusd)).length - 2)
  return exact ? small.format(Math.floor(nusd / step) * step / 1e9) : '<$0.01'
}
export const roundMoney = (nusd: number) => (nusd && nusd < 1e9 ? small : round).format(nusd / 1e9)
// Nothing had a price: then the sum is unknown, not zero.
export const spent = (s: { cost_nusd: number; unpriced: number }) => s.cost_nusd || !s.unpriced ? money(s.cost_nusd) : undefined
export const unknownCost = (s: { unpriced: number }) => s.unpriced ? `${plural(s.unpriced, 'request')} with unknown cost` : undefined
export const quantity = (unit: Unit, n: number) => unit === 'nusd' ? exactly.format(n / 1e9) : `${count(n)} ${unit}`
export const share = (n: number) => n > 0 && n < .001 ? '<0.1%' : `${Number((n * 100).toFixed(n < .1 ? 1 : 0))}%`
export function duration(ms: number) {
  if (ms < 1) return '<1 ms'
  if (ms < 1000) return `${Math.round(ms)} ms`
  const seconds = Math.floor(ms / 1000)
  if (seconds < 60) return `${(Math.floor(ms / 100) / 10).toFixed(1)} s`
  return seconds < 3600 ? `${Math.floor(seconds / 60)} min ${seconds % 60} s` : `${Math.floor(seconds / 3600)} h ${Math.floor(seconds % 3600 / 60)} min`
}
export const bytes = (n: number) => n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : n < 1e9 ? `${(n / 1e6).toFixed(1)} MB` : `${(n / 1e9).toFixed(1)} GB`

export const each = { minute: 'a minute', hour: 'an hour', day: 'a day', week: 'a week', month: 'a month' } as const
// In the order in which the gateway checks them, and for how long each can be limited.
export const units = ['nusd', 'tokens', 'requests'] as const
const long = ['hour', 'day', 'week', 'month'] as const
export const periods: Record<Unit, readonly Period[]> = { nusd: long, tokens: ['minute', ...long], requests: ['minute'] }
export const ceiling = (l: LimitInput) => l.raised_to ?? l.amount
export const filled = (l: Limit) => l.used / ceiling(l)
export const percent = (l: Limit) => Math.min(100, Math.floor(filled(l) * 100))
const about = (l: LimitInput) => l.only ? ` on ${l.only}` : l.each ? ' for each person' : ''
export const limitText = (l: LimitInput) => `${l.each === 'equal' && !l.amount ? 'an equal part' : l.unit === 'nusd' ? quantity(l.unit, ceiling(l)) : `${short(ceiling(l))} ${l.unit}`} ${each[l.period]}${about(l)}`
export const isWhole = (l: LimitInput) => !l.only && !l.each
export const fullest = (limits: Limit[]) => limits.toSorted((a, b) => filled(b) - filled(a))[0] as Limit | undefined
export const toneOf = (l: Limit) => filled(l) >= 1 ? 'danger' as const : filled(l) >= .8 ? 'warning' as const : undefined

// `1,000`, `0.5`, `0,5`, `0,001` and `100k` all mean what they look like.
export function amountIn(text: string) {
  const match = text.trim().replace(/[\s$]/g, '').replace(/,(\d{1,2})$|(?<=^0),(\d+)$/, (_, a, b) => `.${a ?? b}`).replaceAll(',', '').match(/^(\d+(?:\.\d+)?|\.\d+)([km]?)$/i)
  return match ? Number(match[1]) * ({ k: 1e3, m: 1e6 }[match[2].toLowerCase()] ?? 1) : undefined
}
export const scale = { nusd: 1e9, tokens: 1, requests: 1 }
export type Field = { text: string; period: Period }
// `null`: no limit. `undefined`: not an amount.
export function limitFrom(unit: Unit, { text, period }: Field): LimitInput | null | undefined {
  if (!text.trim()) return null
  const amount = Math.round((amountIn(text) ?? 0) * scale[unit])
  return amount > 0 && Number.isSafeInteger(amount) ? { unit, amount, period, raised_to: null } : undefined
}

// What the form sends for one unit. `once`: a higher amount only until the limit starts again.
// A member's limit from the settings stays one while nobody types another, or raises it only once.
export function limitOut(was: Limit | undefined, next: LimitInput | null, once: boolean): LimitInput | undefined {
  const inherited = was?.from_settings && { unit: was.unit, amount: was.amount, period: was.period, from_settings: true }
  if (!next) return inherited ? { ...inherited, raised_to: null } : undefined
  if (!once || !was || next.period !== was.period || next.amount <= was.amount) return next
  return { ...inherited || next, amount: was.amount, raised_to: next.amount }
}

const programs: Record<string, string> = { 'claude-code': 'Claude Code', codex: 'Codex', omp: 'omp', opencode: 'OpenCode', 'openai-js': 'OpenAI SDK, JavaScript', 'openai-python': 'OpenAI SDK, Python', anthropic: 'Anthropic SDK, JavaScript', 'anthropic-python': 'Anthropic SDK, Python' }
export const program = (id: string) => programs[id] ?? id
export const orphaned = { left: 'has left', suspended: 'is suspended', demoted: 'is no longer an owner' } as const
export const roleNames = { owner: 'Owner', admin: 'Admin', member: 'Member', viewer: 'Viewer' } as const
export const roleAbout = { owner: 'Everything, sign-in and settings too', admin: 'Everybody’s keys, projects, providers and people', member: 'Their own keys, usage and requests', viewer: 'Sees everything, changes nothing' } as const
export const paid = { billed: 'By usage', subscription: 'By a subscription', free: 'Free' } as const
export const formatNames = { messages: 'Messages', responses: 'Responses', chat: 'Chat', embeddings: 'Embeddings', images: 'Images', speech: 'Speech', transcriptions: 'Transcription', rerank: 'Rerank', gemini: 'Gemini' } as const
// Ours, or the number a provider puts in its own errors. People paste the whole message.
export const requestIn = (text: string) => text.match(/\bixr_[0-9A-Za-z]{6,64}/)?.[0] ?? text.match(/\breq_[0-9A-Za-z]{8,64}/)?.[0]
// The rule of the gateway, `ix/src/wire/models.blood`: `*` is any characters. A pattern with a slash is held against the whole
// name. One without is a name as people write it: neither the maker nor the date matters, and 5.6 is 5-6. With `!` in front
// it closes what it fits, whatever else opens, and a list of nothing else opens the rest.
const plainly = (text: string) => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*')
const loosely = (text: string) => text.split(/(?<=\d)[.-](?=\d)/).map(plainly).join('(?<=\\d)[.-](?=\\d)')
export const closes = (pattern: string) => pattern.startsWith('!')
export const isExcept = (patterns: string[] | null) => !!patterns?.length && patterns.every(closes)
export function matcher(patterns: string[]) {
  const open = fitting(patterns.filter(p => !closes(p))), shut = fitting(patterns.filter(closes).map(p => p.slice(1))), rest = isExcept(patterns)
  // By the name of an alias the list opens what the alias leads to, but closes only models.
  return (whole: string, model: string, alias?: string) => !shut(whole, model) && (rest || open(whole, model) || !!alias && open(alias, alias))
}
function fitting(patterns: string[]) {
  const shapes = patterns.map(p => ({ like: new RegExp(`^${plainly(p)}$`, 'i'), loose: p.includes('/') ? undefined : new RegExp(`^${loosely(p)}$`, 'i') }))
  // `model` is the name at its provider. An account sees nothing else, so there it is the whole name too.
  return (whole: string, model: string) => {
    const bare = model.slice(model.lastIndexOf('/') + 1), undated = bare.replace(/(?<=.)(-\d{4}-\d\d-\d\d|[-@]\d{8})$/, '')
    return shapes.some(({ like, loose }) => like.test(whole) || !!loose && (like.test(model) || loose.test(bare) || loose.test(undated)))
  }
}
export const allows = (models: string[] | null, id: string) => !models || matcher(models)(id, id.slice(id.indexOf('/') + 1))
// A saved secret stays with the server it was entered for.
export const originOf = (address: string) => { try { return new URL(address.trim()).origin } catch { return } }
