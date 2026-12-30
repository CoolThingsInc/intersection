import type { AccessRule, Named, Attention, Connect, Deed, Device, Format, Group, Holder, Invite, Key, Limit, LimitInput, Me, Model, Overview, Page, Permission, Person, Preset, Prices, Project, RequestDetail, RequestGroup, RequestGroups, RequestRow, Role, Section, Session, SignIn, State, Test, Token, Top, Usage } from '../src/api/types'
import { events, groups, roles, type Choice, type Program, type Setup } from '../src/api/types'
import { dayOf, plusDays, startOf } from '../src/lib/calendar'
import { opener } from '../src/lib/access'
import { matcher } from '../src/lib/words'
import { endOf, programs, day, fail, hour, iso, minute, permissionsOf, presets, Refused, slug, World, type Live, type StoredKey, type StoredPerson } from './world'

// The API of the gateway in memory: the same paths, shapes and errors.
type Body = Record<string, any>
type Call = { world: World; me: StoredPerson; may: (p: Permission) => boolean; need: (...p: Permission[]) => void; id: string; sub: string; rest: string; body: Body; query: URLSearchParams; token: string }
type Route = (c: Call) => unknown
const made = (value: unknown) => Response.json(value, { status: 201 })
const invalid = (message: string) => fail(400, 'invalid', message)
const mayOf = (w: World, p: StoredPerson) => permissionsOf[p.role].filter(x => x !== 'manage_own' || p.role !== 'member' || w.settings.own_keys) as Permission[]
const meOf = (w: World, p: StoredPerson): Me => ({ id: p.id, name: p.name, email: p.email, role: p.role, may: mayOf(w, p) })
function session(w: World, p?: StoredPerson): Session {
  return { me: p ? { id: p.id, name: p.name, email: p.email, role: p.role, has_password: !!p.password, may_set_password: !p.origin, connected: p.connected } : null, ways: { password: w.settings.passwords, sign_in: w.signIns.filter(s => s.enabled).map(({ id, name }) => ({ id, name })), setup: !!w.setupCode }, name: w.settings.name }
}
function enter(w: World, p: StoredPerson, status = 200) {
  const token = w.letters(43)
  w.sessions.push({ token, id: w.mint('ses', 6), person: p.id, browser: 'Chrome', system: 'macOS', created: w.now(), seen: w.now() })
  p.last_seen_at = iso(w.now())
  return Response.json(session(w, p), { status, headers: { 'set-cookie': `ix_session=${token}; Path=/; HttpOnly; SameSite=Lax` } })
}
function paged<T>(all: T[], q: URLSearchParams, size = 50): Page<T> {
  const from = Number(q.get('cursor') ? atob(q.get('cursor')!) : 0), n = Number(q.get('limit') ?? size)
  return { items: all.slice(from, from + n), next: all.length > from + n ? btoa(String(from + n)) : null, total: all.length }
}
const search = (q: URLSearchParams, ...words: (string | null | undefined)[]) => words.some(w => w?.toLowerCase().includes((q.get('search') ?? '').trim().toLowerCase()))
const byName = <T extends { name: string }>(list: T[]) => list.toSorted((a, b) => a.name.localeCompare(b.name))
// A list in some order and in sections, as `ix/src/manage/lists.blood` makes it. Whoever has no limit stands last either way.
function arranged<T extends { name: string; month: { cost_nusd: number } }>(list: T[], q: URLSearchParams, by: Record<string, (row: T) => number | string>, sectionOf: (row: T, group: string) => Omit<Section, 'rows' | 'cost_nusd'> & { rank: number }) {
  const sort = q.get('sort') ?? 'name', back = sort.startsWith('-'), rank = by[sort.replace('-', '')], group = q.get('group'), sections = new Map<string, Section & { rank: number }>()
  const compare = (a: number | string, b: number | string) => a === Infinity || b === Infinity ? Number(a === Infinity) - Number(b === Infinity) : (typeof a === 'string' ? a.localeCompare(b as string) : a - (b as number)) * (back ? -1 : 1)
  const rows = byName(list).sort((a, b) => sort === '-name' ? b.name.localeCompare(a.name) : rank ? compare(rank(a), rank(b)) : 0)
  if (!group) return { rows, sections: [] }
  const at = (row: T) => { const s = sectionOf(row, group); return `${s.kind} ${s.id}` }
  for (const row of rows) { const s = sections.get(at(row)) ?? { ...sectionOf(row, group), rows: 0, cost_nusd: 0 }; s.rows++; s.cost_nusd += row.month.cost_nusd; sections.set(at(row), s) }
  const inOrder = [...sections.values()].sort((a, b) => (group === 'owner' && sort.endsWith('spent') ? (a.cost_nusd - b.cost_nusd) * (back ? -1 : 1) : a.rank - b.rank) || a.name.localeCompare(b.name))
  return { rows: inOrder.flatMap(s => rows.filter(row => at(row) === `${s.kind} ${s.id}`)), sections: inOrder.map(({ rank: _, ...s }) => s) }
}
const shareOf = (limits: Limit[]) => limits.length ? Math.max(...limits.map(l => l.used / (l.raised_to ?? l.amount))) : Infinity
const actor = (p: StoredPerson): Deed['actor'] => ({ kind: 'person', id: p.id, name: p.name })
const row = ({ id, started_at, status, reason, http_status, provider, model, key, owner, project, cost_nusd, billing, duration_ms, more, provider_said }: Live): RequestRow =>
  ({ id, started_at, status, reason, http_status, provider, model, key, owner, project, cost_nusd, billing, duration_ms, more, provider_said })
const seen = ({ world: w, me, may }: Call) => may('see_all') ? w.requests : w.requests.filter(r => r.owner?.id === me.id)
function keyFor(c: Call, id = c.id) {
  const k = c.world.key(id)
  if (!c.may('see_all') && k.owner.id !== c.me.id) fail(404, 'not_found', 'There is no such key.')
  return k
}
// Everybody's keys, or one's own.
function changing(c: Call) {
  const k = keyFor(c)
  if (!c.may('manage_all')) { if (k.owner.id !== c.me.id || c.me.role === 'viewer') c.need('manage_all'); if (['limits', 'providers', 'models', 'expires_at'].some(f => f in (c.body ?? {}))) c.need('manage_own') }
  return k
}
// What changed, for the audit log.
function change<T extends object>(target: T, patch: Partial<T>) {
  const out: Deed['changes'] = {}
  for (const [k, v] of Object.entries(patch)) if (JSON.stringify(target[k as keyof T]) !== JSON.stringify(v)) out[k] = [target[k as keyof T], v]
  Object.assign(target, patch)
  return out
}
// The two lists of a rule, checked. What has been deleted since may be sent back, and a key may name more than its owner has.
function lists(w: World, part: Body, was: Partial<AccessRule> | null, at = '') {
  const no = (path: string, why: string) => invalid(`${at}${path}: ${why}`), { providers, models } = part
  if (providers) {
    if (!Array.isArray(providers)) no('providers', 'expected a list or null.')
    providers.forEach(({ id, accounts }: { id: string; accounts?: string[] | null }, i: number) => {
      const before = was?.providers?.find(o => o.id === id), known = w.providers.find(p => p.id === id)
      if (!known && !before) no(`providers[${i}].id`, `there is no provider ${id}.`)
      if (providers.findIndex((o: { id: string }) => o.id === id) !== i) no(`providers[${i}].id`, `${id} is named twice.`)
      if (accounts && !accounts.length) no(`providers[${i}].accounts`, 'name an account, or leave the provider out.')
      accounts?.forEach((a, n) => { if (accounts.indexOf(a) !== n) no(`providers[${i}].accounts[${n}]`, `${a} is named twice.`); if (!known?.accounts.some(x => x.id === a) && !before?.accounts?.includes(a)) no(`providers[${i}].accounts[${n}]`, `${known?.name ?? id} has no account ${a}.`) })
    })
    part.providers = providers.map(({ id, accounts }: { id: string; accounts?: string[] | null }) => ({ id, accounts: accounts ?? null }))
  }
  if (models && !(Array.isArray(models) && models.every((m: unknown) => typeof m === 'string' && m))) no('models', 'expected a list of names or null.')
}
function ruleIn(w: World, body: Body, field: 'access' | 'member_access', was: AccessRule | null) {
  if (!body[field]) return
  const stray = Object.keys(body[field]).find(k => k !== 'providers' && k !== 'models')
  if (stray) invalid(`${field}.${stray} is not known.`)
  lists(w, body[field], was, `${field}.`)
  body[field] = { providers: body[field].providers ?? null, models: body[field].models ?? null }
}
const only = (body: Body, ...names: string[]) => Object.fromEntries(Object.entries(body).filter(([k]) => names.includes(k)))

