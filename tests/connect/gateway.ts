// A stand-in for the gateway: its order of checks, its refusals word for word from the table that the
// gateway's own tests use, its /connect addresses, and a provider that answers everything with "pong".
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { formatOf, read, stream, whole, type Format } from '../clients/speak'

type Dialect = 'anthropic' | 'claude_code' | 'openai' | 'codex'
type Refusal = { reason: string; text: string; retry: boolean; answers: Record<Dialect, { status: number; body: string }> }
const TABLE: { public_url: string; id: string; cases: Refusal[] } = JSON.parse(readFileSync(`${import.meta.dir}/../vectors/refusals.json`, 'utf8'))
/** The first example of every reason. */
export const REFUSALS = new Map(TABLE.cases.toReversed().map(refusal => [refusal.reason, refusal]))
/** What a refusal says, up to its link. */
export const words = (reason: string) => REFUSALS.get(reason)!.text.split(' https://')[0]
/** These are about who asks. A list of models is refused for nothing else. */
const ABOUT_WHO = ['key_required', 'ambiguous_key', 'key_not_found', 'key_inactive', 'key_expired', 'owner_suspended', 'owner_blocked', 'project_expired', 'project_not_found']

/** What was chosen for one program: Setup of the API, and what the gateway adds to it. */
export type Choice = { on?: boolean; how?: string; model?: string; fast?: string; opus?: string; sonnet?: string; haiku?: string; context?: number; foreign?: boolean }
export type Key = {
  name: string
  device: string
  /** Requests with this key are refused so, all of them or those of one client. */
  refuse?: string
  only?: string
  /** A project's own key. */
  project?: string
  /** What the key may use, and the native format of each. */
  models?: Record<string, Format>
  /** What was chosen in the console, and later what the computer has reported. */
  setup?: Record<string, Choice>
  /** How the programs are to call this gateway, when that is not its name. */
  called?: string
  /** The provider turns requests with this key away, and these are its words. */
  turnedAway?: string
  /** So many times `GET /connect/self` does not know yet of what has just come: a busy gateway writes it down later. */
  behind?: number
  /** What `PUT /connect/self` reported as working. */
  tools?: string[]
  /** What happens on the computer while its line is being spent. */
  meanwhile?: () => void
  /** Programs besides the four. The gateway knows them only by their files. */
  others?: string[]
}
export type Seen = { at: number; method: string; path: string; query: string; headers: Record<string, string>; body: string }

export const OPUS = 'anthropic/claude-opus-5-6', HAIKU = 'anthropic/claude-haiku-5-5', GPT = 'openai/gpt-5.5', LLAMA = 'local/llama-4-coder', GEMINI = 'google/gemini-3.8-flash'
export const MODELS: Record<string, Format> = { [OPUS]: 'messages', [HAIKU]: 'messages', [GPT]: 'responses', [LLAMA]: 'chat', [GEMINI]: 'gemini' }
/** The words for a format in our list of models. */
const ENDPOINTS: Record<Format, string[]> = { messages: ['anthropic'], responses: ['openai-response'], chat: ['openai'], gemini: ['gemini', 'openai'] }

