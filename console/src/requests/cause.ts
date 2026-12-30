import type { RequestDetail, RequestRow, Whose } from '@/api/types'
import { moment, sentence, until } from '@/lib/time'
import { count, duration, money, quantity } from '@/lib/words'
import type { Tone } from '@/ui'

export type Fix = 'raise' | 'turnOn' | 'extend' | 'extendProject' | 'unblock' | 'restore' | 'allow' | 'price' | 'project' | 'provider' | 'models'
// `same`: nothing came from the provider, so repeats do not differ. `code`: the provider answered with this status.
// What the request itself does not say: who has the money limit, and what its provider is called.
export type Known = { limited?: string; provider?: string }
type Cause = { short: string; same?: true; code?: true; fix?: Fix; say: (r: RequestDetail, zone: string, known?: Known) => string }
const key = (r: RequestRow) => r.key?.name ?? 'The key'
const provider = (r: RequestRow) => r.provider ?? 'The provider'
const model = (r: RequestDetail) => r.error?.value ?? `${r.provider}/${r.model}`
export const closedTo = ({ kind, name }: Whose) => kind === 'person' ? name : kind === 'settings' ? 'every member' : `the ${kind} ${name}`
const closed = (r: RequestDetail, what: string) => r.error?.whose ? `${what} was closed to ${closedTo(r.error.whose)}.` : `${key(r)} could not use ${what}.`
const lasted = (r: RequestRow) => r.duration_ms === null ? '' : ` after ${duration(r.duration_ms)}`
// A model that its provider has, but that the lists of its accounts leave out. Then `value` is `provider/model`.
export const closedAt = ({ reason, error }: RequestDetail) => reason === 'model_not_found' && error?.why && error.value ? error.value.split('/')[0] : undefined
const spent: Cause = { short: 'Limit reached', same: true, fix: 'raise', say({ error }) {
  const limit = error?.limit
  if (!limit) return 'The limit was reached.'
  const [used, of] = [limit.unit === 'nusd' ? money(limit.used, true) : count(limit.used), quantity(limit.unit, limit.amount)]
  const now = Date.parse(limit.resets_at) > Date.now()
  const when = now && limit.period === 'day' ? 'today' : `${now ? 'this' : 'that'} ${limit.period}`
  if (limit.each) return `The part of one person in ${limit.name} was used up: ${used} of ${of} ${when}.`
  return `${limit.name} used ${used} of ${of}${limit.only ? ` on ${limit.only}` : ''} ${when}${limit.scope === 'key' ? '' : ', all keys together'}.`
} }
const failed = (short: string, say: Cause['say'], fix?: Fix): Cause => ({ short, say, fix })
const refused = (short: string, say: Cause['say'], fix?: Fix): Cause => ({ short, say, fix, same: true })
const answered = (short: string, say: Cause['say'], fix?: Fix): Cause => ({ short, say, fix, code: true })
// `short` stands in lists, `say` in the request itself.
const causes: Record<string, Cause> = {
  key_required: refused('No key', () => 'The request came without a key.'), ambiguous_key: refused('Two keys', () => 'The request came with two different keys.'),
  key_not_found: refused('Unknown key', () => 'The key in this request does not exist or was disconnected.'), key_inactive: refused('Key is off', r => `${key(r)} was off.`, 'turnOn'),
  key_expired: refused('Key expired', r => `${key(r)} had expired.`, 'extend'), owner_blocked: refused('Blocked', r => `${r.owner?.name} was blocked.`, 'unblock'), project_expired: refused('Project ended', r => `${r.project?.name ?? r.owner?.name} had ended.`, 'extendProject'), owner_suspended: refused('Suspended', r => `${r.owner?.name} was suspended.`, 'restore'),
  budget_exceeded: spent, token_limited: spent, rate_limited: spent,
  model_blocked: refused('Model not allowed', r => closed(r, model(r)), 'allow'), provider_blocked: refused('Provider not allowed', (r, _, known) => closed(r, known?.provider ?? r.provider ?? r.error?.value ?? 'The provider'), 'allow'),
  model_unpriced: refused('No price', (r, _, known) => `${model(r)} had no price, and ${known?.limited ? `${known.limited} has a money limit` : 'there was a money limit to count against'}.`, 'price'), model_unreadable: refused('Model not named', () => 'The gateway could not tell which model the request was for.'),
  model_not_found: refused('Unknown model', r => closedAt(r) ? `No account of ${closedAt(r)} could use ${r.error!.value!.slice(closedAt(r)!.length + 1)}.` : `Nobody served ${r.error?.value ?? r.asked}.`, 'models'),
  project_not_found: refused('Unknown project', r => r.owner?.kind === 'project' ? `${key(r)} belongs to its project and cannot name another one.` : `The request named the project “${r.error?.value ?? ''}”, which did not exist or was closed to ${r.owner?.name ?? 'its key'}.`, 'project'),
  path_not_found: refused('Unknown address', r => `Nothing is served at ${r.error?.value ?? r.path}.`), websocket_not_supported: refused('WebSocket', () => 'WebSocket is not supported. Codex continues over HTTP by itself.'),
  background_unsupported: refused('Background work', () => 'The request asked the provider to go on after its answer. The result could not be fetched here, and no limit would see its cost.'),
  format_unsupported: refused('Not translated', r => `${provider(r)} speaks another format, which has nothing like ${r.error?.value ?? 'a part of this request'}. Leave it out, or choose another model.`),
  body_too_large: refused('Too large', () => 'The request was larger than the gateway accepts.'), busy: refused('Gateway is busy', r => r.error?.why ? `${sentence(r.error.why)}.` : 'Too many requests were running at once.'),
  provider_not_configured: refused('Provider has no key', r => `${provider(r)} had no key that is on.`, 'provider'), provider_busy: refused('Provider is full', r => `${provider(r)} was answering as many requests as it may at once, and nobody else had the model.`, 'provider'), provider_auth: answered('Provider refused us', r => `${provider(r)} did not accept its key.`, 'provider'),
  provider_limit: answered('Provider limit', (r, zone) => `${provider(r)} takes no more requests${r.error?.retry_at ? ` until ${until(r.error.retry_at, zone)}` : ' for now'}.${r.attempts.length === 1 ? ' With a second key or a reserve model, another one could have answered.' : ''}`, 'provider'),
  provider_rejected: answered('Rejected', r => `${provider(r)} rejected the request.`), provider_failed: answered('Provider error', r => `${provider(r)} failed.`),
  provider_unreachable: refused('No answer', r => `${provider(r)} did not answer.`, 'provider'), provider_timeout: refused('No answer in time', r => `${provider(r)} did not answer in time.`, 'provider'),
  stream_broken: failed('Answer cut off', r => `${provider(r)} closed the connection${lasted(r)}.`), interrupted: failed('Interrupted', () => 'The gateway restarted during this request.'),
  stopped: failed('Stopped', r => `${r.stopped_by?.name ?? 'Somebody'} stopped it${lasted(r)}.`), client_left: failed('Cancelled', r => `The client closed the connection${lasted(r)}.`),
}
// A newer gateway may know a reason this page does not.
export const causeOf = (reason: string): Cause => causes[reason] ?? failed(reason[0].toUpperCase() + reason.slice(1).replaceAll('_', ' '), () => 'The request failed.')
// What stands behind the answer of a provider. Codes first, then words that several of them use. Whatever fits none of these is shown as it came.
const account = (r: RequestDetail) => r.attempts.at(-1)?.account.name
const behind: [is: RegExp, status: number | undefined, cause: Cause][] = [
  [/insufficient_quota|out of credits|spending.limit|credit balance is too low|insufficient (credits|balance|funds)/i, 402, failed('No money left', r => `Top up ${account(r) ? `the account ${account(r)} at ` : ''}${provider(r)}. Until then its requests fail.`, 'provider')],
  [/context_length_exceeded|prompt is too long|maximum context length|input is too long/i, undefined, failed('Too long for the model', () => 'Shorten the conversation, or choose a model that takes more.')],
  [/request_too_large/i, 413, failed('Too large', r => `${provider(r)} does not take so much at once. Send fewer or smaller files.`)],
  [/model_not_found|end of life|no longer available|decommissioned/i, 410, failed('Model is gone', r => `${provider(r)} does not serve ${r.model} to this account. Choose another model.`)],
  [/unsupported_parameter|unknown_parameter|unsupported_value/i, undefined, failed('Wrong parameter', r => `This model does not take ${/['"`]([\w.[\]-]+)['"`]/.exec(r.error?.message ?? '')?.[1] ?? 'something that was sent'}. Change it in the program.`)],
  [/content_filter|content_policy/i, undefined, failed('Content filter', r => `${provider(r)} does not answer this text.`)],
  [/\boverloaded/i, 529, failed('Overloaded', r => `${provider(r)} has too much to do. The request itself is fine: send it again.`)],
]
type Told = Pick<RequestRow, 'reason' | 'http_status'> & { provider_said?: string | null }
export function causeFor(r: Told & Pick<RequestRow, 'status'>): Cause & { found?: true } {
  const said = r.provider_said ?? ''
  if (r.reason === 'provider_rejected' || r.reason === 'provider_failed' || r.reason === 'provider_limit')
    for (const [is, status, cause] of behind) if (is.test(said) || status && status === r.http_status) return { ...cause, found: true }
  return causeOf(r.reason ?? r.status)
}
export const isPage = (said: string) => /^\s*</.test(said)
// The provider's sentence without its code: what a list has room for. Nothing where the cause says it already.
export function wordsOf(r: Told & Pick<RequestRow, 'status'>) {
  if (r.status !== 'failed' || !r.provider_said || isPage(r.provider_said) || causeFor(r).found) return undefined
  const words = r.provider_said.replace(/^[\w:-]+: (?=\S)/, '').replace(/^Provider returned error: (?=\S)/, '')
  return words[0] === '{' ? /"(?:detail|message)"\s*:\s*"([^"]+)/.exec(words)?.[1] ?? words : words
}
export function resultOf(r: Told & Pick<RequestRow, 'status'>): { text: string; tone?: Tone } {
  if (r.status === 'ok') return { text: 'OK' }
  if (r.status === 'running') return { text: 'Running', tone: 'positive' }
  const cause = causeFor(r)
  if (r.status === 'cancelled') return { text: cause.short }
  return { text: cause.code && r.http_status ? `${cause.short} (${r.http_status})` : cause.short, tone: 'danger' }
}
// Programs ask for the list of models when they start. It names no model, costs nothing, and only the request itself has the method.
export const isList = (r: RequestRow | RequestDetail) => !r.model && ('method' in r ? r.method === 'GET' : r.status === 'ok' && r.cost_nusd === 0)
export const listName = 'List of models'
// Clients repeat a refused request at once: Codex six times. One row stands for them and opens the rest.
export type Folded = { row: RequestRow; same: RequestRow[] }
export const timesOf = ({ row, same }: Folded) => [row, ...same].reduce((n, r) => n + 1 + (r.more || 0), 0)
export function fold(rows: RequestRow[]): Folded[] {
  const out: (Folded & { first: number })[] = []
  for (const row of rows) {
    const last = out.at(-1), at = Date.parse(row.started_at)
    if (last && row.status === 'failed' && row.reason && causeOf(row.reason).same && last.row.reason === row.reason && last.row.key?.id === row.key?.id
      && last.row.provider === row.provider && last.row.model === row.model && last.first - at < 60_000) { last.same.push(row); last.first = at } else out.push({ row, same: [], first: at })
  }
  return out
}
export function worksAgain({ error }: RequestDetail, zone: string) {
  const at = error?.limit?.resets_at
  return at && Date.parse(at) > Date.now() ? ` It works again ${moment(at, zone)}.` : ''
}
export function costOf({ cost_nusd, status }: Pick<RequestRow, 'cost_nusd' | 'status'>, exact = false) {
  return cost_nusd !== null ? money(cost_nusd, exact) : status === 'running' ? '' : 'Unknown'
}