function attention({ world: w, me, may }: Call): Attention[] {
  const t = w.now(), out: Attention[] = []
  const all = may('see_all')
  if (all && !w.providers.length) return [{ kind: 'no_provider' }]
  if (all && !w.requests.length) return [{ kind: 'no_request' }]
  const shown = w.providers.map((p, i) => w.shownProvider(p, i))
  if (all) for (const p of shown) {
    if (p.trouble) out.push({ kind: 'provider_in_trouble', provider: { id: p.id, name: p.name }, ...p.trouble, aliases: w.aliases.filter(a => a.targets[0]?.provider === p.id && a.targets.length > 1).map(a => a.name) })
    for (const a of p.accounts) if (a.state === 'refused' || a.state === 'unpaid') out.push({ kind: `account_${a.state}`, provider: { id: p.id, name: p.name }, account: { id: a.id, name: a.name }, since: iso(t - 20 * minute) })
  }
  if (all) for (const p of shown) if (p.enabled) for (const a of p.accounts) if (a.enabled && a.state === 'needs_key') out.push({ kind: 'account_needs_key', provider: { id: p.id, name: p.name }, account: { id: a.id, name: a.name } })
  if (may('manage_settings')) for (const k of w.tokens) if (k.orphaned) out.push({ kind: 'token_orphaned', token: { id: k.id, name: k.name }, maker: { id: w.people.find(p => p.name === k.created_by)!.id, name: k.created_by }, why: k.orphaned })
  if (all && w.scene === 'customers') out.push({ kind: 'disk_low', free_bytes: 1.9e9, size_bytes: 40e9 }, { kind: 'journal_behind', at: iso(t - 4 * minute), waited: 1840, refused: 12 })
  const holders: (Holder & { name: string; limits: LimitInput[] })[] = [
    ...w.projects.filter(p => !p.gone && all).map(p => ({ ...p, kind: 'project' as const })), ...w.people.filter(p => p.active && (all || p.id === me.id)).map(p => ({ ...p, kind: 'person' as const, limits: w.limitsOf({ kind: 'person', id: p.id }) })),
    ...w.keys.filter(k => !k.gone && k.enabled && (all || k.owner.id === me.id)).map(k => ({ ...k, kind: 'key' as const })),
  ]
  const limits = holders.flatMap(h => h.limits.filter(l => l.period !== 'minute').map(l => ({ h, l: w.used(l, h) }))).map(x => ({ ...x, share: x.l.used / (x.l.raised_to ?? x.l.amount) })).filter(x => x.share >= .8).sort((a, b) => b.share - a.share)
  for (const { h, l, share } of limits) {
    const left = (l.raised_to ?? l.amount) - l.used, pace = l.period === 'month' ? l.used / Math.max(1, (t - w.thisMonth()) / day) : 0, ends = pace ? t + left / pace * day : Infinity
    out.push({ kind: share >= 1 ? 'limit_reached' : 'limit_near', owner: { kind: h.kind, id: h.id, name: h.name }, limit: l, runs_out_at: share < 1 && ends < Date.parse(l.resets_at) ? iso(ends) : null })
  }
  for (const k of w.keys) if (!k.gone && k.enabled && k.expires_at && Date.parse(k.expires_at) > t && Date.parse(k.expires_at) < t + 3 * day && (all || k.owner.id === me.id)) out.push({ kind: 'key_expires', key: { id: k.id, name: k.name }, at: k.expires_at, requests: w.month(w.rows(t - 7 * day, Infinity, [k.id])).requests })
  if (all) for (const p of w.projects) if (!p.gone && !p.blocked && p.expires_at && Date.parse(p.expires_at) > t && Date.parse(p.expires_at) < t + 3 * day) out.push({ kind: 'project_expires', project: { id: p.id, name: p.name }, at: p.expires_at, requests: w.month(w.rows(t - 7 * day).filter(s => s.project === p.id)).requests })
  if (all) for (const [model, list] of Object.entries(Object.groupBy(w.rows(t - 7 * day).filter(s => s.unpriced), s => s.model))) if (!w.models.get(model)?.price) out.push({ kind: 'model_unpriced', model, requests: list!.length })
  const weight = (a: Attention) => a.kind === 'provider_in_trouble' || a.kind === 'account_refused' || a.kind === 'account_unpaid' || a.kind === 'account_needs_key' || a.kind === 'disk_low' ? 0 : a.kind === 'limit_reached' ? 1 : 2
  return out.sort((a, b) => weight(a) - weight(b))
}
// What it is, apart from its numbers, as `ix.manage` has it.
function markOf(a: Attention) {
  const id = (of?: { id: string }) => of?.id ?? ''
  if ('limit' in a) return [a.kind, a.owner.kind, a.owner.id, a.limit.unit, a.limit.amount, a.limit.raised_to, a.limit.resets_at].join(' ')
  if (a.kind === 'provider_in_trouble') return `${a.kind} ${a.provider.id} ${a.reason}`
  return [a.kind, id('account' in a ? a.account : 'token' in a ? a.token : 'key' in a ? a.key : 'project' in a ? a.project : undefined), 'model' in a ? a.model : ''].join(' ')
}
function halves(c: Call) {
  const all = attention(c).filter(({ kind }) => c.world.alarms?.includes(kind) ?? true), gone = c.world.hidden.filter(h => h.who === c.me.id && h.until > c.world.now()).map(h => h.what)
  return { attention: all.filter(a => !gone.includes(markOf(a))), hidden: all.filter(a => gone.includes(markOf(a))) }
}
function nameOf(w: World, group: Group, id: string) {
  return group === 'project' ? w.projects.find(p => p.id === id)?.name ?? id : group === 'person' ? w.people.find(p => p.id === id)?.name ?? id : group === 'key' ? w.keys.find(k => k.id === id)?.name ?? id : group === 'provider' ? w.providers.find(p => p.id === id)?.name ?? id : id
}
type Row = ReturnType<World['rows']>[number]
const groupOf = (s: Row, g: Group) => (g === 'project' ? s.project : g === 'person' ? s.person : g === 'key' ? s.key : g === 'model' ? s.model : g === 'provider' ? s.model.split('/')[0] : s.client) ?? ''
function series(w: World, rows: Row[], from: string, to: string) {
  const hourly = from === to
  const points: number[] = []
  if (hourly) for (let at = startOf(from, w.zone); at < Math.min(startOf(plusDays(from, 1), w.zone), w.now()); at += hour) points.push(at)
  else for (let d = from; d <= to; d = plusDays(d, 1)) points.push(startOf(d, w.zone))
  return points.map((at, i) => {
    const s = w.sums(rows.filter(r => r.at >= at && r.at < (points[i + 1] ?? (hourly ? at + hour : startOf(plusDays(to, 1), w.zone)))))
    return { at: iso(at), cost_nusd: s.cost_nusd, requests: s.requests, failed: s.failed, first_token_ms: s.first_token_ms }
  })
}
function rowsFor(c: Call, from: number, to: number) {
  const rows = c.world.rows(from, to)
  return c.may('see_all') ? rows : rows.filter(s => s.person === c.me.id)
}
function overview(c: Call): Overview {
  const { world: w, me, query } = c
  const to = dayOf(w.now(), w.zone), days = { today: 1, '7d': 7, '30d': 30 }[query.get('period') ?? '30d'] ?? invalid('period must be today, 7d or 30d.')
  const from = plusDays(to, 1 - days), start = startOf(from, w.zone), rows = rowsFor(c, start, Infinity)
  const before = w.sums(rowsFor(c, start - days * day, w.now() - days * day))
  const top = (g: keyof Overview['top']): Top[] => {
    const all = Object.entries(Object.groupBy(rows, s => groupOf(s, g))).map(([id, list]) => { const { cost_nusd, requests, failed, first_token_ms } = w.sums(list!); return { id: id || null, name: id ? nameOf(w, g, id) : null, cost_nusd, requests, failed, first_token_ms } }).sort((a, b) => b.cost_nusd - a.cost_nusd)
    const known = all.filter(x => x.id), worth: ((t: Top) => number)[] = [t => t.cost_nusd, t => t.requests, t => t.failed, t => t.first_token_ms?.p50 ?? 0]
    const first = new Set(worth.flatMap(of => known.filter(of).sort((a, b) => of(b) - of(a)).slice(0, 5)))
    return [...known.filter(x => first.has(x)), ...all.filter(x => !x.id)]
  }
  const all = c.may('see_all'), running = seen(c).filter(r => r.status === 'running')
  return {
    from, to, step: days === 1 ? 'hour' : 'day', ...halves(c), total: w.sums(rows), before: before.requests ? before : null, series: series(w, rows, from, to).map(p => p),
    top: all ? { project: top('project'), person: top('person'), key: top('key'), model: top('model') } : { project: [], person: [], key: [], model: [] },
    running: { count: running.length, items: running.toSorted((a, b) => a.started_at.localeCompare(b.started_at)).slice(0, 5).map(row) },
    mine: all ? null : { limits: w.limitsOf({ kind: 'person', id: me.id }).map(l => w.used(l, { kind: 'person', id: me.id })), keys: w.keys.filter(k => !k.gone && k.owner.id === me.id).map(k => w.shownKey(k)), projects: w.projects.filter(p => !p.gone && (!p.members || p.members.includes(me.id))).slice(0, 50).map(p => w.shownProject(p, me.id)), latest: seen(c).slice(0, 5).map(row) },
  }
}
function usage(c: Call): Usage {
  const { world: w, query: q } = c
  const [from, to] = [q.get('from') ?? '', q.get('to') ?? ''], group = groups.find(g => g === q.get('group')) ?? invalid('group is not known.')
  if (![from, to].every(d => /^\d{4}-\d\d-\d\d$/.test(d) && Date.parse(d)) || to < from) invalid('from and to must be days like 2026-12-24.')
  const rows = rowsFor(c, startOf(from, w.zone), startOf(plusDays(to, 1), w.zone)).filter(s => (['project', 'person', 'key', 'model', 'provider'] as const).every(g => !q.get(g) || groupOf(s, g) === q.get(g)))
  const inner: Group = group === 'model' ? 'key' : 'model'
  const split = (list: Row[], g: Group) => Object.entries(Object.groupBy(list, s => groupOf(s, g))).map(([id, own]) => ({ id, own: own!, sums: w.sums(own!) })).sort((a, b) => b.sums.cost_nusd - a.sums.cost_nusd)
  return {
    from, to, group, total: w.sums(rows), step: from === to ? 'hour' : 'day', series: series(w, rows, from, to).filter(p => Date.parse(p.at) <= w.now()).map(({ first_token_ms: _, ...p }) => p),
    rows: split(rows, group).map(({ id, own, sums }) => ({ id: id || null, name: id ? nameOf(w, group, id) : null, ...sums, parts: split(own, inner).slice(0, 50).map(({ id: part, sums }) => ({ id: part, name: nameOf(w, inner, part), ...sums })) })),
  }
}
const partOf = (r: Live, by: string | null) => ({ session: r.session, key: r.key?.id, project: r.project?.id, person: r.owner?.kind === 'person' ? r.owner.id : null, model: r.model && `${r.provider}/${r.model}`, provider: r.provider, client: r.client, result: r.reason ?? r.status }[by ?? 'session'] ?? null)
function asked(c: Call) {
  const { world: w, query: q } = c
  return seen(c).filter(r => {
    const on = dayOf(Date.parse(r.started_at), w.zone)
    return (!q.get('status') || r.status === q.get('status') || q.get('status') === 'failed' && r.status === 'interrupted') && (!q.get('key') || r.key?.id === q.get('key')) && (!q.get('person') || r.owner?.id === q.get('person')) && (!q.get('project') || r.project?.id === q.get('project')) &&
      (!q.get('provider') || r.provider === q.get('provider')) && (!q.get('model') || `${r.provider}/${r.model}` === q.get('model')) && (!q.get('from') || on >= q.get('from')!) && (!q.get('to') || on <= q.get('to')!) && (!q.get('of') || (partOf(r, q.get('group')) ?? '-') === q.get('of'))
  })
}
function requests(c: Call): Page<RequestRow> {
  const { query: q } = c, n = Number(q.get('limit') ?? 50), after = q.get('cursor') && atob(q.get('cursor')!), sort = q.get('sort') ?? '-started', back = sort.startsWith('-') ? -1 : 1
  const worth = (r: Live) => sort.endsWith('cost') ? r.cost_nusd : sort.endsWith('duration') ? r.duration_ms : Date.parse(r.started_at)
  const found = asked(c).toSorted((a, b) => Number(worth(a) === null) - Number(worth(b) === null) || back * (worth(a)! - worth(b)!) || b.started_at.localeCompare(a.started_at) || b.id.localeCompare(a.id))
  const first = after ? found.findIndex(r => r.id === after) + 1 : 0, items = found.slice(first, first + n)
  return { items: items.map(row), next: found.length > first + n ? btoa(items.at(-1)!.id) : null }
}
function requestGroups(c: Call): RequestGroups {
  const { world: w, query: q } = c, by = q.get('group') ?? invalid('group is not known.'), sort = q.get('sort') ?? '-last', back = sort.startsWith('-') ? -1 : 1
  const sums = (list: Live[]) => ({ requests: list.reduce((n, r) => n + 1 + r.more, 0), failed: list.reduce((n, r) => n + (r.status === 'failed' ? 1 + r.more : 0), 0), cost_nusd: list.reduce((n, r) => n + (r.cost_nusd ?? 0), 0), unpriced: list.filter(r => r.status !== 'running' && r.cost_nusd === null).length })
  const all = asked(c).toSorted((a, b) => a.started_at.localeCompare(b.started_at))
  const items = [...Map.groupBy(all, r => partOf(r, by))].map(([id, own]): RequestGroup => ({
    id, name: id && ['key', 'project', 'person', 'provider'].includes(by) ? nameOf(w, by as Group, id) : null, ...sums(own), first_at: own[0].started_at, last_at: own.at(-1)!.started_at,
    key: by === 'session' && id && own[0].key ? own[0].key : null, client: by === 'session' && id ? own[0].client : null,
  }))
  const worth = (g: RequestGroup) => sort.endsWith('requests') ? g.requests : sort.endsWith('failed') ? g.failed : sort.endsWith('cost') ? g.cost_nusd : Date.parse(g.last_at)
  items.sort((a, b) => Number(a.id === null) - Number(b.id === null) || back * (worth(a) - worth(b)) || b.last_at.localeCompare(a.last_at))
  return { items: items.slice(0, Number(q.get('limit') ?? 50)), total: { groups: items.length, ...sums(all) } }
}
function request(c: Call, id = c.id) { return seen(c).find(r => r.id === id || r.provider_request_id === id) ?? fail(404, 'not_found', 'There is no such request.') }
const outside = /^(env|file):/
const ownersOnly = (c: Call, secret?: string) => { if (secret && outside.test(secret) && !c.may('manage_settings')) fail(403, 'not_allowed', 'Only an owner can name a variable or a file of the server. Enter the secret itself.') }
function keyed(c: Call, a: World['providers'][number]['accounts'][number], secret: string) {
  ownersOnly(c, secret)
  Object.assign(a, { secret, tail: secret && !outside.test(secret) ? endOf(secret) : null, source: outside.test(secret) ? secret : null, state: 'ok', until: null })
}
async function tested(c: Call): Promise<Test> {
  const { world: w, body } = c
  ownersOnly(c, body.account?.secret)
  await Bun.sleep(700)
  const saved = body.id && w.provider(body.id), secret: string = body.account?.secret ?? (saved ? saved.accounts.find((a: { id: string }) => !body.account || a.id === body.account)?.secret : undefined) ?? ''
  const preset = presets.find(p => p.id === (saved ? saved.id : body.preset))
  const no = (message: string): Test => ({ ok: false, message, models: 0, priced: 0, formats: [], paths: {}, model: null, ms: 240 })
  if (/^env:/.test(secret) && /MISSING/.test(secret)) return no(`The gateway has no variable ${secret.slice(4)}.`)
  if (/bad|wrong/.test(secret)) return no(`${saved ? saved.name : body.name} did not accept this key.`)
  if (/nowhere/.test(body.address ?? '')) return no(`Nothing answers at ${body.address}.`)
  // Somebody has switched it on meanwhile.
  if (saved?.untested) { Object.assign(saved, { untested: false, news: 'Now it also speaks Messages, but not Embeddings.', formats: ['messages', 'chat'], models_at: iso(w.now()) }); w.addModels(saved) }
  const only = body.account?.models as string[] | null | undefined, models = saved ? [...w.models.values()].filter(m => m.provider === saved.id && (!only || matcher(only)(m.name, m.name))).length : 42
  if (!models && only) return no(`${saved.name} has no model that this account may use.`)
  const free = (body.billing ?? preset?.billing) === 'free'
  return { ok: true, message: null, models, priced: free ? 0 : models, formats: saved ? saved.formats : preset?.formats ?? ['messages', 'chat'], paths: (saved ?? preset)?.paths ?? { messages: '/anthropic/v1/messages' }, model: !body.answer ? null : { anthropic: 'claude-haiku-5-5', openai: 'gpt-6-luna', gemini: 'gemini-4-hydrogen' }[(saved ? saved.id : body.preset) as string] ?? 'the smallest model', ms: 812 }
}
const named = ({ id, name }: Named): Named => ({ id, name })
// The address of a proxy as it is shown again: without its password.
function unnamed(proxy?: string | null) {
  if (!proxy || proxy === 'none' || /^(env:|file:\/)/.test(proxy)) return proxy || null
  if (!/^(http|socks5h?):\/\/\S+$/.test(proxy)) invalid('A proxy is written like http://proxy.example.com:3128 or socks5://proxy.example.com:1080.')
  return proxy.replace(/^(\w+:\/\/[^:@/]*):[^@]*@/, '$1@')
}
function invited(w: World, code: string) { return w.invites.find(i => i.code === code && Date.parse(i.expires_at) > w.now()) ?? fail(404, 'not_found', 'This invitation was used, withdrawn or has expired.') }
const shownInvite = ({ code: _, ...i }: World['invites'][number]): Invite => i
const strong = (password: unknown) => typeof password === 'string' && password.length >= 12 || invalid('The password needs at least 12 characters.')
const ways = (w: World) => ({ ...w.settings, passwords_left: w.people.filter(p => p.password && p.active).length })

