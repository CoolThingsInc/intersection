import type { Told } from '@/keys/pieces'
// What the API of the gateway says. Money is in nanodollars, time in RFC 3339.
export const permissions = ['see_all', 'manage_own', 'manage_all', 'manage_providers', 'manage_people', 'manage_telemetry', 'manage_settings', 'read_text'] as const
export type Permission = typeof permissions[number]
export const roles = ['owner', 'admin', 'member', 'viewer'] as const
export type Role = typeof roles[number]
export type Named = { id: string; name: string }
// `sections`: of a list that was asked for in groups, in the order of its rows. `rows` counts those of all pages.
export type Section = { kind: 'person' | 'project' | 'state' | 'open_to' | 'role'; id: string; name: string; rows: number; cost_nusd: number }
export type Page<T> = { items: T[]; next: string | null; total?: number; sections?: Section[] }

export type Me = Named & { email: string; role: Role; may: Permission[] }
// `connected`: the sign-in services of `ways` that lead to this person.
export type SessionMe = Named & { email: string; role: Role; has_password: boolean; may_set_password: boolean; connected: string[] }
export type Session = { me: SessionMe | null; ways: { password: boolean; sign_in: Named[]; setup: boolean }; name: string }
export type State = {
  version: string; public_url: string; name: string; me: Me; ask: string[]; time_zone: string; retention_days: number; text_retention_days: number
  counts: { keys: number; projects: number; people: number; providers: number; attention: number }
}

export type Unit = 'nusd' | 'tokens' | 'requests'
export type Period = 'minute' | 'hour' | 'day' | 'week' | 'month'
// `from_settings`: nobody set it for this person, the settings give it to each member. Sent back like that it stays so.
export type LimitInput = { unit: Unit; amount: number; period: Period; raised_to: number | null; from_settings?: boolean; only?: string | null; each?: 'amount' | 'equal' | null }
// `only`: a pattern for the models that count. `each`: for each person of a project apart, and `equal` parts of the project's own.
export type Limit = LimitInput & { used: number; resets_at: string; from_settings: boolean }
export type Month = { cost_nusd: number; subscription_nusd: number; requests: number; unpriced: number }
export type Owned = { kind: 'person' | 'project'; id: string }
export type Holder = { kind: 'key' | 'person' | 'project'; id: string }
// Who may use what. No list is everything, also what is added tomorrow. An empty one is nothing.
export type OpenProvider = { id: string; accounts: string[] | null }
// `from_settings`: nobody gave it to this person, it is the one for every member.
export type AccessRule = { providers: OpenProvider[] | null; models: string[] | null; from_settings?: boolean }
export type Device = {
  id: string; kind: 'computer' | 'server'; name: string; tail: string; tools: string[]
  connect_id: string | null; created_at: string; last_used_at: string | null; kept: boolean
  // `null`: set by hand, or before there was a choice.
  setup: Setup | null
}
// The four that the gateway knows, and any other that its script can set up.
export type Program = string
// How one program is set. A model `null` is the program's own, otherwise a name for the shared address.
export type Choice = {
  on: boolean; model: string | null
  // Codex: used by default or only when asked. omp and OpenCode: a provider of their own, or instead of `anthropic` and `openai`.
  how?: string
  fast?: string | null; opus?: string | null; sonnet?: string | null; haiku?: string | null
}
// `name`: what the gateway is called inside the programs.
export type Setup = { name: string; programs: Record<Program, Choice> }
export const modelFields = ['model', 'fast', 'opus', 'sonnet', 'haiku'] as const
export type ModelField = typeof modelFields[number]
// What the key has for a program. `instead`: whose place it can take there. `offer`: the main model for a program without one.
// `uses`: what is written into each field, also where nobody chose. `null` is the program's own.
export type Fit = { state: 'ready' | 'needs_model' | 'no_model'; why: string | null; uses?: Partial<Record<ModelField, string | null>>; instead?: string[] }
// What the script is told about a line, for the pieces that one writes by hand.
export type Access = { name: string; models: Record<string, Format>; programs: Record<Program, Omit<Told, 'name' | 'title'>> }
export type Connect = { id: string; command: string; windows: string; expires_at: string; setup: Setup; fits: Record<Program, Fit> }
export type Key = Named & {
  devices: Device[]; owner: Owned & { name: string }; enabled: boolean
  state: 'ok' | 'off' | 'expired' | 'limited' | 'owner_blocked' | 'owner_suspended' | 'project_expired'
  created_at: string; expires_at: string | null; last_used_at: string | null; running: number
  // Patterns like `openai/*`. No list means every model, even one released today.
  models: string[] | null; providers: OpenProvider[] | null; owner_access: AccessRule | null; recording_until: string | null; limits: Limit[]; month: Month
  // The one that stops this key first: its own, or of whom it belongs to.
  nearest: { owner: Holder & { name: string }; limit: Limit } | null
}
export type Project = Named & { blocked: boolean; expires_at: string | null; pays_alone: boolean; keys: number; running: number; repositories: string[]; members: Named[] | null; limits: Limit[]; access: AccessRule | null; month: Month }
export type Person = Named & {
  email: string; role: Role; active: boolean; blocked: boolean; origin: string | null; groups: string[]; role_from: { sign_in: string; group: string } | null
  keys: number; running: number; last_seen_at: string | null; limits: Limit[]; access: AccessRule | null; month: Month
  // The sign-in services that open this account.
  connected: string[]
}
export type Invite = { id: string; email: string; role: Role; created_by: string; expires_at: string }