const SCRIPTS = `${import.meta.dir}/../../connect`
type Mode = 'connect' | 'undo' | 'project'
/** For `sh`, and for PowerShell. */
export type Kind = 'sh' | 'ps1'
/** The one script with every program in its place, as `Files.read` in ix/src/site/files.blood makes it. */
export function joined(kind: Kind = 'sh', folder = SCRIPTS) {
  const read = (name: string) => readFileSync(`${folder}/${name}`, 'utf8')
  const programs = readdirSync(`${folder}/programs`).filter(name => name.endsWith('.sh')).map(name => name.slice(0, -3)).sort()
  if (kind === 'sh') {
    const branches = programs.map(name => `${name})\n${read(`programs/${name}.sh`)};;\n`).join('')
    return read('connect.sh').replace('# {programs}\n', () => `known='${programs.join(' ')}'\nprogram() {\ncase $1 in\n${branches}esac\n}\n`)
  }
  const blocks = programs.map(name => {
    const text = read(`programs/${name}.sh`), own = `programs/${name}.ps1`
    const words = [...text.matchAll(/^[a-z_]+='[^']*'$/gm)].map(([word]) => `$${word}\n`).join('')
    return `'${name}' = {\n${words}${existsSync(`${folder}/${own}`) ? read(own) : text.includes('() {') ? '$unix_only = $true\n' : ''}}\n`
  })
  return read('connect.ps1').replace('# {programs}\n', () => `$known = @(${programs.map(name => `'${name}'`).join(', ')})\n$programs = @{\n${blocks.join('')}}\n`)
}

export class Gateway {
  readonly keys = new Map<string, Key>()
  readonly codes = new Map<string, { key: Omit<Key, 'device'>; seconds: number }>()
  readonly projects = new Map<string, string[]>([['support', []]])
  readonly seen: Seen[] = []
  private server: ReturnType<typeof Bun.serve>
  private made = 0

  /** `bases` are the addresses it names for the two protocols: the shared one, or those of single providers. */
  constructor(port: number, readonly name = 'Acme', private readonly bases = { messages: '', responses: '/v1' }) {
    this.server = Bun.serve({ hostname: '127.0.0.1', port, idleTimeout: 0, fetch: request => this.answer(request) })
  }
  get url() { return `http://127.0.0.1:${this.server.port}` }
  stop() { return this.server.stop(true) }

  secret() { return `sk-ix-${String(++this.made).padStart(4, '0')}${crypto.randomUUID().replaceAll('-', '')}AbCd${String(this.made).padStart(3, '0')}` }
  code(name: string, more: Partial<Key> = {}, seconds = 510) {
    const code = crypto.randomUUID().replaceAll('-', '').toUpperCase().slice(0, 16)
    this.codes.set(code, { key: { name, ...more }, seconds })
    return code
  }

  private async answer(request: Request) {
    const url = new URL(request.url), body = await request.text()
    this.seen.push({ at: Date.now(), method: request.method, path: url.pathname, query: url.search, headers: Object.fromEntries(request.headers), body })
    const kind = url.pathname.endsWith('.ps1') ? 'ps1' : 'sh', steps = url.pathname.replace(/\.ps1$/, '').slice(1).split('/')
    // Whoever asks this waits until the test is over.
    if (steps[0] === 'never') return new Promise<Response>(() => {})
    return steps[0] === 'connect' ? this.connect(request, kind, steps.slice(1), body) : this.model(request, url, body)
  }

  // The computer's side of the API.

  access({ name, models = MODELS, setup, tools, called = this.name.toLowerCase(), others = [] }: Omit<Key, 'device'>) {
    const { bases } = this, messages = this.url + bases.messages, responses = this.url + bases.responses
    const all = Object.keys(models), of = (format: Format) => all.filter(id => models[id] === format)
    // A computer that was connected before there was a choice goes on as it was.
    const before = tools && !setup, usual = before ? 'instead' : 'own'
    // The state tells what the key has for a program, whatever somebody has chosen.
    const settled = (program: string, title: string, native: string[]) => {
      const chosen: Choice = { ...setup?.[program] }, on = (chosen.on ?? (!before || tools.includes(program))) && !!(native.length || chosen.model)
      const state = native.length ? { state: 'ready', why: null }
        : all.length ? { state: 'needs_model', why: `No model of this key was made for ${title}. Choose the one it should use.` }
        : { state: 'no_model', why: `${title} cannot work with any model that this key may use. The settings of the key can allow others.` }
      return { model: null, ...chosen, on, ...state, try: chosen.model ?? native[0] ?? null }
    }
    // omp and OpenCode know the models of two makers by names of their own, whoever the gateway has them from.
    const known = new Map([...of('messages'), ...of('responses')].map(id => [id, `${models[id] === 'messages' ? 'anthropic' : 'openai'}/${id.split('/').at(-1)}`]))
    const [first = null] = known.values(), makers = ['anthropic', 'openai'].filter(maker => [...known.values()].some(id => id.startsWith(`${maker}/`)))
    const several = (program: string, title: string, more: object) => {
      const { fast, ...chosen } = settled(program, title, all), named = (model?: string | null) => known.get(model ?? '') ?? null
      const small = (model: string | null) => program === 'omp' && { fast: model }
      return {
        how: usual, ...chosen, ...small(fast ?? null), url: responses, try: all[0] ?? null, offer: all[0] ?? null, ...more,
        instead: first && { providers: makers, try: first, model: named(chosen.model), ...small(named(fast)), offer: first },
      }
    }
    return {
      key: name, name: called, models, programs: {
        'claude-code': { opus: null, sonnet: null, haiku: null, context: null, foreign: false, url: messages, ...settled('claude-code', 'Claude Code', of('messages')) },
        codex: { how: 'default', context: null, url: responses, ...settled('codex', 'Codex', of('responses')) },
        omp: several('omp', 'omp', { messages_url: messages }),
        ...Object.fromEntries(['opencode', ...others].map(program => [program, several(program, program === 'opencode' ? 'OpenCode' : program, { messages_url: `${messages}/v1`, gemini_url: `${this.url}/v1beta` })])),
      },
    }
  }

  private connect(request: Request, kind: Kind, [first = '', ...rest]: string[], body: string) {
    const route = [request.method, ...rest].join(' ')
    const secret = request.headers.get('authorization')?.replace(/^bearer /i, '') ?? ''
    const key = this.keys.get(secret)
    if (first === 'self') {
      if (!key) return fail(401, 'unauthorized', 'This key does not exist or was disconnected.')
      if (route === 'GET') return Response.json({ ...this.access(key), device: key.device, last_request_ms: this.lastRequest(key, secret), failure: key.turnedAway ? `anthropic does not accept the key of the account it was asked with. It said: ${key.turnedAway} ${this.url}/#requests/${TABLE.id}` : null })
      if (route === 'PUT') this.report(key, JSON.parse(body))
      else this.keys.delete(secret)
      return new Response(null, { status: 204 })
    }
    const answer = (mode: Mode, code: string) => new Response(this.script(mode, code, kind), { headers: { 'content-type': kind === 'sh' ? 'text/x-shellscript' : 'text/plain; charset=utf-8', 'cache-control': 'no-store' } })
    if (first === 'undo') return answer('undo', '')
    if (first === 'project' && rest.length === 1) return answer('project', rest[0])
    if (first === 'project') {
      if (!key) return fail(401, 'unauthorized', 'This key does not exist or was disconnected.')
      if (key.project) return fail(403, 'project_key', `Key ${key.name} always counts as ${key.project}.`)
      if (!this.projects.has(rest[0])) return fail(404, 'not_found', `There is no project "${rest[0]}".`)
      this.projects.get(rest[0])!.push(JSON.parse(body).remote)
      return new Response(null, { status: 204 })
    }
    if (!rest.length) return answer('connect', first)
    const code = this.codes.get(first)
    if (!code) return fail(410, 'gone', 'This line has expired or was already used.')
    const made = { ...code.key, device: `dev_${++this.made}` }
    if (route === 'GET key') return Response.json({ ...this.access(made), seconds_left: code.seconds })
    this.codes.delete(first)
    code.key.meanwhile?.()
    const fresh = this.secret()
    this.keys.set(fresh, made)
    return Response.json({ ...this.access(made), secret: fresh, device: made.device })
  }

  /** What is not named stays as it was. */
  private report(key: Key, { tools, setup }: { tools: string[]; setup: { name?: string; programs?: Record<string, Choice> } }) {
    key.tools = tools
    key.called = setup.name ?? key.called
    key.setup = { ...key.setup }
    for (const [program, choice] of Object.entries(setup.programs ?? {})) key.setup[program] = { ...key.setup[program], ...choice }
  }

  private lastRequest(key: Key, secret: string) {
    const last = this.seen.findLast(({ path, headers }) => !path.startsWith('/connect') && JSON.stringify(headers).includes(secret))?.at ?? 0
    if (!last || !key.behind) return last
    key.behind--
    return 0
  }

  /** The text that a line brings. `folder` has the scripts, when they are not ours. */
  script(mode: Mode, code: string, kind: Kind = 'sh', folder = SCRIPTS) {
    // PowerShell takes these for the end of a text in single quotes, unless there are two of them.
    const name = kind === 'sh' ? this.name : this.name.replace(/[‘’‚‛]/g, '$&$&')
    const text = kind === 'ps1' || mode === 'connect' ? joined(kind, folder) : readFileSync(`${folder}/${mode}.sh`, 'utf8')
    return text.replaceAll('{host}', this.url).replaceAll('{name}', name).replaceAll('{code}', code).replaceAll('{mode}', mode)
  }

  // The data plane, as far as a client can tell.

  private model(request: Request, url: URL, body: string) {
    const agent = request.headers.get('user-agent') ?? '', path = url.pathname.replace(/^\/(anthropic|openai)(?=\/)/, ''), format = formatOf(path)
    const dialect = agent.startsWith('codex') ? 'codex' : agent.startsWith('claude-cli') ? 'claude_code' : format === 'messages' ? 'anthropic' : 'openai'
    const refuse = (reason: string) => {
      const { retry, answers } = REFUSALS.get(reason)!, { status, body } = answers[dialect]
      const headers = { 'content-type': 'application/json', 'x-ix-reason': reason, 'x-ix-request-id': TABLE.id, 'x-request-id': TABLE.id, 'cache-control': 'no-store' }
      return new Response(body.replaceAll(TABLE.public_url, this.url), { status, headers: retry ? headers : { ...headers, 'x-should-retry': 'false' } })
    }
    const list = path === '/v1/models'
    if (!format && !list) return refuse('path_not_found')
    if (request.headers.get('upgrade') === 'websocket') return refuse('websocket_not_supported')
    const presented = [request.headers.get('authorization')?.replace(/^bearer /i, ''), request.headers.get('x-api-key'), request.headers.get('x-goog-api-key')]
    const ours = new Set(presented.filter(key => key?.startsWith('sk-ix-')))
    if (!ours.size) return refuse('key_required')
    if (ours.size > 1) return refuse('ambiguous_key')
    const key = this.keys.get([...ours][0]!)
    if (!key) return refuse('key_not_found')
    if (key.refuse && agent.startsWith(key.only ?? '') && (!list || ABOUT_WHO.includes(key.refuse))) return refuse(key.refuse)
    const project = request.headers.get('x-ix-project')
    if (project !== null && !this.projects.has(project)) return refuse('project_not_found')
    if (key.turnedAway) return Response.json({ type: 'error', error: { type: 'authentication_error', message: key.turnedAway } }, { status: 401 })
    if (list) return models(url, key.models ?? MODELS)
    const asked = read(format!, path + url.search, body), turn = { text: 'pong', input: 3, output: 1 }
    if (!asked.stream) return Response.json(whole[format!](asked.model, turn))
    const events = stream[format!](asked.model, turn).map(({ name, data }) => `${name ? `event: ${name}\n` : ''}data: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`)
    return new Response(events.join(''), { headers: { 'content-type': 'text/event-stream' } })
  }
}

const fail = (status: number, code: string, message: string) => Response.json({ error: { code, message } }, { status })

/** Codex asks with its version and wants a list of its own shape. The others take what they know from one entry. */
const models = (url: URL, all: Record<string, Format>) => url.searchParams.has('client_version')
  ? Response.json({ models: [] })
  : Response.json({
    object: 'list', has_more: false,
    data: Object.entries(all).map(([id, format]) => ({ type: 'model', object: 'model', id, display_name: id, created_at: '2026-12-24T00:00:00Z', created: 1766534400, owned_by: id.split('/')[0], supported_endpoint_types: ENDPOINTS[format] })),
  })
