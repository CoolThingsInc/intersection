import known from '../../config/presets.json'
import tariff from '../../config/prices.json'
import type { Access, AccessRule, Account, Alias, Attempt, Backup, Channel, Connect, Deed, Device, Format, Invite, Key, Limit, LimitInput, Model, Month, Named, Owned, Period, Person, Preset, Price, Project, Provider, RequestDetail, RequestRow, Role, Settings, SignIn, Spread, Sums, Token, Fit, Program, Setup } from '../src/api/types'
import { windowOf } from '../src/lib/calendar'
import { allows, matcher } from '../src/lib/words'
import { closedIn, heldBy } from './rules'

export const programs: Program[] = ['claude-code', 'codex', 'omp', 'opencode']
// A made-up company with made-up numbers. Nothing here talks to a network.
export const usd = 1e9, second = 1000, minute = 60 * second, hour = 60 * minute, day = 24 * hour
export const iso = (at: number) => new Date(at).toISOString()
export const ours = new Set(['key_inactive', 'key_expired', 'owner_blocked', 'owner_suspended', 'project_expired', 'project_not_found', 'provider_blocked', 'model_blocked', 'provider_not_configured', 'provider_busy', 'model_unpriced', 'model_not_found', 'budget_exceeded', 'token_limited', 'rate_limited'])
export const theirs = new Set(['provider_unreachable', 'provider_timeout', 'provider_failed', 'provider_auth', 'provider_limit', 'stream_broken'])
export class Refused extends Error { constructor(readonly status: number, readonly code: string, message: string) { super(message) } }
// The same numbers on every run.
function dice(seed: number) {
  return () => {
    seed = seed + 0x6d2b79f5 | 0
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}
type Held<T> = Omit<T, 'keys' | 'running' | 'month' | 'limits' | 'members'> & { limits: LimitInput[]; gone?: boolean }
export type StoredPerson = Held<Person> & { password: string | null }
export type StoredProject = Held<Project> & { members: string[] | null }
export type StoredKey = Omit<Held<Key>, 'state' | 'owner' | 'nearest' | 'owner_access'> & { owner: Owned; tokens: number; client: string; usual: string[] }
export type StoredProvider = Omit<Provider, 'trouble' | 'health' | 'day' | 'month' | 'position' | 'accounts'> & { accounts: (Omit<Account, 'requests' | 'failed'> & { secret: string })[]; slow: number }
type Spent = { at: number; key: string; project: string | null; person: string | null; model: string; client: string; cost: number; paid: boolean; requests: number; failed: number; unpriced: number; input: number; cache_read: number; cache_write: number; output: number; saved: number; first: number }
export type Outcome = { status: RequestRow['status']; reason?: string; http?: number; message?: string }
export type Live = RequestDetail & { ends: number; outcome: Outcome; said: string }
export type Scene = 'team' | 'customers' | 'empty'

const chat: Format[] = ['chat']
// The gateway keeps two more things in this file, for itself.
export const presets = known.map(({ ask: _, docs: __, ...p }) => p) as Preset[]
// Dollars for a million tokens: input, output, from cache.
type Listed = [string, number, number, number, Format[]]
const list: Record<string, Listed[]> = {
  anthropic: [['claude-opus-5-6', 4, 20, .2, ['messages']], ['claude-sonnet-5-6', 2, 10, .1, ['messages']], ['claude-haiku-5-5', .1, .5, .01, ['messages']]],
  openai: [['gpt-6.3-astra', 8, 40, .4, ['responses', 'chat']], ['gpt-6-luna', .1, .5, .01, ['responses', 'chat']], ['gpt-image-2.5-sunburst', 8, 30, 2, ['images']], ['text-embedding-3-small', .02, 0, .02, ['embeddings']], ['whisper-1', 0, 0, 0, ['transcriptions']], ['tts-1', 0, 0, 0, ['speech']]],
  gemini: [['gemini-4-hydrogen', 1.5, 7.5, .075, ['gemini', 'chat']], ['gemini-4-carbon', 4, 20, .2, ['gemini', 'chat']]],
  openrouter: [['deepseek/deepseek-v4.1-flash', .05, .24, .018, chat], ['moonshotai/kimi-k3.2-flash', .3, 1.2, .006, chat]],
  plans: [['claude-opus-5-6', 4, 20, .2, ['messages', 'chat', 'responses']], ['claude-haiku-5-5', .1, .5, .01, ['messages', 'chat', 'responses']], ['gpt-6.3-astra', 8, 40, .4, ['responses', 'chat', 'messages']]],
  'office-gpu': [['qwen4-35b-a3b', 0, 0, 0, chat]],
}
// Hundreds of real names, as an aggregator has them. The price list counts in thousandths of ours.
const catalogue = (from: string, formats = chat) => (tariff.lists as unknown as Record<string, { model: string; in?: number; out?: number; read?: number }[]>)[from].map((m): Listed => [m.model, (m.in ?? 0) / 1e6, (m.out ?? 0) / 1e6, (m.read ?? 0) / 1e6, formats])
function facts(p: Pick<StoredProvider, 'id' | 'kind'>, formats: readonly Format[], maker: string | null): Pick<Model, 'native' | 'native_from' | 'context_tokens' | 'output_tokens' | 'reads' | 'makes' | 'effort'> {
  const made = ({ anthropic: 'messages', openai: 'responses', google: 'gemini' } as Record<string, Format>)[maker ?? '']
  const known = made && formats.includes(made), usual = formats.includes('chat') ? 'chat' as const : formats[0] ?? null
  const text = formats.some(f => !['embeddings', 'images', 'speech', 'transcriptions', 'rerank'].includes(f))
  return { native: known ? made : usual, native_from: known ? 'maker' : p.kind === 'openrouter' ? 'list' : 'common', context_tokens: text ? 200_000 : null, output_tokens: text ? 32_000 : null, reads: ['text'], makes: formats.includes('images') ? ['image'] : formats.includes('speech') ? ['audio'] : text || formats.includes('transcriptions') ? ['text'] : ['embedding'], effort: null }
}
const makers: [RegExp, string][] = [[/^claude/, 'anthropic'], [/^(gpt|o\d|chat|text-embedding)/, 'openai'], [/^(gemini|gemma)/, 'google'], [/^(llama|muse)/, 'meta'], [/^qwen/, 'alibaba'], [/^deepseek/, 'deepseek'], [/^(mistral|codestral|devstral|ministral)/, 'mistral'], [/^kimi/, 'moonshotai'], [/^glm/, 'zhipuai'], [/^grok/, 'xai'], [/^minimax/, 'minimax']]
function family(model: string) {
  const parts = model.toLowerCase().split('/'), base = parts.at(-1)!.replace(/-(20\d{6}|20\d\d-\d\d-\d\d)$/, '').replace(/(claude.*\d)\.(?=\d)/, '$1-')
  return { base, maker: parts.length > 1 ? parts.at(-2)! : makers.find(([like]) => like.test(base))?.[1] ?? null }
}
export const permissionsOf: Record<Role, readonly string[]> = {
  owner: ['see_all', 'manage_own', 'manage_all', 'manage_providers', 'manage_people', 'manage_telemetry', 'manage_settings', 'read_text'],
  admin: ['see_all', 'manage_own', 'manage_all', 'manage_providers', 'manage_people', 'manage_telemetry'], member: ['manage_own'], viewer: ['see_all'],
}
const limit = (dollars: number, period: Period = 'month'): LimitInput => ({ unit: 'nusd', amount: dollars * usd, period, raised_to: null })

// Of the secret inside, when it is a client that gets keys for a short time.
export const endOf = (secret: string) => {
  if (!secret.startsWith('{')) return secret.slice(-4)
  const { cloud, access_key_id: id, client_secret: hidden } = JSON.parse(secret) as Record<string, string>
  return cloud && !id ? 'machine' : (id ?? hidden).slice(-4)
}
export class World {
  people: StoredPerson[] = []; projects: StoredProject[] = []; keys: StoredKey[] = []; providers: StoredProvider[] = []; aliases: Alias[] = []
  models = new Map<string, Model>(); requests: Live[] = []; connects: (Connect & { key: string; used: boolean })[] = []
  invites: (Invite & { code: string })[] = []; signIns: SignIn[] = []; tokens: Token[] = []; channels: Channel[] = []; deeds: Deed[] = []; backups: Backup[] = []
  sessions: { token: string; id: string; person: string; browser: string; system: string; created: number; seen: number }[] = []
  hidden: { who: string; what: string; until: number }[] = []
  settings!: Settings
  setupCode: string | null = null
  busy = true
  /** Kinds of alarms that the overview shows, or all of them. */
  alarms: string[] | null = null
  private spent = new Map<string, Spent[]>()
  private spentOn = new Map<string, Spent[]>()
  private windows = new Map<string, [number, number]>()
  private roll = dice(7)
  private serial = 0
  scene: Scene = 'team'
  constructor(scene: Scene = 'team', readonly address = 'https://llm.example.com', readonly now = Date.now) { this.load(scene) }

  mint(prefix: string, length = 10) { return `${prefix}_${(++this.serial).toString(36).padStart(4, '0').toUpperCase()}${this.pick('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', length)}` }
  pick(from: string, n: number) { return Array.from({ length: n }, () => from[Math.floor(this.roll() * from.length)]).join('') }
  letters(n: number) { return this.pick('abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789', n) }
  person(id: string) { return this.find(this.people, id, 'person') }
  project(id: string) { return this.find(this.projects, id, 'project') }
  key(id: string) { return this.find(this.keys, id, 'key') }
  provider(id: string) { return this.find(this.providers, id, 'provider') }
  find<T extends { id: string; gone?: boolean }>(from: T[], id: string, what: string): T { return from.find(x => x.id === id && !x.gone) ?? fail(404, 'not_found', `There is no such ${what}.`) }
  owner({ kind, id }: Owned) { return (kind === 'person' ? this.people : this.projects).find(o => o.id === id)! }
  get zone() { return this.settings.time_zone }
  rows(from: number, to = Infinity, keys?: string[]) { return (keys ? keys.flatMap(k => this.spent.get(k) ?? []) : [...this.spent.values()].flat()).filter(s => s.at >= from && s.at < to) }
  running(match: (r: Live) => boolean = () => true) { return this.requests.filter(r => r.status === 'running' && match(r)) }

  sums(rows: Spent[]): Sums {
    const s = { ...this.month(rows), failed: 0, tokens: { input: 0, cache_read: 0, cache_write: 0, output: 0 }, cache_saved_nusd: 0 }
    let slow = 0, timed = 0
    for (const r of rows) {
      s.failed += r.failed; s.cache_saved_nusd += r.saved
      s.tokens.input += r.input; s.tokens.cache_read += r.cache_read; s.tokens.cache_write += r.cache_write; s.tokens.output += r.output
      if (r.first && r.at > this.now() - 30 * day) { slow += r.first * r.requests; timed += r.requests }
    }
    const read = s.tokens.input + s.tokens.cache_read + s.tokens.cache_write
    const p50 = timed ? Math.round(slow / timed) : 0
    const spread = (n: number, tail: number): Spread | null => timed ? { p50: Math.round(n), p95: Math.round(n * tail) } : null
    return { ...s, cache_share: read ? s.tokens.cache_read / read : null, first_token_ms: spread(p50, 2.6), tokens_per_second: spread(52_000 / Math.max(p50, 1), .4) }
  }
  month(rows: Spent[]): Month {
    const m = { cost_nusd: 0, subscription_nusd: 0, requests: 0, unpriced: 0 }
    for (const r of rows) { m.cost_nusd += r.cost; if (!r.paid) m.subscription_nusd += r.cost; m.requests += r.requests; m.unpriced += r.unpriced }
    return m
  }
  used(l: LimitInput, of: { kind: 'key' | 'person' | 'project'; id: string }): Limit {
    const [from, to] = this.window(l.period)
    const all = of.kind === 'key' ? this.rows(from, to, [of.id]) : of.kind === 'person' ? this.rows(from, to, this.keys.filter(k => k.owner.id === of.id).map(k => k.id)) : (this.spentOn.get(of.id) ?? []).filter(s => s.at >= from && s.at < to)
    const rows = l.only ? all.filter(s => allows([l.only!], s.model)) : all
    if (l.each) {
      const by = new Map<string, number>()
      for (const s of rows) { const { owner } = this.keys.find(k => k.id === s.key)!; if (owner.kind === 'person') by.set(owner.id, (by.get(owner.id) ?? 0) + s.cost) }
      const whole = this.project(of.id), base = l.each === 'equal' ? whole.limits.find(x => x.unit === 'nusd' && x.period === l.period && !x.only && !x.each) : undefined
      return { ...l, amount: base ? Math.floor(base.amount / (whole.members?.length || 1)) : l.amount, used: Math.round(Math.max(0, ...by.values())), resets_at: iso(to), from_settings: false }
    }
    const used = l.unit === 'requests' ? rows.reduce((n, s) => n + s.requests, 0) : l.period === 'minute' ? 0 : l.unit === 'tokens' ? of.kind === 'key' ? this.keys.find(k => k.id === of.id)!.tokens : 0 : rows.reduce((n, s) => n + s.cost, 0)
    return { ...l, used: Math.round(used), resets_at: iso(to), from_settings: !!l.from_settings }
  }
  /** The limits in force. A member without a limit on money of their own has the one from the settings. */
  limitsOf(owner: Owned): LimitInput[] {
    const held = this.owner(owner), most = this.settings.member_limit_nusd, own = held.limits.find(l => l.unit === 'nusd' && !l.only)
    if (!('role' in held) || held.role === 'owner' || held.role === 'admin' || !most || own && !own.from_settings) return held.limits
    return [{ unit: 'nusd', amount: most, period: 'month', raised_to: own?.raised_to ?? null, from_settings: true }, ...held.limits.filter(l => l !== own)]
  }
  /** What the owner of a key may use. Members without a rule of their own have the one from the settings. */
  accessOf(owner: Owned): AccessRule | null {
    const held = this.owner(owner), { member_access } = this.settings
    if (held.access) return { ...held.access, from_settings: false }
    return member_access && 'role' in held && (held.role === 'member' || held.role === 'viewer') ? { ...member_access, from_settings: true } : null
  }
  held(k: StoredKey, project?: StoredProject | null) { return heldBy({ ...k, owner: { ...k.owner, name: this.owner(k.owner).name }, owner_access: this.accessOf(k.owner) }, project && project.id !== k.owner.id ? project : undefined) }
  /** What a key may name and can hold a conversation. An alias stands there by its own name, and does not open what is behind it by theirs. */
  openTo(k: StoredKey): Model[] {
    const held = this.held(k), can = (m: Model | undefined, alias?: string) => { const p = m && this.providers.find(p => p.id === m.provider); return !!p?.enabled && !!m!.native && !!m!.makes?.includes('text') && p.accounts.some(a => a.enabled && (!a.models || matcher(a.models)(m!.name, m!.name))) && !closedIn(held, p, m!.name, alias) }
    return [...[...this.models.values()].filter(m => can(m)), ...this.aliases.flatMap(({ name, targets }) => { const m = targets.map(t => this.models.get(`${t.provider}/${t.model}`)).find(m => can(m, name)); return m ? [{ ...m, id: name, name, base: name, maker: null }] : [] })]
  }
  window(period: Period) {
    const at = `${period} ${this.zone}`, t = this.now()
    let found = this.windows.get(at)
    if (!found || t < found[0] || t >= found[1]) this.windows.set(at, found = windowOf(period, t, this.zone))
    return found
  }
  thisMonth() { return this.window('month')[0] }
  shownKey(k: StoredKey): Key {
    const owner = this.owner(k.owner)
    const limits = k.limits.map(l => this.used(l, { kind: 'key', id: k.id }))
    const of = (l: Limit) => l.used / (l.raised_to ?? l.amount)
    const all = [...limits.map(limit => ({ owner: { kind: 'key' as const, id: k.id, name: k.name }, limit })), ...this.limitsOf(k.owner).map(l => ({ owner: { ...k.owner, name: owner.name }, limit: this.used(l, k.owner) }))].sort((a, b) => of(b.limit) - of(a.limit))
    const nearest: Key['nearest'] = all[0] ?? null, over = !!nearest && of(nearest.limit) >= 1
    const { tokens: _, gone: __, client: ___, usual: ____, ...rest } = k
    return {
      ...rest, limits, nearest, owner: { ...k.owner, name: owner.name }, owner_access: this.accessOf(k.owner), running: this.running(r => r.key?.id === k.id).length, month: this.month(this.rows(this.thisMonth(), Infinity, [k.id])),
      recording_until: k.recording_until && Date.parse(k.recording_until) > this.now() ? k.recording_until : null,
      state: !k.enabled ? 'off' : 'active' in owner && !owner.active ? 'owner_suspended' : owner.blocked ? 'owner_blocked' : 'pays_alone' in owner && owner.expires_at && Date.parse(owner.expires_at) <= this.now() ? 'project_expired' : k.expires_at && Date.parse(k.expires_at) <= this.now() ? 'expired' : over ? 'limited' : 'ok',
    }
  }
  shownProject({ gone: _, ...p }: StoredProject, viewer?: string): Project {
    return {
      ...p, members: p.members && p.members.map(id => ({ id, name: this.person(id).name })), limits: p.limits.map(l => this.used(l, { kind: 'project', id: p.id })),
      keys: this.keys.filter(k => !k.gone && k.owner.id === p.id).length, running: this.running(r => r.project?.id === p.id).length,
      month: this.month((this.spentOn.get(p.id) ?? []).filter(s => s.at >= this.thisMonth() && (!viewer || s.person === viewer))),
    }
  }
  shownPerson({ gone: _, password: __, ...p }: StoredPerson): Person {
    const own = this.keys.filter(k => !k.gone && k.owner.id === p.id)
    return { ...p, access: this.accessOf({ kind: 'person', id: p.id }), keys: own.length, running: this.running(r => r.owner?.id === p.id).length, limits: this.limitsOf({ kind: 'person', id: p.id }).map(l => this.used(l, { kind: 'person', id: p.id })), month: this.month(this.rows(this.thisMonth(), Infinity, own.map(k => k.id))) }
  }
  shownProvider(p: StoredProvider, index: number): Provider {
    const t = this.now()
    const own = this.requests.filter(r => r.provider === p.id && r.status !== 'running')
    const blame = (r: Live) => !!r.reason && theirs.has(r.reason)
    const recent = own.filter(r => Date.parse(r.started_at) > t - 10 * minute && !ours.has(r.reason ?? ''))
    const failed = recent.filter(blame)
    const rows = this.rows(t - 31 * day).filter(s => s.model.startsWith(`${p.id}/`))
    const { slow: _, accounts, ...rest } = p
    const step = 30 * minute, end = Math.ceil(t / step) * step
    const today = this.sums(rows.filter(s => s.at > t - day))
    return {
      ...rest, position: index + 1, models: [...this.models.values()].filter(m => m.provider === p.id).length,
      accounts: accounts.map(({ secret: ___, ...a }, i) => ({ ...a, requests: a.enabled ? Math.round(today.requests * a.weight / accounts.reduce((n, x) => n + x.weight, 0)) : 0, failed: a.enabled && !i ? today.failed : 0, state: a.enabled ? a.state : 'off' })),
      trouble: failed.length >= 5 && failed.length * 2 > recent.length ? { failed: failed.length, requests: recent.length, reason: failed[0].reason!, since: failed.at(-1)!.started_at } : null,
      health: { step_minutes: 30, to: iso(end), levels: Array.from({ length: 48 }, (_, i) => {
        if (!p.enabled) return -1
        const inside = own.filter(r => { const at = Date.parse(r.started_at); return at >= end - (48 - i) * step && at < end - (47 - i) * step && !ours.has(r.reason ?? '') })
        const bad = inside.filter(blame).length
        return !bad ? 0 : bad * 2 > inside.length ? 2 : 1
      }) },
      day: today, month: this.sums(rows.filter(s => s.at >= this.thisMonth())),
    }
  }

  // One request through the same checks, in the same order.
  attempt(k: StoredKey, asked: string, { project, at = this.now(), lasts, outcome, client }: { project?: string; at?: number; lasts?: number; outcome?: Outcome; client?: string } = {}): Live {
    const alias = this.aliases.find(a => a.name === asked)
    const down = (id: string) => this.requests.slice(0, 30).filter(r => r.provider === id && r.reason === 'provider_unreachable' && Date.parse(r.started_at) > at - 5 * minute).length > 4
    const targets = alias?.targets.map(t => `${t.provider}/${t.model}`) ?? [asked]
    const key = this.shownKey(k), owner = this.owner(k.owner)
    const named = k.owner.kind === 'project' ? k.owner.id : project
    const known = named ? this.projects.find(x => x.id === named && !x.gone) : undefined
    const over = !!known?.expires_at && Date.parse(known.expires_at) <= at, alone = !!known?.pays_alone && k.owner.kind === 'person'
    // What is closed is skipped like what does not answer. When nothing is left, the refusal names the first.
    const held = this.held(k, known)
    const shut = (t: string) => { const [id, ...rest] = t.split('/'); return closedIn(held, this.provider(id), rest.join('/'), alias?.name) }
    const chosen = targets.findIndex(t => !alias || !down(t.split('/')[0]) && !shut(t))
    const full = targets[Math.max(chosen, 0)], closed = shut(full)
    const [id, ...rest] = full.split('/')
    const p = this.provider(id), model = rest.join('/')
    // Every rule may name accounts, and only those that all of them name are used.
    const may = p.accounts.filter(a => a.enabled && held.every(({ rule }) => { const own = rule.providers?.find(o => o.id === id)?.accounts; return !own || own.includes(a.id) }))
    const holders = [{ kind: 'key' as const, id: k.id, name: k.name, limits: key.limits }, { ...k.owner, name: owner.name, limits: this.limitsOf(k.owner).map(l => this.used(l, k.owner)) }].filter(() => !alone).concat(known && known.id !== k.owner.id ? [{ kind: 'project', id: known.id, name: known.name, limits: known.limits.map(l => this.used(l, { kind: 'project', id: known.id })) }] : [])
    const out = holders.flatMap(h => h.limits.filter(l => l.used >= (l.raised_to ?? l.amount)).map(l => ({ ...h, l })))[0]
    const refusal: [string, number] | undefined = outcome ? undefined : key.state === 'off' ? ['key_inactive', 403] : key.state === 'expired' ? ['key_expired', 403] : key.state === 'owner_suspended' ? ['owner_suspended', 403] :
      key.state === 'owner_blocked' ? ['owner_blocked', 403] : key.state === 'project_expired' || over ? ['project_expired', 403] : named && !known ? ['project_not_found', 403] : closed ? [closed.reason, 403] : !may.length ? ['provider_not_configured', 503] :
      !this.models.get(full)?.price && p.billing !== 'free' && holders.some(h => h.limits.some(l => l.unit === 'nusd')) ? ['model_unpriced', 403] : out ? out.l.period === 'minute' ? ['rate_limited', 429] : [out.l.unit === 'nusd' ? 'budget_exceeded' : 'token_limited', 402] : undefined
    const format = this.models.get(full)?.formats[0] ?? p.formats[0]
    const account = may[0] ?? p.accounts[0]
    const before: Attempt[] = refusal ? [] : targets.slice(0, Math.max(chosen, 0)).map(t => {
      const [gone, ...name] = t.split('/')
      const a = this.provider(gone).accounts[0]
      return { provider: gone, account: { id: a.id, name: a.name }, model: name.join('/'), http_status: null, reason: 'provider_unreachable', ms: 10_002 }
    })
    const made: Live = {
      id: this.mint('ixr', 18), started_at: iso(at), status: refusal ? 'failed' : 'running', reason: refusal?.[0] ?? null, http_status: refusal?.[1] ?? null, provider: id, model,
      key: { id: k.id, name: k.name }, owner: { ...k.owner, name: owner.name }, project: known ? { id: known.id, name: known.name } : null,
      more: 0, provider_said: null, cost_nusd: refusal ? 0 : null, billing: p.billing, duration_ms: refusal ? 1 + Math.floor(this.roll() * 4) : null,
      method: 'POST', path: `${alias ? '' : `/${id}`}${{ messages: '/v1/messages', responses: '/v1/responses', chat: '/v1/chat/completions', embeddings: '/v1/embeddings', images: '/v1/images/generations', speech: '/v1/audio/speech', transcriptions: '/v1/audio/transcriptions', rerank: '/v1/rerank', gemini: `/v1beta/models/${model}:streamGenerateContent` }[format]}`,
      client: client ?? k.client, session: /claude-cli|codex|opencode|omp/.test(client ?? k.client) ? `${k.id}-${Math.floor(at / (180 * minute))}` : null,
      first_byte_ms: null, provider_request_id: null, trace: { checked: .2, sent: refusal ? null : .9, head: null, first_token: null, done: refusal ? 1 : null }, tokens: null, price: null,
      error: refusal ? {
        message: null, retry_at: null, why: null, now: null, whose: /^(provider|model)_blocked$/.test(refusal[0]) ? closed!.whose : null, value: refusal[0] === 'project_not_found' ? named! : /^(provider|model)_blocked$/.test(refusal[0]) ? closed!.value : /^model/.test(refusal[0]) ? full : null,
        limit: (refusal[1] === 402 || refusal[1] === 429) && out ? { scope: out.kind, id: out.id, name: out.name, unit: out.l.unit, amount: out.l.raised_to ?? out.l.amount, used: out.l.used, period: out.l.period, resets_at: out.l.resets_at } : null,
      } : null,
      text: k.recording_until && Date.parse(k.recording_until) > at ? { state: 'recorded', expires_at: iso(at + 3 * day) } : { state: 'none', expires_at: null },
      pays_alone: alone, stopped_by: null, asked: alias?.name ?? model, attempts: refusal ? [] : [...before, { provider: id, account: { id: account.id, name: account.name }, model, http_status: null, reason: null, ms: 0 }],
      translated: null,
      ends: refusal ? at : at + (lasts ?? 1500 + this.roll() * 24_000), outcome: outcome ?? { status: 'ok' }, said: 'Yes: the invoice was paid on December 21, so the subscription is active until January 21.',
    }
    k.last_used_at = iso(Math.max(at, Date.parse(k.last_used_at ?? iso(0))))
    const device = k.devices.find(d => d.tools.length) ?? k.devices[0]
    if (device) device.last_used_at = k.last_used_at
    this.requests.unshift(made)
    return made
  }
  // What the rules say today to a request that one of them has refused.
  stillShut(r: Live): NonNullable<RequestDetail['error']>['now'] {
    const k = this.keys.find(k => k.id === r.key?.id && !k.gone), project = r.project && this.projects.find(p => p.id === r.project!.id && !p.gone)
    if (!/^(provider|model)_blocked$/.test(r.reason ?? '') || !k || r.project && !project) return null
    const alias = this.aliases.find(a => a.name === r.asked), held = this.held(k, project)
    const all = (alias?.targets ?? [{ provider: r.provider!, model: r.model! }]).flatMap(({ provider, model }) => { const p = this.providers.find(p => p.id === provider); return p ? [{ shut: closedIn(held, p, model, alias?.name), on: p.accounts.some(a => a.enabled) }] : [] })
    if (all.length && all.every(a => a.shut)) return all[0].shut!
    return all.some(a => !a.shut && a.on) && ['ok', 'limited'].includes(this.shownKey(k).state) ? { open: true } : null
  }
  finish(r: Live, outcome = r.outcome, at = r.ends, counted = true) {
    const full = `${r.provider}/${r.model}`, ok = outcome.status === 'ok', left = outcome.status === 'cancelled', silent = outcome.reason === 'provider_unreachable'
    const price = this.models.get(full)?.price, agent = /claude-cli|codex|opencode|omp/.test(r.client ?? '')
    const input = Math.floor(200 + this.roll() * 3000), cache_read = agent ? Math.floor(20_000 + this.roll() * 110_000) : Math.floor(this.roll() * 4000), cache_write = Math.floor(cache_read / 40), output = Math.floor(80 + this.roll() * 2600)
    const cost = price ? Math.round((input * price.input_nusd + cache_read * (price.cache_read_nusd ?? price.input_nusd) + cache_write * (price.cache_write_nusd ?? price.input_nusd) + output * price.output_nusd) / 1e6) : 0
    const lasted = Math.max(1, Math.round(at - Date.parse(r.started_at))), first = silent ? null : Math.round(Math.min(lasted, this.provider(r.provider!).slow * (.6 + this.roll() * 1.4)))
    Object.assign(r, {
      status: outcome.status, reason: outcome.reason ?? null, provider_said: outcome.message ?? null, http_status: silent ? 502 : outcome.http ?? (ok || left ? 200 : null), duration_ms: lasted, cost_nusd: left ? null : !ok ? 0 : price || r.billing === 'free' ? cost : null, first_byte_ms: first,
      provider_request_id: silent ? null : `req_${this.letters(24)}`, trace: { ...r.trace, head: first && first * .8, first_token: ok ? first : null, done: lasted },
      tokens: ok ? { input, cache_read, cache_write, output, reasoning: Math.floor(output / 3), image_input: 0, image_output: 0, searches: 0, audio_input: 0, audio_output: 0, audio_ms: 0, characters: 0 } : null,
      price: ok || left ? { match: price || r.billing === 'free' ? 'exact' : null, temporary: !!this.models.get(full)?.same_as, estimated: left, approx: false } : null,
      error: ok ? null : { message: outcome.message ?? null, limit: null, retry_at: outcome.reason === 'provider_limit' ? iso(at + 78 * minute) : null, value: null, why: null, whose: null, now: null },
    })
    const last = r.attempts.at(-1)
    if (last) Object.assign(last, { http_status: silent ? null : r.http_status, reason: r.reason, ms: lasted })
    if (counted && (ok || theirs.has(r.reason ?? ''))) this.add({ at: Date.parse(r.started_at), key: r.key!.id, project: r.project?.id ?? null, person: r.owner?.kind === 'person' ? r.owner.id : null, model: full, client: programOf(r.client), cost: ok ? cost : 0, paid: r.billing === 'billed',
      requests: 1, failed: ok ? 0 : 1, unpriced: ok && !price && r.billing !== 'free' ? 1 : 0, ...ok ? { input, cache_read, cache_write, output } : { input: 0, cache_read: 0, cache_write: 0, output: 0 }, saved: ok && price ? cache_read * (price.input_nusd - (price.cache_read_nusd ?? price.input_nusd)) / 1e6 : 0, first: first ?? 0 })
  }
  private add(s: Spent) {
    for (const [map, at] of [[this.spent, s.key], [this.spentOn, s.project]] as const) if (at) { const own = map.get(at); if (own) own.push(s); else map.set(at, [s]) }
  }
  cut(match: (r: Live) => boolean, by: Named) {
    for (const r of this.running(match)) { this.finish(r, { status: 'cancelled', reason: 'stopped' }, this.now()); r.stopped_by = by }
  }
  tick() {
    for (const r of this.running()) if (r.ends <= this.now()) this.finish(r)
    const busy = this.busy ? this.keys.filter(k => k.enabled && !k.gone && k.last_used_at && this.providers.some(p => k.usual[0]?.startsWith(`${p.id}/`))) : []
    if (busy.length && this.running().length < 5 && this.roll() < .25) { const k = busy[Math.floor(this.roll() * Math.min(busy.length, 6))]; this.attempt(k, k.usual[0]) }
  }
  addProvider(p: Preset, name: string, more: Partial<StoredProvider>, account?: { name: string; secret: string; weight: number }) {
    const id = slug(name)
    if (this.providers.some(x => x.id === id && !(x as { gone?: boolean }).gone)) fail(409, 'name_taken', `There is already a provider ${id}.`)
    const made: StoredProvider = { id, name, kind: p.kind, address: p.address, formats: p.formats, paths: p.paths, billing: p.billing, prices: p.prices, zone: null, enabled: true, untested: false, news: null, models: 0, models_at: iso(this.now()), native: [], proxy: null, most_at_once: 0, headers: [], slow: 800, ...more, accounts: [] }
    this.providers.push(made)
    if (account) this.addAccount(made, account)
    if (!made.untested) this.addModels(made, p.id)
    return made
  }
  addModels(made: StoredProvider, preset = '', more?: Listed[]) {
    const { id } = made
    for (const [model, input, output, cached, formats] of more ?? list[id] ?? list[preset] ?? [['llama-4-maverick', .2, .6, .02, chat] as const]) {
      const billed = made.billing !== 'free'
      const price: Price | null = billed ? { input_nusd: input * usd, output_nusd: output * usd, cache_read_nusd: cached * usd, cache_write_nusd: made.kind === 'anthropic' ? input * 1.25 * usd : null, minute_nusd: model === 'whisper-1' ? 6_000_000 : null, characters_nusd: model === 'tts-1' ? 15_000_000_000 : null } : null
      this.models.set(`${id}/${model}`, { id: `${id}/${model}`, provider: id, name: model, ...family(model), first_token_ms: input || output ? Math.round(made.slow * (.5 + this.roll())) : null, formats: [...formats], seen_at: iso(this.now() - 2 * hour), price, price_from: made.kind === 'openrouter' ? 'answer' : billed ? 'list' : 'free', same_as: null, ...facts(made, formats, family(model).maker) })
    }
    this.applyNative(made)
  }
  // An owner's rules come first; what the catalogue said is kept beside, for when they go.
  applyNative(p: StoredProvider) {
    for (const m of this.models.values()) if (m.provider === p.id) {
      const rule = p.native.find(r => matcher([r.models])(m.name, m.name)), before = facts(p, m.formats, m.maker)
      Object.assign(m, rule ? { native: rule.format, native_from: 'owner' } : { native: before.native, native_from: before.native_from })
    }
  }
  addAccount(p: StoredProvider, { name, secret, weight }: { name: string; secret: string; weight: number }) {
    const outside = /^(env|file):/.test(secret)
    p.accounts.push({ id: this.mint('acc', 6), name, tail: secret && !outside ? endOf(secret) : null, source: outside ? secret : null, weight, enabled: true, state: 'ok', until: null, resting: [], models: null, secret })
  }
  addProject(name: string, id = slug(name)) {
    if (this.projects.some(p => !p.gone && (p.id === id || p.name.toLowerCase() === name.toLowerCase()))) fail(409, 'name_taken', `There is already a project named ${name}.`)
    const made: StoredProject = { id, name, blocked: false, expires_at: null, pays_alone: false, repositories: [], members: null, limits: [], access: null }
    this.projects.push(made)
    return made
  }
  addKey(name: string, owner: Owned, more: Partial<StoredKey> = {}) {
    if (this.keys.some(k => !k.gone && k.name.toLowerCase() === name.toLowerCase())) fail(409, 'name_taken', `There is already a key named ${name}.`)
    const made: StoredKey = { id: this.mint('key', 6), name, devices: [], owner, enabled: true, created_at: iso(this.now()), expires_at: null, last_used_at: null, providers: null, models: null, recording_until: null, limits: [], tokens: 0, client: 'OpenAI/JS 7.82.1', usual: [], ...more }
    this.keys.push(made)
    return made
  }
  setupFor(on: Program[] = [...programs]): Setup {
    const is = (p: Program) => on.includes(p)
    return { name: this.settings.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'intersection', programs: {
      'claude-code': { on: is('claude-code'), model: null, opus: null, sonnet: null, haiku: null }, codex: { on: is('codex'), how: 'default', model: null }, omp: { on: is('omp'), how: 'own', model: null, fast: null }, opencode: { on: is('opencode'), how: 'own', model: null } } }
  }
  // What a key has for each program: its own format, one it understands, or nothing.
  fitsOf(k: StoredKey, setup?: Setup): Record<Program, Fit> {
    const open = this.openTo(k)
    const instead = (['anthropic', 'openai'] as const).filter(maker => open.some(m => m.maker === maker && m.native === (maker === 'anthropic' ? 'messages' : 'responses')))
    const one = (name: string, format: Format, whose: string): Fit => open.some(m => m.native === format) ? { state: 'ready', why: null } :
      open.some(m => m.formats.includes(format)) ? { state: 'needs_model', why: `This key has no ${whose} model. Choose one for ${name}.` } : { state: 'no_model', why: open.length ? `This key has no model that ${name} understands.` : this.providers.length ? 'This key has no model yet.' : 'There is no provider yet.' }
    const any: Fit = open.length ? { state: 'ready', why: null, instead } : { ...one('omp', 'messages', ''), instead }
    const claude = one('Claude Code', 'messages', 'Anthropic'), codex = one('Codex', 'responses', 'OpenAI'), c = setup?.programs['claude-code']
    // Where the program's own model is closed to the key, another one stands in.
    const has = (kind: string) => open.some(m => m.base.includes(kind)), near = open.find(m => m.native === 'messages')?.base ?? null
    const stands = (kind: 'opus' | 'sonnet' | 'haiku') => c?.[kind] ?? (claude.state === 'needs_model' ? c?.model ?? null : has(kind) ? null : near)
    return { 'claude-code': { ...claude, uses: { model: c?.model ?? null, opus: stands('opus'), sonnet: stands('sonnet'), haiku: stands('haiku') } }, codex: { ...codex, uses: { model: setup?.programs.codex.model ?? null } }, omp: any, opencode: any }
  }
  access(k: StoredKey, setup: Setup): Access {
    const at = this.settings.public_url, v1 = `${at}/v1`, fits = this.fitsOf(k, setup), c = setup.programs
    const open = this.openTo(k)
    const models = Object.fromEntries(open.map(m => [m.id, m.native!])), offer = (open.find(m => m.maker === 'anthropic') ?? open[0])?.id ?? null
    const whose = (name?: string | null) => name && `${open.find(m => m.base === name || m.id === name)?.native === 'messages' ? 'anthropic' : 'openai'}/${name}`
    const instead = (p: Program) => fits[p].instead?.length ? { providers: fits[p].instead, model: whose(c[p].model), fast: whose(c[p].fast), offer: whose(open.find(m => m.maker === 'anthropic' || m.maker === 'openai')?.base) } : null
    return { name: setup.name, models, programs: { 'claude-code': { ...c['claude-code'], ...fits['claude-code'].uses, url: at }, codex: { ...c.codex, ...fits.codex.uses, url: v1 },
      omp: { ...c.omp, url: v1, messages_url: at, gemini_url: `${at}/v1beta`, offer, instead: instead('omp') }, opencode: { ...c.opencode, url: v1, messages_url: v1, gemini_url: `${at}/v1beta`, offer, instead: instead('opencode') } } }
  }
  // The console waits for a computer: this plays the script on it.
  claim() {
    const c = this.connects.findLast(c => !c.used && Date.parse(c.expires_at) > this.now())
    if (!c) return
    c.used = true
    const k = this.key(c.key)
    k.devices.push({ id: this.mint('dev', 6), kind: 'computer', name: 'MacBook-Pro', tail: this.letters(4), tools: programs.filter(p => c.setup.programs[p].on), connect_id: c.id, setup: structuredClone(c.setup), created_at: iso(this.now()), last_used_at: iso(this.now()), kept: false })
    const model = [...this.models.values()].find(m => m.formats.includes('messages')) ?? [...this.models.values()][0]
    if (model) this.finish(this.attempt(k, model.id, { client: 'claude-cli/2.1.357', at: this.now() - 1900, lasts: 1900 }))
    return k
  }
  deed(actor: Deed['actor'], action: string, target: Deed['target'], changes: Deed['changes'] = {}, at = this.now()) {
    this.deeds.unshift({ id: String(++this.serial), at: iso(at), actor, address: actor.kind === 'server' ? null : '10.0.4.7', action, target, changes })
  }

  load(scene: Scene) {
    this.scene = scene
    Object.assign(this, { people: [], projects: [], keys: [], providers: [], aliases: [], requests: [], connects: [], invites: [], signIns: [], tokens: [], channels: [], deeds: [], backups: [], sessions: [], hidden: [], setupCode: null, busy: scene !== 'empty', roll: dice(7), serial: 0 })
    this.models.clear(); this.spent.clear(); this.spentOn.clear(); this.windows.clear()
    const t = this.now()
    this.settings = { name: scene === 'empty' ? 'Intersection' : 'Acme', public_url: this.address, time_zone: scene === 'empty' ? 'UTC' : 'Europe/Berlin', passwords: true, passwords_left: 0, passwords_locked: true, own_keys: true, member_limit_nusd: scene === 'empty' ? 0 : 50 * usd, member_access: null,
      request_days: 30, text_days: 3, fresh_prices: true, otlp_url: scene === 'empty' ? '' : 'https://otlp.example.com', otlp_headers_set: scene !== 'empty', otlp_texts: false, otlp_error: null }
    if (scene === 'empty') { this.setupCode = '7KQ2M9XWPD4HTR8C'; return }
    const from = (id: string) => presets.find(p => p.id === id)!
    const secret = (prefix: string) => `${prefix}${this.letters(30)}`
    const anthropic = this.addProvider(from('anthropic'), 'Anthropic', { slow: 940 }, { name: 'Main', secret: secret('sk-ant-'), weight: 3 })
    this.addAccount(anthropic, { name: 'Reserve', secret: 'env:ANTHROPIC_RESERVE', weight: 1 })
    anthropic.accounts[1].resting = [{ model: 'claude-opus-5-6', until: iso(t + 25 * minute), why: 'limited' }, { model: 'claude-fable-6', until: iso(t + 40 * minute), why: 'missing' }]
    this.addProvider(from('openai'), 'OpenAI', { slow: 610 }, { name: 'Main', secret: secret('sk-'), weight: 1 })
    this.addProvider(from('cliproxy'), 'Plans', { slow: 1100, address: 'http://cliproxy:8317' }, { name: 'Team', secret: secret('key-'), weight: 1 })
    this.addProvider(from('gemini'), 'Gemini', { name: 'Google Gemini', slow: 480 }, { name: 'Main', secret: 'file:/run/secrets/gemini', weight: 1 })
    this.addProvider(from('openrouter'), 'OpenRouter', { slow: 1310 }, { name: 'Main', secret: secret('sk-or-'), weight: 1 })
    this.addAccount(this.providers.at(-1)!, { name: 'Reserve', secret: secret('sk-or-'), weight: 1 })
    this.providers.at(-1)!.accounts[1].state = 'unpaid'
    this.addProvider(from('ollama'), 'Office GPU', { slow: 300, address: 'http://10.0.4.12:11434', enabled: false }, { name: 'No key', secret: '', weight: 1 })
    if (scene === 'customers') {
      this.addModels(this.provider('openrouter'), '', [...catalogue('openrouter'), ...catalogue('openrouter').filter((_, i) => i % 14 === 0).map((m): Listed => [`${m[0]}:free`, 0, 0, 0, chat])])
      this.addModels(this.provider('openai'), '', catalogue('openai', ['responses', 'chat']).slice(0, 90)); this.addModels(this.provider('anthropic'), '', catalogue('anthropic', ['messages']))
      // Twenty accounts, and most of them are off.
      const nim = this.addProvider(from('nvidia'), 'NVIDIA NIM', { slow: 700, billing: 'free' }, { name: 'Key 1', secret: secret('nvapi-'), weight: 1 })
      for (let i = 2; i <= 20; i++) this.addAccount(nim, { name: `Key ${i}`, secret: secret('nvapi-'), weight: 1 })
      nim.accounts.forEach((x, i) => { if (![3, 8, 15].includes(i)) Object.assign(x, { enabled: false, state: 'off' }) })
      this.addModels(nim, '', catalogue('deepinfra').slice(0, 150))
      this.provider('openrouter').accounts[1].models = ['*:free']
    }
    this.aliases = [{ name: 'fast', targets: [{ provider: 'gemini', model: 'gemini-4-hydrogen' }, { provider: 'openai', model: 'gpt-6-luna' }] }, { name: 'smart', targets: [{ provider: 'anthropic', model: 'claude-opus-5-6' }, { provider: 'openai', model: 'gpt-6.3-astra' }] }]
    const person = (name: string, role: Role, more: Partial<StoredPerson> = {}) => {
      const first = name.split(' ')[0].toLowerCase()
      this.people.push({ id: this.mint('per', 6), name, email: `${first}@example.com`, role, active: true, blocked: false, origin: 'okta', groups: ['engineering'], role_from: { sign_in: 'Okta', group: 'engineering' }, last_seen_at: iso(t - this.roll() * 30 * hour), limits: [], access: null, password: null, connected: ['okta'], ...more })
      return this.people.at(-1)!
    }
    const alice = person('Alice Novak', 'owner', { origin: null, password: 'crossroads at noon', role_from: null, groups: ['engineering', 'gateway-admins'], last_seen_at: iso(t) })
    const ben = person('Ben Ortiz', 'admin', { origin: null, connected: [], password: 'crossroads at noon', groups: ['gateway-admins'], role_from: { sign_in: 'Okta', group: 'gateway-admins' } })
    const chloe = person('Chloe Martin', 'member', { limits: [limit(300)] }), dina = person('Dina Weber', 'member', { password: 'crossroads at noon', limits: [limit(50)] }), erik = person('Erik Sund', 'member')
    person('Farah Aziz', 'viewer', { password: 'crossroads at noon', groups: ['finance'], role_from: { sign_in: 'Okta', group: 'finance' } })
    const goran = person('Goran Petrov', 'member', { active: false, last_seen_at: iso(t - 12 * day) })
    if (scene === 'customers') for (let i = 0; i < 130; i++) person(`${['Ana', 'Bo', 'Carl', 'Dora', 'Emil', 'Freya', 'Hugo', 'Ines', 'Jonas', 'Kira'][i % 10]}${i} ${['Berg', 'Costa', 'Dahl', 'Evans', 'Fischer', 'Garcia', 'Holm'][i % 7]}`, 'member', { active: i % 2 === 0 })
    for (const [name, repositories, members, limits] of [
      ['Support bot', ['github.com/acme/support-bot'], null, [limit(800)]], ['Website search', ['github.com/acme/website'], null, []], ['Mobile app', [], null, [limit(400)]], ['Research', [], [chloe.id, dina.id], []], ['Partner API', [], [alice.id, ben.id], [limit(100)]],
    ] as const) Object.assign(this.addProject(name), { repositories, members, limits })
    const cli = 'claude-cli/2.1.357'
    // One rule of each kind: for every member, for one of them, for a project and for a key that may do less than its project.
    const every = (...ids: string[]) => ids.map(id => ({ id, accounts: null })), main = (id: string) => ({ id, accounts: [this.provider(id).accounts[0].id] })
    this.settings.member_access = { providers: every('anthropic', 'openai', 'plans', 'gemini'), models: null }
    chloe.access = { providers: [main('anthropic'), ...every('plans', 'openai')], models: ['*opus*', '*sonnet*', 'gpt-6.3-astra'] }
    this.project('research').access = { providers: every('openai', 'gemini', 'openrouter'), models: null }
    Object.assign(this.project('research'), { expires_at: iso(this.now() + 2 * day) })
    this.project('partner-api').access = { providers: null, models: ['gpt-*', 'text-embedding-*'] }
    const seeds: [string, Owned['kind'], string, number, string[], string, Partial<StoredKey>?][] = [
      ['Alice Novak', 'person', alice.id, 214.6, ['anthropic/claude-opus-5-6', 'openai/gpt-6.3-astra', 'anthropic/claude-haiku-5-5'], cli], ['Ben Ortiz', 'person', ben.id, 121.35, ['openai/gpt-6.3-astra', 'anthropic/claude-sonnet-5-6'], 'codex_cli_rs/0.165.0'],
      ['Chloe Martin', 'person', chloe.id, 246.95, ['plans/claude-opus-5-6', 'plans/gpt-6.3-astra'], cli], ['Dina Weber', 'person', dina.id, 11.8, ['anthropic/claude-sonnet-5-6', 'openai/gpt-6-luna'], 'opencode/2.6.7'],
      ['Support bot production', 'project', 'support-bot', 512.2, ['anthropic/claude-sonnet-5-6', 'openai/gpt-6-luna', 'openai/text-embedding-3-small'], 'OpenAI/JS 7.82.1'], ['Support bot staging', 'project', 'support-bot', 46.8, ['openai/gpt-6-luna'], 'OpenAI/JS 7.82.1', { recording_until: iso(t + 42 * minute) }],
      ['Website search', 'project', 'website-search', 312.44, ['openai/text-embedding-3-small', 'gemini/gemini-4-hydrogen'], 'OpenAI/Python 3.76.1'], ['Mobile app backend', 'project', 'mobile-app', 204.8, ['gemini/gemini-4-hydrogen', 'openai/gpt-image-2.5-sunburst'], 'Anthropic/JS 1.25.0'],
      ['Research notebooks', 'project', 'research', 118.03, ['openrouter/deepseek/deepseek-v4.1-flash', 'gemini/gemini-4-carbon'], 'OpenAI/Python 3.76.1', { limits: [limit(150)], providers: [...every('gemini'), main('openrouter')] }], ['Partner API', 'project', 'partner-api', 58.2, ['openai/gpt-6-luna'], 'OpenAI/JS 7.80.0', { expires_at: iso(t + 2.6 * day), models: ['openai/gpt-6-luna', 'openai/text-embedding-3-small'] }],
      ['Data labelling', 'project', 'research', 12.08, ['openai/gpt-6-luna'], 'opencode/2.6.7', { limits: [{ unit: 'tokens', amount: 100_000, period: 'hour', raised_to: null }], tokens: 104_310 }], ['Erik Sund', 'person', erik.id, 0, [], cli],
      ['Nightly review', 'project', 'website-search', 3.4, ['openai/gpt-6-luna'], 'OpenAI/JS 7.82.1', { enabled: false }], ['Goran Petrov', 'person', goran.id, 9.16, ['plans/gpt-6.3-astra'], 'codex_cli_rs/0.165.0'],
    ]
    if (scene === 'customers') for (let i = 0; i < 1180; i++) {
      const name = `Customer ${1000 + i}`
      this.addProject(name).limits = [limit(20)]
      seeds.push([`${name} production`, 'project', slug(name), Math.round(this.roll() ** 3 * 2100) / 100, ['openai/gpt-6-luna'], 'OpenAI/JS 7.82.1'])
    }
    const first = this.thisMonth()
    for (const [name, kind, id, dollars, usual, client, more] of seeds) {
      const mine = kind === 'person', quiet = !usual.length
      const device = (as: Device['kind'], label: string, tools: string[] = [], ago = 0): Device => ({ id: this.mint('dev', 6), kind: as, name: label, tail: this.letters(4), tools, connect_id: null, setup: as === 'computer' && name !== 'Ben Ortiz' ? this.setupFor(tools as Program[]) : null, created_at: iso(t - 40 * day), last_used_at: quiet ? null : iso(t - ago), kept: as === 'server' })
      const k = this.addKey(name, { kind, id }, { usual, client, created_at: iso(t - 40 * day), last_used_at: quiet ? null : iso(t - this.roll() * 40 * hour), ...more })
      k.devices = mine ? [device('computer', { 'Alice Novak': 'MacBook-Pro', 'Ben Ortiz': 'ben-thinkpad', 'Dina Weber': 'MacBook-Air' }[name] ?? 'laptop', client.startsWith('codex') ? ['codex', 'omp'] : ['claude-code', 'codex'], 2 * minute), ...name === 'Alice Novak' || name === 'Dina Weber' ? [device('computer', 'build-server', ['opencode'], 5 * day)] : []] : [device('server', 'Server')]
      if (quiet) continue
      // Two months that add up to the sum above since the first of this month.
      const rows: Spent[] = [], step = scene === 'customers' && name.startsWith('Customer') ? day : day / 4
      const program = programOf(client), agent = mine
      for (let at = first - 32 * day; at < t; at += step) usual.forEach((model, i) => {
        const weekend = [0, 6].includes(new Date(at).getUTCDay()) ? agent ? .15 : .5 : 1
        const x = (.3 + this.roll()) * weekend / (i + 1) * (name === 'Support bot production' && at > t - 6 * day && at < t - 5 * day ? 4 : 1)
        const requests = 1 + Math.floor(x * (agent ? 24 : 190)), p = this.provider(model.split('/')[0])
        rows.push({ at: at + 1, key: k.id, person: mine ? id : null, project: mine ? this.roll() < .3 ? 'support-bot' : null : id, model, client: program, cost: /embedding/.test(model) ? x / 50 : x, paid: p.billing === 'billed', requests, failed: Math.floor(requests * this.roll() * .02), unpriced: 0, input: 0, cache_read: 0, cache_write: 0, output: 0, saved: 0, first: /embedding/.test(model) ? 0 : p.slow * (.8 + this.roll() * .4) })
      })
      const total = rows.filter(r => r.at >= first).reduce((n, r) => n + r.cost, 0) || 1
      for (const r of rows) {
        const price = this.models.get(r.model)!.price!, c = agent ? .93 : .38, i = price.input_nusd, cr = price.cache_read_nusd!, cw = price.cache_write_nusd ?? i
        r.cost = Math.round(r.cost / total * dollars * usd)
        const read = r.cost * 1e6 / ((1 - c) * (.9 * i + .1 * cw) + c * cr + .02 * price.output_nusd)
        Object.assign(r, { input: Math.round((1 - c) * .9 * read), cache_write: Math.round((1 - c) * .1 * read), cache_read: Math.round(c * read), output: Math.round(.02 * read), saved: Math.round(c * read * (i - cr) / 1e6) })
        this.add(r)
      }
    }
    // The last two days one by one, oldest first. The sums above already count them.
    const by = (name: string) => this.keys.find(k => k.name === name)!
    const busy = ['Alice Novak', 'Ben Ortiz', 'Chloe Martin', 'Dina Weber', 'Support bot production', 'Support bot staging', 'Website search', 'Mobile app backend', 'Research notebooks', 'Partner API'].map(by)
    const rejected: Outcome = { status: 'failed', reason: 'provider_rejected', http: 400, message: 'messages.14.content.0: `tool_use` ids were found without `tool_result` blocks immediately after: toolu_01Vq8. Each `tool_use` block must have a corresponding `tool_result` block in the next message.' }
    for (let i = 160; i > 0; i--) {
      const k = busy[Math.floor(this.roll() * busy.length)], at = t - i * i * 6500 - 11 * minute, x = this.roll()
      const outcome: Outcome = x < .9 ? { status: 'ok' } : x < .93 ? { status: 'cancelled', reason: 'client_left' } : x < .95 ? { status: 'failed', reason: 'provider_limit', http: 429, message: 'This request would exceed your account’s rate limit. Please try again later.' } :
        x < .97 ? rejected : x < .985 ? { status: 'failed', reason: 'stream_broken' } : { status: 'failed', reason: 'provider_failed', http: 529, message: 'Overloaded' }
      const r = this.attempt(k, k.usual[Math.floor(this.roll() * k.usual.length)], { at, outcome, project: k.owner.kind === 'person' && this.roll() < .4 ? 'support-bot' : undefined })
      this.finish(r, undefined, undefined, false)
    }
    const fresh = this.models.get('openai/gpt-6.3-astra')!
    this.models.set('openai/gpt-6-luna-acme', { ...fresh, id: 'openai/gpt-6-luna-acme', name: 'gpt-6-luna-acme', price: null, price_from: null })
    this.finish(this.attempt(by('Ben Ortiz'), 'openai/gpt-6-luna-acme', { at: t - 26 * minute, outcome: { status: 'ok' } }))
    for (let i = 14; i > 0; i--) this.finish(this.attempt(by(i % 3 ? 'Support bot production' : 'Alice Novak'), 'anthropic/claude-sonnet-5-6', { at: t - 40 * second - i * 32 * second, lasts: 10_000, outcome: { status: 'failed', reason: 'provider_unreachable', http: 502 } }))
    this.finish(this.attempt(by('Website search'), 'smart', { at: t - 215 * second, lasts: 4100 }))
    this.finish(this.attempt(by('Alice Novak'), 'anthropic/claude-opus-5-6', { at: t - 210 * second, lasts: 640, outcome: rejected }))
    for (let i = 6; i > 0; i--) this.attempt(by('Data labelling'), 'openai/gpt-6-luna', { at: t - 200 * second - i * 1200 }).more = i === 1 ? 4211 : 0
    this.attempt(by('Partner API'), 'openai/gpt-6.3-astra', { at: t - 170 * second }).more = 38; this.attempt(by('Research notebooks'), 'openai/gpt-6-luna-acme', { at: t - 160 * second })
    this.attempt(by('Dina Weber'), 'openai/gpt-6-luna-acme', { at: t - 150 * second, client: 'codex_cli_rs/0.165.0' }); this.attempt(by('Nightly review'), 'openai/gpt-6-luna', { at: t - 145 * second }); this.attempt(by('Ben Ortiz'), 'openai/gpt-6.3-astra', { at: t - 140 * second, project: 'suport-bot' })
    // Closed by a key, by a person, by the settings and by a project that the request names.
    for (const [name, model, ago, project] of [['Research notebooks', 'openai/gpt-6.3-astra', 138], ['Chloe Martin', 'gemini/gemini-4-carbon', 134], ['Chloe Martin', 'anthropic/claude-haiku-5-5', 130], ['Dina Weber', 'openrouter/moonshotai/kimi-k3.2-flash', 126], ['Alice Novak', 'anthropic/claude-opus-5-6', 122, 'research'], ['Ben Ortiz', 'anthropic/claude-haiku-5-5', 114, 'partner-api']] as [string, string, number, string?][]) this.attempt(by(name), model, { at: t - ago * second, project })
    for (const [name, model, lasts] of [['Alice Novak', 'anthropic/claude-opus-5-6', 95], ['Support bot production', 'openai/gpt-6.3-astra', 40], ['Website search', 'openai/gpt-6-luna', 14], ['Mobile app backend', 'gemini/gemini-4-hydrogen', 9]] as const) this.attempt(by(name), model, { at: t - (lasts * .45) * second, lasts: lasts * second })
    this.requests.sort((a, b) => b.started_at.localeCompare(a.started_at))

    this.invites = [{ id: this.mint('inv', 6), email: 'hana@example.com', role: 'member', created_by: 'Ben Ortiz', expires_at: iso(t + 5 * day), code: 'HANA2M9XWPD4HTR8' }]
    this.signIns = [
      { id: 'okta', name: 'Okta', issuer: 'https://acme.okta.com', client_id: '0oa8k2v1xqTz4fJc5d7', secret_set: true, scopes: 'openid profile email groups', groups_claim: 'groups', domains: ['example.com'], default_role: null, enabled: true, trust_email: false, people: 6, last_sign_in_at: iso(t - 4 * minute), callback_url: `${this.address}/auth/okta/callback`,
        last_test: { at: iso(t - 2 * hour), by: 'Alice Novak', ok: true, message: null, came: { name: 'Alice Novak', email: 'alice@example.com', groups: ['engineering', 'gateway-admins'] }, role: 'admin', role_group: 'gateway-admins', projects: ['support-bot', 'research'] },
        rules: [{ group: 'gateway-admins', role: 'admin', project: null }, { group: 'engineering', role: 'member', project: null }, { group: 'engineering', role: null, project: 'support-bot' }, { group: 'engineering', role: null, project: 'research' }, { group: 'finance', role: 'viewer', project: null }] },
      { id: 'google', name: 'Google', issuer: 'https://accounts.google.com', client_id: '514806-acme.apps.googleusercontent.com', secret_set: true, scopes: 'openid profile email', groups_claim: 'groups', domains: ['example.com'], default_role: 'member', enabled: true, trust_email: false, people: 0, last_sign_in_at: null, callback_url: `${this.address}/auth/google/callback`, last_test: null, rules: [] },
    ]
    this.settings.passwords_locked = false
    this.tokens = [{ id: this.mint('tok', 6), name: 'Terraform', tail: '9fKd', role: 'admin', scim: false, created_by: 'Alice Novak', created_by_left: false, orphaned: null, expires_at: iso(t + 80 * day), last_used_at: iso(t - 3 * hour) }, { id: this.mint('tok', 6), name: 'Old export', tail: 'pL7c', role: 'viewer', scim: false, created_by: 'Goran Petrov', created_by_left: true, orphaned: null, expires_at: null, last_used_at: iso(t - 13 * day) }, { id: this.mint('tok', 6), name: 'Okta provisioning', tail: 'wQ2x', role: 'admin', scim: true, created_by: scene === 'customers' ? 'Goran Petrov' : 'Alice Novak', created_by_left: false, orphaned: scene === 'customers' ? 'demoted' : null, expires_at: null, last_used_at: iso(t - 11 * minute) }]
    this.channels = [{ id: this.mint('chn', 6), name: '#llm-alerts', kind: 'slack', events: ['limit_reached', 'provider_in_trouble', 'account_refused', 'backup_late'], enabled: true, last_error: null }, { id: this.mint('chn', 6), name: 'On-call', kind: 'webhook', events: ['provider_in_trouble'], enabled: true, last_error: 'https://hooks.example.com answered 404.' }]
    this.backups = Array.from({ length: 8 }, (_, i) => { const at = Math.floor(t / hour) * hour - i * hour; return { name: `ix-${iso(at).slice(0, 13)}.db`, at: iso(at), bytes: 41_200_000 - i * 90_000, ok: true } })
    const as = (p: StoredPerson): Deed['actor'] => ({ kind: 'person', id: p.id, name: p.name }), okta: Deed['actor'] = { kind: 'sign_in', id: 'okta', name: 'Okta' }, terraform: Deed['actor'] = { kind: 'token', id: this.tokens[0].id, name: 'Terraform' }
    const target = (kind: string, x: Named) => ({ kind, id: x.id, name: x.name })
    for (const [ago, who, action, what, changes] of [
      [30 * day, { kind: 'server', id: 'ix', name: 'ix login' }, 'make_link', target('person', alice), {}], [12 * day, okta, 'change', target('person', goran), { active: [true, false] }], [9 * day, as(alice), 'create', target('sign_in', this.signIns[1]), {}],
      [6 * day, as(ben), 'change', target('project', this.project('support-bot')), { limits: [[limit(600)], [limit(800)]] }], [5.5 * day, as(alice), 'change', { kind: 'settings', id: 'settings', name: 'Settings' }, { member_access: [null, this.settings.member_access] }], [5.2 * day, as(ben), 'change', target('person', chloe), { access: [null, chloe.access] }], [5.1 * day, as(ben), 'change', target('key', by('Research notebooks')), { providers: [null, by('Research notebooks').providers] }], [5 * day, as(alice), 'change', target('person', ben), { role: ['member', 'admin'] }], [3 * day, terraform, 'create', target('key', by('Data labelling')), {}],
      [2 * day, as(ben), 'connect', target('key', by('Dina Weber')), { device: [null, 'MacBook-Air'] }], [26 * hour, as(ben), 'change', target('key', by('Nightly review')), { enabled: [true, false] }], [5 * hour, as(ben), 'invite', { kind: 'invite', id: 'hana@example.com', name: 'hana@example.com' }, { role: [null, 'member'] }],
      [40 * minute, as(alice), 'change', target('key', by('Support bot staging')), { recording_until: [null, iso(t + 42 * minute)] }], [11 * minute, as(alice), 'read', { kind: 'request', id: this.requests[30].id, name: this.requests[30].id }, {}], [4 * minute, okta, 'sign_in', target('person', chloe), {}],
    ] as [number, Deed['actor'], string, Deed['target'], Deed['changes']][]) this.deed(who, action, what, changes, t - ago)
  }
}
export const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
export const programOf = (client: string | null) => ({ 'claude-cli': 'claude-code', codex_cli_rs: 'codex', 'OpenAI/JS': 'openai-js', 'OpenAI/Python': 'openai-python', 'Anthropic/JS': 'anthropic' }[client?.match(/^(.+?)[\s/][\d.]+$/)?.[1] ?? ''] ?? client?.split('/')[0] ?? 'unknown')
export function fail(status: number, code: string, message: string): never { throw new Refused(status, code, message) }