export type Spread = { p50: number; p95: number }
export type Sums = Month & {
  failed: number; tokens: { input: number; cache_read: number; cache_write: number; output: number }
  cache_share: number | null; cache_saved_nusd: number; first_token_ms: Spread | null; tokens_per_second: Spread | null
}
export const groups = ['project', 'person', 'key', 'model', 'provider', 'client'] as const
export type Group = typeof groups[number]
export type UsagePart = Sums & Named
export type UsageRow = Sums & { id: string | null; name: string | null; parts: UsagePart[] }
export type Usage = { from: string; to: string; group: Group; total: Sums; step: 'hour' | 'day'; series: { at: string; cost_nusd: number; requests: number; failed: number }[]; rows: UsageRow[] }

export type Billing = 'billed' | 'subscription' | 'free'
export type RequestRow = {
  id: string; started_at: string; status: 'running' | 'ok' | 'failed' | 'cancelled' | 'interrupted'; reason: string | null; http_status: number | null
  provider: string | null; model: string | null; key: Named | null; owner: (Owned & { name: string }) | null; project: Named | null
  cost_nusd: number | null; billing: Billing | null; duration_ms: number | null
  // So many refusals like this one came in the same minute and were only counted.
  more: number
  // How the provider's own explanation begins.
  provider_said: string | null
}
export type Attempt = { provider: string; account: Named; model: string; http_status: number | null; reason: string | null; ms: number | null }
export type Whose = Named & { kind: Holder['kind'] | 'settings' }
// `list`: which half of that rule closes it.
export type ClosedNow = { open: false; reason: 'provider_blocked' | 'model_blocked'; value: string; whose: Whose; list: 'providers' | 'models' }
// `id` is null for the requests that have nothing of the kind. `key` and `client` only say whose conversation it is.
export type RequestGroup = { id: string | null; name: string | null; requests: number; failed: number; cost_nusd: number; unpriced: number; first_at: string; last_at: string; key: Named | null; client: string | null }
export type RequestGroups = { items: RequestGroup[]; total: { groups: number; requests: number; failed: number; cost_nusd: number; unpriced: number } }
export type RequestDetail = RequestRow & {
  method: string; path: string; client: string | null; session: string | null; first_byte_ms: number | null; provider_request_id: string | null
  trace: { checked: number | null; sent: number | null; head: number | null; first_token: number | null; done: number | null }
  tokens: { input: number; cache_read: number; cache_write: number; output: number; reasoning: number; image_input: number; image_output: number; searches: number; audio_input: number; audio_output: number; audio_ms: number; characters: number } | null
  price: { match: string | null; temporary: boolean; estimated: boolean; approx: boolean } | null
  error: {
    message: string | null; retry_at: string | null; value: string | null; why: string | null
    // Whose rule closed the provider or the model. Older requests do not know.
    whose: Whose | null
    // Whether that still holds, and what closes it now. Nobody can say when the key is gone, for one.
    now: { open: true } | ClosedNow | null
    limit: { scope: Holder['kind']; id: string; name: string; unit: Unit; amount: number; used: number; period: Period; resets_at: string; only?: string | null; each?: boolean } | null
  } | null
  text: { state: 'none' | 'recorded' | 'expired'; expires_at: string | null }
  // It counted for the limits of its project only.
  pays_alone: boolean
  stopped_by: Named | null; asked: string | null; attempts: Attempt[]
  // The provider was asked in this format instead of the program's own. `dropped` has no counterpart there.
  translated: { format: Format; dropped: string[] } | null
}