const reasons = [
  { code: 'path_not_found', http: 404, title: 'Nothing is served at this address' },
  { code: 'websocket_not_supported', http: 426, title: 'WebSocket is not supported' },
  { code: 'key_required', http: 401, title: 'The request came without a key' },
  { code: 'ambiguous_key', http: 401, title: 'The request came with two different keys' },
  { code: 'key_not_found', http: 401, title: 'The key does not exist or was disconnected' },
  { code: 'key_inactive', http: 403, title: 'The key is off' },
  { code: 'key_expired', http: 403, title: 'The key has expired' },
  { code: 'owner_suspended', http: 403, title: 'The person this key belongs to is suspended' },
  { code: 'owner_blocked', http: 403, title: 'The owner of this key is blocked' },
  { code: 'project_expired', http: 403, title: 'The project has ended' },
  { code: 'project_not_found', http: 403, title: 'The project does not exist or is closed' },
  { code: 'provider_blocked', http: 403, title: 'This key may not use the provider' },
  { code: 'body_too_large', http: 413, title: 'The request is too large' },
  { code: 'background_unsupported', http: 400, title: 'The request asks for work in the background' },
  { code: 'model_unreadable', http: 400, title: 'The request does not say which model it is for' },
  { code: 'model_not_found', http: 404, title: 'Nobody serves this model' },
  { code: 'model_blocked', http: 403, title: 'This key may not use the model' },
  { code: 'model_unpriced', http: 403, title: 'The model has no price yet' },
  { code: 'budget_exceeded', http: 402, title: 'The spending limit was reached' },
  { code: 'token_limited', http: 402, title: 'The token limit was reached' },
  { code: 'rate_limited', http: 429, title: 'The limit for a minute was reached' },
  { code: 'busy', http: 503, title: 'The gateway is busy' },
  { code: 'provider_not_configured', http: 503, title: 'The provider has no key' },
  { code: 'provider_busy', http: 429, title: 'The provider has no free place' },
  { code: 'format_unsupported', http: 400, title: 'The provider has nothing like it' },
  { code: 'provider_unreachable', http: 502, title: 'The provider did not answer' },
  { code: 'provider_timeout', http: 504, title: 'The provider did not answer in time' },
]
const open: Record<string, (w: World, body: Body, me?: StoredPerson) => unknown> = {
  'GET session': (w, _, me) => session(w, me),
  'POST session': (w, body) => {
    const p = body.code ? w.people.find(p => p.role === 'owner' && body.code === 'LOGIN2M9XWPD4HTR') : w.settings.passwords ? w.people.find(p => p.email === String(body.email).trim().toLowerCase() && p.password === body.password) : undefined
    if (!p) fail(401, 'unauthorized', body.code ? 'This link was used or has expired.' : 'Wrong email or password.')
    if (!p.active) fail(403, 'not_allowed', 'This account is suspended.')
    return enter(w, p)
  },
  'POST setup': (w, body) => {
    if (!w.setupCode || body.code !== w.setupCode) fail(404, 'not_found', 'This setup link is not valid any more. Run “ix setup” for a new one.')
    strong(body.password)
    w.setupCode = null
    Object.assign(w.settings, { time_zone: body.time_zone ?? 'UTC', public_url: body.public_url ?? w.address })
    w.people.push({ id: w.mint('per', 6), name: body.name, email: body.email, role: 'owner', active: true, blocked: false, origin: null, groups: [], role_from: null, last_seen_at: iso(w.now()), limits: [], access: null, password: body.password, connected: [] })
    return enter(w, w.people[0], 201)
  },
  'POST invites/open': (w, body) => shownInvite(invited(w, body.code)),
  'POST invites/accept': (w, body) => {
    const i = invited(w, body.code)
    strong(body.password)
    w.invites = w.invites.filter(x => x !== i)
    w.people.push({ id: w.mint('per', 6), name: body.name, email: i.email, role: i.role, active: true, blocked: false, origin: null, groups: [], role_from: null, last_seen_at: iso(w.now()), limits: [], access: null, password: body.password, connected: [] })
    return enter(w, w.people.at(-1)!, 201)
  },
  'GET reasons': () => reasons,
  'GET version': () => ({ version: '0.1.0', newer: null }),
}
const proven = (me: StoredPerson, body: Body) => { if (me.password && body.old_password !== me.password) fail(403, 'not_allowed', 'The current password is wrong.') }
const alone = (w: World, p: StoredPerson, token = '') => { w.sessions = w.sessions.filter(s => s.person !== p.id || s.token === token) }
function disconnect(p: StoredPerson, way: string) {
  if (!p.connected.includes(way)) fail(404, 'not_found', 'This way to sign in is not connected.')
  if (!p.password && p.connected.length === 1) fail(409, 'in_use', `It is the only way for ${p.name} to sign in.`)
  p.connected = p.connected.filter(id => id !== way)
}
// Takes a part of a choice. What is not in it stays as it was.
function choose(w: World, k: StoredKey, setup: Setup, part?: { name?: string; programs?: Partial<Record<Program, Partial<Choice>>> }) {
  if (part?.name !== undefined) {
    if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(part.name)) invalid('name takes lower case letters, digits and dashes.')
    setup.name = part.name
  }
  const fits = w.fitsOf(k), open = w.openTo(k)
  for (const [p, next] of Object.entries(part?.programs ?? {}) as [Program, Choice][]) {
    for (const f of ['model', 'fast', 'opus', 'sonnet', 'haiku'] as const) if (next[f] && !open.some(m => m.base === next[f])) invalid(`programs.${p}.${f}: this key has no model ${next[f]}.`)
    const now = { ...setup.programs[p], ...next }
    if (now.on && fits[p].state !== 'ready' && !now.model) invalid(fits[p].why!)
    setup.programs[p] = now
  }
}
const routes: Record<string, Route> = {
  'DELETE people/:id/sign-in/:sub': c => { c.need('manage_settings'); const p = c.world.person(c.id); disconnect(p, c.rest); alone(c.world, p); c.world.deed(actor(c.me), 'change', { kind: 'person', id: p.id, name: p.name }, { connected: [[c.rest], []] }) },
  'DELETE session': ({ world: w, token }) => { w.sessions = w.sessions.filter(s => s.token !== token) },
  'GET sessions': ({ world: w, me, token }) => w.sessions.filter(s => s.person === me.id).map(s => ({ id: s.id, browser: s.browser, system: s.system, address: '10.0.4.7', created_at: iso(s.created), last_seen_at: iso(s.seen), current: s.token === token })),
  'DELETE sessions': ({ world: w, me }) => { w.sessions = w.sessions.filter(s => s.person !== me.id) },
  'DELETE sessions/:id': ({ world: w, me, id }) => { w.sessions = w.sessions.filter(s => s.person !== me.id || s.id !== id) },
  'PATCH me': ({ world: w, me, body, token }) => {
    if (body.password) { if (me.password && body.old_password !== me.password) invalid('The current password is wrong.'); strong(body.password); me.password = body.password; w.sessions = w.sessions.filter(s => s.person !== me.id || s.token === token) }
    if (body.password === null) { proven(me, body); if (!me.connected.length) fail(409, 'in_use', 'Connect another way to sign in first.'); me.password = null; alone(w, me, token) }
    if (body.name) me.name = body.name
    return session(w, me)
  },
  'GET state': (c): State => {
    const { world: w, me, may } = c, all = may('see_all')
    return {
      version: '0.1.0', public_url: w.settings.public_url, name: w.settings.name, me: meOf(w, me), ask: w.people.filter(p => p.active && (p.role === 'owner' || p.role === 'admin')).slice(0, 3).map(p => p.name), time_zone: w.zone, retention_days: w.settings.request_days, text_retention_days: w.settings.text_days,
      counts: { keys: w.keys.filter(k => !k.gone && (all || k.owner.id === me.id)).length, projects: w.projects.filter(p => !p.gone && (all || !p.members || p.members.includes(me.id))).length, people: all ? w.people.length : 1, providers: w.providers.length, attention: halves(c).attention.length },
    }
  },
  'POST overview/hide': c => {
    const asked = (c.body.attention as Attention[]).map(markOf), now = attention(c).filter(a => asked.includes(markOf(a)) && !a.kind.startsWith('no_'))
    const ends = now.map(a => ({ who: c.me.id, what: markOf(a), until: c.world.now() + (['provider_in_trouble', 'backup_late', 'disk_low', 'journal_behind'].includes(a.kind) ? 1 : 30) * day }))
    c.world.hidden = [...c.world.hidden.filter(h => h.who !== c.me.id || !asked.includes(h.what)), ...ends]
    return { until: ends.length ? iso(Math.min(...ends.map(h => h.until))) : null }
  },
  'POST overview/show': c => { const asked = (c.body.attention as Attention[]).map(markOf); c.world.hidden = c.world.hidden.filter(h => h.who !== c.me.id || !asked.includes(h.what)) },
  'GET keys': c => {
    const { world: w, query: q, me, may } = c
    const found = byName(w.keys.filter(k => !k.gone && (may('see_all') || k.owner.id === me.id) && (!q.get('person') || k.owner.kind === 'person' && k.owner.id === q.get('person')) && (!q.get('project') || k.owner.kind === 'project' && k.owner.id === q.get('project')) && search(q, k.name, w.owner(k.owner).name, ...k.devices.flatMap(d => [d.name, d.tail]))))
    const headOf = (s: Key['state']) => s === 'project_expired' ? 'expired' : s === 'owner_suspended' ? 'owner_blocked' : s, heads = ['ok', 'limited', 'expired', 'off', 'owner_blocked']
    const state = q.get('state'), limit = q.get('has_limit'), days = Number(q.get('unused_days') ?? 0), provider = q.get('provider')
    const shown = found.map(k => w.shownKey(k)).filter(k => (!state || k.state === state || headOf(k.state) === state) && (!limit || limit === String(!!k.nearest)) && (!days || !k.last_used_at || Date.parse(k.last_used_at) <= w.now() - days * day)
      && (!provider || [k, k.owner_access].every(r => !r || (!r.providers || r.providers.some(p => p.id === provider)) && (!r.models || r.models.some(m => !m.includes('/') || m.split('/')[0] === provider)))))
    const { rows, sections } = arranged(shown, q, { owner: k => k.owner.name, spent: k => k.month.cost_nusd, used: k => k.last_used_at ? Date.parse(k.last_used_at) : 0, limit: k => shareOf(k.nearest ? [k.nearest.limit] : []) },
      (k, group) => group === 'owner' ? { ...k.owner, rank: Number(k.owner.kind === 'person') } : { kind: 'state', id: headOf(k.state), name: headOf(k.state), rank: heads.indexOf(headOf(k.state)) })
    return { ...paged(rows, q), sections }
  },
  'GET keys/:id': c => c.world.shownKey(keyFor(c)),
  'POST keys': c => {
    const { world: w, body, me, may } = c, owner = body.owner ?? { kind: 'person', id: me.id }
    if (!may('manage_all')) { if (owner.id !== me.id) c.need('manage_all'); c.need('manage_own') }
    if (!String(body.name ?? '').trim()) invalid('The key needs a name.')
    if (w.keys.some(k => !k.gone && k.name.toLowerCase() === body.name.toLowerCase())) fail(409, 'name_taken', `There is already a key named ${body.name}.`)
    lists(w, body, null)
    const k = w.addKey(body.name, owner.new ? { kind: 'project', id: w.addProject(owner.new).id } : { kind: owner.kind, id: owner.id }, { limits: body.limits ?? [], providers: body.providers ?? null, models: body.models ?? null, expires_at: body.expires_at ?? null })
    w.deed(actor(me), 'create', { kind: 'key', id: k.id, name: k.name })
    return made(w.shownKey(k))
  },
  'PATCH keys/:id': c => {
    const { world: w, body, me } = c, k = changing(c)
    if ('recording_until' in body) c.need('read_text')
    if (body.name && w.keys.some(x => x !== k && !x.gone && x.name.toLowerCase() === body.name.toLowerCase())) fail(409, 'name_taken', `There is already a key named ${body.name}.`)
    lists(w, body, k)
    w.deed(actor(me), 'change', { kind: 'key', id: k.id, name: k.name }, change(k, only(body, 'name', 'enabled', 'limits', 'providers', 'models', 'expires_at', 'recording_until')))
    if (body.enabled === false) w.cut(r => r.key?.id === k.id, named(me))
    return w.shownKey(k)
  },
  'DELETE keys/:id': c => { const k = changing(c); k.gone = true; c.world.cut(r => r.key?.id === k.id, named(c.me)); c.world.deed(actor(c.me), 'delete', { kind: 'key', id: k.id, name: k.name }) },
  'POST keys/:id/connect': c => {
    const { world: w } = c, k = changing(c)
    w.connects = w.connects.filter(x => x.key !== k.id || x.used)
    const old = c.body.device && k.devices.find(d => d.id === c.body.device), fits = w.fitsOf(k), setup = structuredClone(old?.setup ?? w.setupFor(old ? old.tools as Program[] : undefined))
    for (const p of programs) if (fits[p].state !== 'ready' && !setup.programs[p].model) setup.programs[p].on = false
    choose(w, k, setup, c.body.setup)
    const address = `${w.settings.public_url}/connect/${w.pick('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 16)}`
    const line: Connect = { id: w.mint('con', 6), setup, fits, command: `curl -fsS ${address} | sh`, windows: `powershell -c "irm ${address}.ps1 | iex"`, expires_at: iso(w.now() + 10 * minute) }
    line.fits = w.fitsOf(k, setup)
    w.connects.push({ ...line, key: k.id, used: false })
    return made(line)
  },
  'GET keys/:id/connect/:sub': c => {
    const { world: w } = c, k = changing(c), line = w.connects.find(x => x.id === c.rest && x.key === k.id)
    if (!line || line.used || Date.parse(line.expires_at) <= w.now()) fail(410, 'gone', 'This line was used or has expired. Make a new one.')
    return w.access(k, line.setup)
  },
  'PUT keys/:id/connect/:sub': c => {
    const { world: w } = c, k = changing(c), line = w.connects.find(x => x.id === c.rest && x.key === k.id)
    if (!line || line.used || Date.parse(line.expires_at) <= w.now()) fail(410, 'gone', 'This line was used or has expired. Make a new one.')
    choose(w, k, line.setup, c.body.setup)
    line.fits = w.fitsOf(k, line.setup)
    const { key: _, used: __, ...shown } = line
    return shown
  },
  'POST keys/:id/devices': c => {
    const { world: w } = c, k = changing(c), secret = `sk-ix-${w.letters(43)}`
    const device: Device = { id: w.mint('dev', 6), kind: 'server', name: c.body.name, tail: secret.slice(-4), tools: [], connect_id: null, setup: null, created_at: iso(w.now()), last_used_at: null, kept: true }
    k.devices.push(device)
    return made({ device, secret })
  },
  'POST keys/:id/devices/:sub/secret': c => {
    const k = changing(c), d = k.devices.find(d => d.id === c.rest)
    if (!d?.kept) fail(404, 'not_found', 'This secret is not kept. Make another one under Connect.')
    c.world.deed(actor(c.me), 'copy', { kind: 'device', id: d.id, name: `${d.name} of ${k.name}` })
    return { secret: `sk-ix-${'x'.repeat(39)}${d.tail}` }
  },
  'DELETE keys/:id/devices/:sub': c => { const k = changing(c); k.devices = k.devices.filter(d => d.id !== c.rest) },
  'GET projects': ({ world: w, query: q, me, may }) => {
    const all = may('see_all'), states = ['ok', 'limited', 'ended', 'blocked'], state = q.get('state'), limit = q.get('has_limit'), person = q.get('person')
    const stateOf = (p: Project) => p.blocked ? 'blocked' : p.expires_at && Date.parse(p.expires_at) <= w.now() ? 'ended' : p.limits.length && shareOf(p.limits) >= 1 ? 'limited' : 'ok'
    const shown = w.projects.filter(p => !p.gone && (all || !p.members || p.members.includes(me.id)) && (!person || !p.members || p.members.includes(person)) && search(q, p.name, p.id)).map(p => w.shownProject(p, all ? undefined : me.id))
      .filter(p => (!state || stateOf(p) === state) && (!limit || limit === String(!!p.limits.length)))
    const { rows, sections } = arranged(shown, q, { spent: p => p.month.cost_nusd, keys: p => p.keys, limit: p => shareOf(p.limits) }, (p, group) => {
      const id = group === 'state' ? stateOf(p) : p.members ? 'chosen' : 'everybody'
      return { kind: group as 'state', id, name: id, rank: group === 'state' ? states.indexOf(id) : Number(id === 'chosen') }
    })
    return { ...paged(rows, q), sections }
  },
  'GET projects/:id': ({ world: w, id, me, may }) => { const p = w.project(id); if (!may('see_all') && p.members && !p.members.includes(me.id)) fail(404, 'not_found', 'There is no such project.'); return w.shownProject(p, may('see_all') ? undefined : me.id) },
  'POST projects': c => { c.need('manage_all'); const p = c.world.addProject(c.body.name, c.body.id); p.limits = c.body.limits ?? []; p.members = c.body.members ?? null; c.world.deed(actor(c.me), 'create', { kind: 'project', id: p.id, name: p.name }); return made(c.world.shownProject(p)) },
  'PATCH projects/:id': c => {
    c.need('manage_all')
    const { world: w, id, body, me } = c, p = w.project(id)
    if (body.name && w.projects.some(x => x !== p && !x.gone && x.name.toLowerCase() === body.name.toLowerCase())) fail(409, 'name_taken', `There is already a project named ${body.name}.`)
    if ((body.pays_alone ?? p.pays_alone) && !((body.limits ?? p.limits) as LimitInput[]).some(l => l.unit === 'nusd')) fail(400, 'invalid', p.pays_alone ? `${p.name} pays alone, so it cannot be without a money limit. Let its people pay too first.` : `Give ${p.name} a money limit first. When it pays alone, no other limit holds.`)
    ruleIn(w, body, 'access', p.access)
    w.deed(actor(me), 'change', { kind: 'project', id, name: p.name }, change(p, only(body, 'name', 'blocked', 'members', 'limits', 'access', 'repositories', 'expires_at', 'pays_alone')))
    if (body.blocked) w.cut(r => r.project?.id === id, named(me))
    return w.shownProject(p)
  },
  'DELETE projects/:id': c => { c.need('manage_all'); const p = c.world.project(c.id), keys = c.world.keys.filter(k => !k.gone && k.owner.id === p.id); if (keys.length !== Number(c.query.get('keys') ?? 0)) fail(409, 'in_use', c.query.get('keys') ? `${p.name} has ${keys.length} keys now, not ${c.query.get('keys')}. Look at them again.` : `${p.name} still has keys.`); for (const k of keys) { k.gone = true; c.world.cut(r => r.key?.id === k.id, named(c.me)); c.world.deed(actor(c.me), 'delete', { kind: 'key', id: k.id, name: k.name }) } p.gone = true; c.world.deed(actor(c.me), 'delete', { kind: 'project', id: p.id, name: p.name }) },
  'GET people': c => {
    c.need('see_all')
    const { world: w, query: q } = c, role = q.get('role'), limit = q.get('has_limit'), days = Number(q.get('unseen_days') ?? 0)
    const shown = w.people.filter(p => (!q.get('active') || p.active === (q.get('active') === 'true')) && (!role || p.role === role) && search(q, p.name, p.email, ...p.groups)).map(p => w.shownPerson(p))
      .filter(p => (!limit || limit === String(!!p.limits.length)) && (!days || !p.last_seen_at || Date.parse(p.last_seen_at) <= w.now() - days * day))
    const { rows, sections } = arranged(shown, q, { role: p => roles.indexOf(p.role), spent: p => p.month.cost_nusd, limit: p => shareOf(p.limits), seen: p => p.last_seen_at ? Date.parse(p.last_seen_at) : 0 }, p => ({ kind: 'role', id: p.role, name: p.role, rank: roles.indexOf(p.role) }))
    return { ...paged(rows, q), sections }
  },
  'GET people/:id': c => { if (c.id !== c.me.id) c.need('see_all'); return c.world.shownPerson(c.world.person(c.id)) },
  'PATCH people/:id': c => {
    c.need('manage_people')
    const { world: w, id, body, me } = c, p = w.person(id)
    if ((p.role === 'owner' || body.role === 'owner') && !c.may('manage_settings')) fail(403, 'not_allowed', 'Only owners can change owners.')
    if (body.role && p.role_from) fail(409, 'in_use', `The role comes from the group ${p.role_from.group}.`)
    if (p.role === 'owner' && (body.role && body.role !== 'owner' || body.active === false) && w.people.filter(x => x.role === 'owner' && x.active).length < 2) fail(409, 'in_use', `${p.name} is the only owner.`)
    ruleIn(w, body, 'access', w.accessOf({ kind: 'person', id }))
    w.deed(actor(me), 'change', { kind: 'person', id, name: p.name }, change(p, only(body, 'role', 'active', 'blocked', 'limits', 'access')))
    if (body.active === false || body.blocked) w.cut(r => r.owner?.id === id, named(me))
    if (body.active === false) w.sessions = w.sessions.filter(s => s.person !== id)
    return w.shownPerson(p)
  },
  'GET invites': c => { c.need('manage_people'); return c.world.invites.map(shownInvite) },
  'POST invites': c => {
    c.need('manage_people')
    const { world: w, body, me } = c
    if (!/^\S+@\S+\.\S+$/.test(body.email ?? '')) invalid('This is not an email address.')
    if (w.people.some(p => p.email === body.email)) fail(409, 'name_taken', `${body.email} is here already.`)
    const invite = { id: w.mint('inv', 6), email: body.email, role: body.role as Role, created_by: me.name, expires_at: iso(w.now() + 7 * day), code: w.pick('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 16) }
    w.invites.push(invite)
    w.deed(actor(me), 'invite', { kind: 'invite', id: invite.id, name: invite.email }, { role: [null, invite.role] })
    return made({ invite: shownInvite(invite), url: `${w.settings.public_url}/#join/${invite.code}` })
  },
  'DELETE invites/:id': c => { c.need('manage_people'); c.world.invites = c.world.invites.filter(i => i.id !== c.id) },
  'GET overview': overview, 'GET usage': usage, 'GET requests': requests, 'GET requests/groups': requestGroups,
  'GET requests/:id': (c): RequestDetail => { const r = request(c), { ends: _, outcome: __, said: ___, ...shown } = r; return { ...shown, error: shown.error && { ...shown.error, now: c.world.stillShut(r) } } },
  'POST requests/:id/stop': c => { const r = request(c); if (r.owner?.id !== c.me.id) c.need('manage_all'); c.world.cut(x => x === r, named(c.me)) },
  'GET requests/:id/text/:sub': c => {
    c.need('read_text')
    const r = request(c)
    if (r.text.state !== 'recorded') fail(404, 'not_found', 'There is no text of this request.')
    c.world.deed(actor(c.me), 'read', { kind: 'request', id: r.id, name: r.id })
    return new Response(JSON.stringify(c.rest === 'request' ? { model: r.model, max_tokens: 4096, stream: false, messages: [{ role: 'user', content: 'Is the subscription of store 4417 still active?' }] } : { id: 'msg_01', model: r.model, role: 'assistant', content: [{ type: 'text', text: r.said }], stop_reason: 'end_turn' }), { headers: { 'content-type': 'text/plain; charset=utf-8', 'x-ix-recorded-type': 'application/json' } })
  },
  'GET prices': (c): Prices => { c.need('see_all'); if (c.world.scene !== 'customers') return { at: iso(c.world.now()).slice(0, 10), old: false, asked_at: iso(c.world.now() - 3 * hour), error: null, held: [] }; return { at: '2026-11-20', old: true, asked_at: iso(c.world.now() - 3 * hour), error: 'There is no price list at https://prices.example.com/list.json (404).', held: ['openai/gpt-6.3-astra: input from $3 to $0.10 for a million tokens', 'gemini/gemini-4-carbon: output from $12 to $0 for a million tokens'] } },
  'GET presets': (): Preset[] => presets,
  'GET providers': c => { c.need('see_all'); return c.world.providers.map((p, i) => c.world.shownProvider(p, i)) },
  'POST providers': c => {
    c.need('manage_providers')
    const { world: w, body, me } = c, p = presets.find(p => p.id === body.preset) ?? { ...presets.at(-1)!, paths: {}, id: slug(body.name), kind: 'compatible', prices: body.prices ?? null, billing: body.billing ?? 'billed' }
    const unseen = !body.preset && !body.formats && { formats: ['chat', 'embeddings'] as Format[], untested: true, models_at: null }
    const saved = w.addProvider(p, body.name, { ...only(body, 'address', 'formats', 'paths', 'billing', 'prices', 'zone', 'headers', 'most_at_once'), proxy: unnamed(body.proxy), ...unseen }, body.account)
    w.deed(actor(me), 'create', { kind: 'provider', id: saved.id, name: saved.name })
    return made(w.shownProvider(saved, w.providers.length - 1))
  },
  'PATCH providers/:id': c => {
    c.need('manage_providers')
    const { world: w, id, body, me } = c, p = w.provider(id)
    if (body.address && new URL(body.address).origin !== new URL(p.address).origin) {
      Object.assign(p, { models: 0, models_at: null, untested: true })
      for (const a of p.accounts) if (a.secret) Object.assign(a, { secret: '', tail: null, source: null, until: null, resting: [], state: 'needs_key' })
    }
    const way = unnamed(body.proxy)
    if ('proxy' in body && way !== p.proxy && way && way !== 'none' && /^http:/.test(p.address)) for (const a of p.accounts) if (a.secret) Object.assign(a, { secret: '', tail: null, source: null, until: null, resting: [], state: 'needs_key' })
    if ('proxy' in body) body.proxy = way
    for (const { id, secret } of (body.accounts ?? []) as { id: string; secret: string }[]) keyed(c, w.find(p.accounts, id, 'account'), secret)
    if (body.formats && String(body.formats) !== String(p.formats)) Object.assign(p, { untested: false, news: null })
    w.deed(actor(me), 'change', { kind: 'provider', id, name: p.name }, change(p, only(body, 'name', 'address', 'formats', 'paths', 'billing', 'prices', 'zone', 'enabled', 'native', 'headers', 'most_at_once', 'proxy')))
    if (body.native) w.applyNative(p)
    if (body.position) { w.providers = w.providers.filter(x => x !== p); w.providers.splice(body.position - 1, 0, p) }
    if (body.enabled === false) w.cut(r => r.provider === id, named(me))
    return w.shownProvider(p, w.providers.indexOf(p))
  },
  'DELETE providers/:id': c => { c.need('manage_providers'); const p = c.world.provider(c.id); const used = c.world.aliases.filter(a => a.targets.some(t => t.provider === p.id)).map(a => a.name); if (used.length) fail(409, 'in_use', `The alias ${used[0]} leads to ${p.name}.`); c.world.cut(r => r.provider === p.id, named(c.me)); c.world.providers = c.world.providers.filter(x => x !== p); for (const m of c.world.models.values()) if (m.provider === p.id) c.world.models.delete(m.id); c.world.deed(actor(c.me), 'delete', { kind: 'provider', id: p.id, name: p.name }) },
  'POST providers/test': async c => {
    c.need('manage_providers')
    const result = await tested(c), { origin } = new URL(c.body.address ?? 'none:')
    if (!c.body.id) c.world.deed(actor(c.me), 'try', { kind: 'address', id: origin, name: origin }, { result: [null, result.ok ? 'worked' : 'failed'] })
    return result
  },
  'POST providers/:id/accounts': c => { c.need('manage_providers'); ownersOnly(c, c.body.secret); const p = c.world.provider(c.id); c.world.addAccount(p, { weight: 1, ...c.body } as { name: string; secret: string; weight: number }); return made(c.world.shownProvider(p, c.world.providers.indexOf(p))) },
  'PATCH providers/:id/accounts/:sub': c => {
    c.need('manage_providers')
    const p = c.world.provider(c.id), a = c.world.find(p.accounts, c.rest, 'account')
    if (c.body.models && !c.body.models.length) invalid('An account with an empty list can do nothing. Switch it off instead.')
    if (c.body.models?.includes('*')) c.body.models = null
    Object.assign(a, only(c.body, 'name', 'weight', 'enabled', 'models'))
    if (c.body.secret !== undefined) keyed(c, a, c.body.secret)
    return c.world.shownProvider(p, c.world.providers.indexOf(p))
  },
  'DELETE providers/:id/accounts/:sub': c => { c.need('manage_providers'); const p = c.world.provider(c.id); p.accounts = p.accounts.filter(a => a.id !== c.rest); return c.world.shownProvider(p, c.world.providers.indexOf(p)) },
  // Of one provider all of them. Of everybody what one may ask for: who sees only their own things gets what is open to them.
  'GET models': ({ world: w, query, me, may }): Model[] => { const rule = may('see_all') ? null : w.accessOf({ kind: 'person', id: me.id }), open = opener(rule ? [rule] : [], w.aliases, w.providers); return w.providers.flatMap(p => {
    const id = query.get('provider'), lists = p.accounts.filter(a => a.enabled).map(a => a.models)
    const own = [...w.models.values()].filter(m => m.provider === p.id).sort((a, b) => a.id.localeCompare(b.id))
    return id ? id === p.id ? own : [] : p.enabled ? own.filter(m => open(m) && lists.some(l => !l || matcher(l)(m.name, m.name))) : []
  }) },
  'GET aliases': ({ world: w }) => w.aliases,
  'PUT aliases/:id': c => { c.need('manage_providers'); const { world: w, id, body } = c; if (!body.targets?.length) invalid('An alias needs at least one model.'); if (!/^[a-z0-9][a-z0-9._-]*$/.test(id)) invalid('Use small letters, digits, dots and dashes.'); w.aliases = byName([...w.aliases.filter(a => a.name !== id), { name: id, targets: body.targets }]); return w.aliases.find(a => a.name === id) },
  'DELETE aliases/:id': c => { c.need('manage_providers'); c.world.aliases = c.world.aliases.filter(a => a.name !== c.id) },
  'GET settings': c => { c.need('manage_telemetry'); return ways(c.world) },
  'PATCH settings': c => {
    const { world: w, body, me } = c
    c.need(Object.keys(body).every(k => k === 'otlp_url' || k === 'otlp_headers') ? 'manage_telemetry' : 'manage_settings')
    if (body.passwords === false && w.settings.passwords_locked) fail(409, 'in_use', 'An owner has to sign in without a password first.')
    ruleIn(w, body, 'member_access', w.settings.member_access)
    if ('otlp_headers' in body) w.settings.otlp_headers_set = !!body.otlp_headers
    w.deed(actor(me), 'change', { kind: 'settings', id: 'settings', name: 'Settings' }, change(w.settings, only(body, 'name', 'public_url', 'time_zone', 'passwords', 'own_keys', 'member_limit_nusd', 'member_access', 'request_days', 'text_days', 'fresh_prices', 'otlp_url', 'otlp_texts')))
    return ways(w)
  },
  'POST settings/otlp/test': async c => { c.need('manage_telemetry'); await Bun.sleep(500); return /nowhere/.test(c.world.settings.otlp_url) ? { ok: false, message: `Nothing answers at ${c.world.settings.otlp_url}.` } : { ok: true, message: null } },
  'GET sign-in': c => { c.need('manage_settings'); return c.world.signIns },
  'POST sign-in': c => {
    c.need('manage_settings')
    const { world: w, body, me } = c, id = slug(body.name)
    if (w.signIns.some(s => s.id === id)) fail(409, 'name_taken', `There is already a sign-in named ${body.name}.`)
    const saved: SignIn = { id, name: body.name, issuer: body.issuer ?? '', client_id: body.client_id ?? '', secret_set: !!body.client_secret, scopes: body.scopes ?? '', groups_claim: body.groups_claim ?? 'groups', domains: body.domains ?? [], default_role: body.default_role ?? null, enabled: false, trust_email: false, people: 0, last_sign_in_at: null, last_test: null, callback_url: `${w.settings.public_url}/auth/${id}/callback`, rules: body.rules ?? [] }
    w.signIns.push(saved)
    w.deed(actor(me), 'create', { kind: 'sign_in', id, name: saved.name })
    return made(saved)
  },
  'PATCH sign-in/:id': c => {
    c.need('manage_settings')
    const { world: w, id, body, me } = c, s = w.find(w.signIns, id, 'sign-in')
    if (body.enabled && !s.last_test?.ok) fail(409, 'in_use', 'Test this sign-in before switching it on.')
    if (body.client_secret) s.secret_set = true; else if (body.issuer && new URL(body.issuer).origin !== new URL(s.issuer).origin) s.secret_set = false
    w.deed(actor(me), 'change', { kind: 'sign_in', id, name: s.name }, change(s, only(body, 'name', 'issuer', 'client_id', 'scopes', 'groups_claim', 'domains', 'default_role', 'enabled', 'trust_email', 'rules')))
    return s
  },
  'DELETE sign-in/:id': c => { c.need('manage_settings'); c.world.signIns = c.world.signIns.filter(s => s.id !== c.id) },
  'POST sign-in/:id/test': c => { c.need('manage_settings'); return { url: `/auth/${c.world.find(c.world.signIns, c.id, 'sign-in').id}?test=1` } },
  'GET tokens': c => { c.need('manage_settings'); return c.world.tokens },
  'POST tokens': c => { c.need('manage_settings'); const secret = `ixa_${c.world.letters(43)}`, token: Token = { id: c.world.mint('tok', 6), name: c.body.name, tail: secret.slice(-4), role: roles.find(r => r === c.body.role) ?? 'viewer', scim: !!c.body.scim, created_by: c.me.name, created_by_left: false, orphaned: null, expires_at: c.body.expires_at ?? null, last_used_at: null }; c.world.tokens.push(token); c.world.deed(actor(c.me), 'create', { kind: 'token', id: token.id, name: token.name }); return made({ token, secret }) },
  'DELETE tokens/:id': c => { c.need('manage_settings'); c.world.tokens = c.world.tokens.filter(t => t.id !== c.id) },
  'GET channels': c => { c.need('manage_telemetry'); return c.world.channels },
  'POST channels': c => { c.need('manage_telemetry'); ownersOnly(c, c.body.url); const made_ = { id: c.world.mint('chn', 6), name: c.body.name, kind: c.body.kind, events: c.body.events ?? [...events], enabled: true, last_error: null }; c.world.channels.push(made_); return made(made_) },
  'PATCH channels/:id': c => { c.need('manage_telemetry'); ownersOnly(c, c.body.url); return Object.assign(c.world.find(c.world.channels, c.id, 'channel'), only(c.body, 'name', 'events', 'enabled'), c.body.url ? { last_error: null } : {}) },
  'DELETE channels/:id': c => { c.need('manage_telemetry'); c.world.channels = c.world.channels.filter(x => x.id !== c.id) },
  'POST channels/:id/test': async c => { c.need('manage_telemetry'); await Bun.sleep(400); const { last_error } = c.world.find(c.world.channels, c.id, 'channel'); return { ok: !last_error, message: last_error } },
  'GET audit': c => {
    c.need('see_all')
    const { world: w, query: q } = c
    return { ...paged(w.deeds.filter(d => search(q, d.actor.name, d.target.name, d.action) && (!q.get('person') || d.actor.id === q.get('person') || d.target.id === q.get('person')) && (!q.get('from') || dayOf(Date.parse(d.at), w.zone) >= q.get('from')!) && (!q.get('to') || dayOf(Date.parse(d.at), w.zone) <= q.get('to')!)), q), total: undefined }
  },
  'GET backups': c => { c.need('manage_settings'); return c.world.backups },
  'POST backups': async c => { c.need('manage_settings'); await Bun.sleep(600); c.world.backups.unshift({ name: `ix-${iso(c.world.now()).slice(0, 16)}.db`, at: iso(c.world.now()), bytes: 41_300_000, ok: true }); return made(c.world.backups[0]) },
}
function price(c: Call, [provider, ...model]: string[], method: string) {
  c.need('manage_providers')
  const { world: w, body } = c, id = `${provider}/${model.join('/')}`, m = w.models.get(id) ?? fail(404, 'not_found', `Nobody serves ${id}.`)
  if (method === 'DELETE') Object.assign(m, { price: null, price_from: null, same_as: null })
  else if (body.same_as) Object.assign(m, { price: w.models.get(body.same_as)?.price ?? invalid(`${body.same_as} has no price either.`), price_from: 'same_as', same_as: body.same_as })
  else Object.assign(m, { price: { cache_read_nusd: null, cache_write_nusd: null, minute_nusd: null, characters_nusd: null, ...body }, price_from: 'own', same_as: null })
}
function csv(rows: object[]) {
  const flat = (o: object, at = ''): Record<string, unknown> => Object.fromEntries(Object.entries(o).flatMap(([k, v]) => v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(flat(v, `${at}${k}_`)) : Array.isArray(v) ? [] : [[at + k, v]]))
  const list = rows.map(r => flat(r)), names = [...new Set(list.flatMap(Object.keys))]
  const cell = (v: unknown) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s }
  return new Response([names, ...list.map(r => names.map(n => r[n]))].map(r => r.map(cell).join(',')).join('\n') + '\n', { headers: { 'content-type': 'text/csv; charset=utf-8' } })
}
// `null`: not an address of ours.
export async function answer(w: World, request: Request): Promise<Response | null> {
  const url = new URL(request.url), method = request.method
  const token = request.headers.get('cookie')?.match(/ix_session=([^;]+)/)?.[1] ?? ''
  const known = w.sessions.find(s => s.token === token), me = known && w.people.find(p => p.id === known.person && p.active)
  if (known) known.seen = w.now()
  const auth = url.pathname.match(/^\/auth\/([\w-]+)$/)
  if (auth) {
    const s = w.signIns.find(s => s.id === auth[1])
    if (!s) return new Response(null, { status: 302, headers: { location: '/#sign-in?error=failed' } })
    if (url.searchParams.has('test')) {
      const bad = /nowhere/.test(s.issuer), groups = ['engineering', 'gateway-admins'], rule = s.rules.find(r => r.role && groups.includes(r.group)), role = rule?.role ?? s.default_role
      s.last_test = bad ? { at: iso(w.now()), by: me!.name, ok: false, message: `${s.issuer} does not answer.`, came: null, role: null, role_group: null, projects: [] } : { at: iso(w.now()), by: me!.name, ok: true, message: null, came: { name: me!.name, email: me!.email, groups }, role, role_group: rule?.group ?? null, projects: s.rules.flatMap(r => r.project && groups.includes(r.group) ? [r.project] : []) }
      return new Response(null, { status: 302, headers: { location: `/#settings/sign-in/${s.id}` } })
    }
    if (url.searchParams.has('connect') && me) {
      // Ben has another address there.
      const error = me.name.startsWith('Ben') && 'other_account'
      if (!error && !me.connected.includes(s.id)) me.connected.push(s.id)
      return new Response(null, { status: 302, headers: { location: error ? `/#me?error=${error}` : '/#me' } })
    }
    const entered = enter(w, w.people[0])
    return new Response(null, { status: 302, headers: { location: `/${url.searchParams.get('to') ?? ''}`, 'set-cookie': entered.headers.get('set-cookie')! } })
  }
  if (url.pathname === '/connect/self') {
    const secret = request.headers.get('authorization')?.slice('Bearer '.length) ?? '', k = w.keys.find(k => !k.gone && k.devices.some(d => d.tail === secret.slice(-4)))
    return k ? Response.json(w.access(k, w.setupFor())) : new Response(null, { status: 401 })
  }
  if (!url.pathname.startsWith('/api/')) return null
  try {
    const [root, id = '', sub = '', rest = '', ...more] = url.pathname.slice(5).split('/').map(decodeURIComponent)
    const body: Body = method === 'GET' ? {} : await request.json().catch(() => ({}))
    const out = await (async () => {
      const free = open[`${method} ${[root, id].filter(Boolean).join('/')}`]
      if (free) return free(w, body, me)
      if (!me) fail(401, 'unauthorized', 'Sign in first.')
      const may = (p: Permission) => mayOf(w, me).includes(p)
      const c: Call = { world: w, me, may, need: (...p) => { if (!p.every(may)) fail(403, 'not_allowed', 'Your role does not allow this.') }, id, sub, rest, body, query: url.searchParams, token }
      if (method === 'DELETE' && root === 'me' && id === 'sign-in') { proven(me, body); disconnect(me, sub); alone(w, me, token); return session(w, me) }
      if (method === 'POST' && root === 'me' && id === 'sign-in') return { url: `/auth/${w.find(w.signIns, sub, 'sign-in').id}?connect=1` }
      if (root === 'prices' && id) return price(c, [id, sub, rest, ...more].filter(Boolean), method)
      const route = routes[`${method} ${[root, id, sub, rest].filter(Boolean).join('/')}`] ?? routes[`${method} ${[root, id && ':id', sub, rest && ':sub', ...more].filter(Boolean).join('/')}`]
      return (route ?? fail(404, 'not_found', 'There is no such address.'))(c)
    })()
    if (out instanceof Response) return out
    if (out === undefined) return new Response(null, { status: 204 })
    if (request.headers.get('accept')?.includes('text/csv')) { const o = out as { rows?: object[]; items?: object[] }; return csv(o.rows ?? o.items ?? out as object[]) }
    return Response.json(out)
  } catch (e) {
    if (!(e instanceof Refused)) throw e
    return Response.json({ error: { code: e.code, message: e.message } }, { status: e.status })
  }
}
export type { Person }