export type Trouble = { failed: number; requests: number; reason: string; since: string }
// `limited`: out of its rate, `overloaded`: the provider is, `missing`: the provider says it has no such model, and is asked again later.
export type Rest = { model: string; until: string; why: 'limited' | 'overloaded' | 'missing' }
export type Account = Named & { tail: string | null; source: string | null; weight: number; enabled: boolean; state: 'ok' | 'resting' | 'refused' | 'unpaid' | 'needs_key' | 'off'; until: string | null; resting: Rest[]; models: string[] | null; requests: number; failed: number }
export const formats = ['messages', 'responses', 'chat', 'embeddings', 'images', 'speech', 'transcriptions', 'rerank', 'gemini'] as const
export type Format = typeof formats[number]
// Only what a provider keeps at an address of its own.
export type Paths = Partial<Record<Format | 'models', string>>
// `untested`: nobody has seen it answer, its formats are assumed. `news`: what has turned out otherwise, for a day.
export type Provider = Named & {
  kind: string; address: string; formats: Format[]; paths: Paths; untested: boolean; news: string | null
  billing: Billing; prices: string | null; zone: string | null; enabled: boolean; position: number
  models: number; models_at: string | null; accounts: Account[]; trouble: Trouble | null
  health: { step_minutes: number; to: string; levels: number[] }; day: Sums; month: Sums
  // The first pattern that fits decides the native format of a model.
  native: NativeRule[]
  // `proxy`: none of its own, `none`, or where it stands, without the password. `most_at_once`: 0 is no limit.
  proxy: string | null; most_at_once: number; headers: Header[]
}
export type Header = { name: string; value: string }
export type NativeRule = { models: string; format: Format }
export type Preset = Named & { kind: string; address: string; formats: Format[]; paths: Paths; billing: Billing; prices: string | null; secret: 'required' | 'optional'; secret_hint: string | null; keys_url: string | null; address_hint: string | null }
export type Test = { ok: boolean; message: string | null; models: number; priced: number; formats: Format[]; paths: Paths; model: string | null; ms: number }
export type Price = { input_nusd: number; output_nusd: number; cache_read_nusd: number | null; cache_write_nusd: number | null; minute_nusd: number | null; characters_nusd: number | null }
// `base` is enough on the shared address, and pairs of one model share it: `claude-opus-5-6`. `name` is what this provider calls it.
export type Model = Named & { base: string; maker: string | null; first_token_ms: number | null; provider: string; formats: Format[]; seen_at: string | null; price: Price | null; price_from: 'list' | 'own' | 'same_as' | 'answer' | 'free' | null; same_as: string | null
  // The format it loses nothing in, and who says so: an owner, the catalogue, the catalogue at its maker, or nobody.
  native: Format | null; native_from: 'owner' | 'list' | 'maker' | 'common' | null
  context_tokens: number | null; output_tokens: number | null; reads: string[] | null; makes: string[] | null; effort: string[] | null }
export type Prices = { at: string; old: boolean; asked_at: string | null; error: string | null; held: string[] }
// `share`: its part of the conversations. Whoever has none stands in for the others.
export type Alias = { name: string; targets: { provider: string; model: string; share?: number }[] }

export type Attention =
  | { kind: 'limit_near' | 'limit_reached'; owner: Holder & { name: string }; limit: Limit; runs_out_at: string | null }
  | ({ kind: 'provider_in_trouble'; provider: Named; aliases: string[] } & Trouble)
  | { kind: 'account_refused' | 'account_unpaid'; provider: Named; account: Named; since: string }
  | { kind: 'account_needs_key'; provider: Named; account: Named }
  | { kind: 'token_orphaned'; token: Named; maker: Named; why: Orphaned }
  | { kind: 'key_expires'; key: Named; at: string; requests: number }
  | { kind: 'project_expires'; project: Named; at: string; requests: number }
  | { kind: 'model_unpriced'; model: string; requests: number }
  | { kind: 'backup_late'; at: string | null }
  | { kind: 'disk_low'; free_bytes: number; size_bytes: number }
  | { kind: 'journal_behind'; at: string; waited: number; refused: number }
  | { kind: 'no_provider' | 'no_request' }
export type Top = { id: string | null; name: string | null; cost_nusd: number; requests: number; failed: number; first_token_ms: Spread | null }
export type Overview = {
  from: string; to: string; step: 'hour' | 'day'; attention: Attention[]; hidden: Attention[]; total: Sums; before: Sums | null
  series: { at: string; cost_nusd: number; requests: number; failed: number; first_token_ms: Spread | null }[]
  top: Record<'project' | 'person' | 'key' | 'model', Top[]>; running: { count: number; items: RequestRow[] }
  mine: { limits: Limit[]; keys: Key[]; projects: Project[]; latest: RequestRow[] } | null
}

export type Settings = {
  name: string; public_url: string; time_zone: string; passwords: boolean; passwords_left: number; passwords_locked: boolean
  own_keys: boolean; member_limit_nusd: number; member_access: AccessRule | null; request_days: number; text_days: number; fresh_prices: boolean
  otlp_url: string; otlp_headers_set: boolean; otlp_texts: boolean; otlp_error: string | null
}
export type Rule = { group: string; role: Role | null; project: string | null }
export type SignIn = Named & {
  issuer: string; client_id: string; secret_set: boolean; scopes: string; groups_claim: string; domains: string[]; default_role: Role | null; enabled: boolean; trust_email: boolean
  people: number; last_sign_in_at: string | null; callback_url: string; rules: Rule[]
  last_test: { at: string; by: string; ok: boolean; message: string | null; came: { name: string | null; email: string | null; groups: string[] } | null; role: Role | null; role_group: string | null; projects: string[] } | null
}
// `role` is what it may do now. `created_by_left`: its maker is suspended or gone, and only a directory's token goes on. `orphaned`: why that one should be replaced.
export type Orphaned = 'left' | 'suspended' | 'demoted'
export type Token = Named & { tail: string; role: Role; scim: boolean; created_by: string; created_by_left: boolean; orphaned: Orphaned | null; expires_at: string | null; last_used_at: string | null }
export const events = ['limit_near', 'limit_reached', 'provider_in_trouble', 'account_refused', 'key_expires', 'project_expires', 'backup_late', 'disk_low'] as const
export type Event = typeof events[number]
export type Channel = Named & { kind: 'slack' | 'webhook'; events: Event[]; enabled: boolean; last_error: string | null }
export type Deed = { id: string; at: string; actor: Named & { kind: 'person' | 'token' | 'sign_in' | 'device' | 'server' }; address: string | null; action: string; target: Named & { kind: string }; changes: Record<string, [unknown, unknown]> }
export type Backup = { name: string; at: string; bytes: number; ok: boolean }
export type BrowserSession = { id: string; browser: string; system: string; address: string; created_at: string; last_seen_at: string; current: boolean }
export type Tried = { ok: boolean; message: string | null }
