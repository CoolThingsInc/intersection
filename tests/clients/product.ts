// The product itself: `ix dev` with its made-up company Acme, asked through the API that the console works on. Behind it
// stands a provider of ours, and in front of it a recorder that the programs talk to. Run `mise run build` first.
import { join } from 'node:path'
import { Provider } from './provider'
import { Wire } from './wire'

const ROOT = join(import.meta.dir, '../..')
const PROGRAM = join(ROOT, 'out/ix')
const OWNER = 'alice@example.com'
/** The next one is taken by the provider that `ix dev` brings along. */
const PORT = 18227

/** What these tests read of the answers of the API. */
export type Device = { id: string; kind: string; name: string; tools: string[]; connect_id: string | null; setup: Setup | null }
export type Key = { id: string; name: string; state: string; devices: Device[]; limits: { used: number }[] }
export type Row = {
  id: string
  status: string
  reason: string | null
  http_status: number | null
  model: string
  client: string
  cost_nusd: number | null
  project: { id: string } | null
  key: { id: string } | null
}
export type Request = Row & { path: string; tokens: Record<string, number> | null; price: { estimated: boolean } | null }
type Page<T> = { items: T[]; next: string | null }
export type NewKey = { name?: string; owner?: { kind: 'person' | 'project'; id: string }; limits?: { unit: 'nusd' | 'tokens' | 'requests'; amount: number; period: 'minute' | 'hour' | 'day' }[]; models?: string[]; providers?: { id: string; accounts: string[] | null }[] }
/** What is chosen for the programs of a line. */
export type Setup = { name?: string; programs?: Record<string, { on?: boolean; how?: string; model?: string; fast?: string; opus?: string; sonnet?: string; haiku?: string }> }

export class Product {
  private cookie = ''
  private made = 0
  private env: Record<string, string> = {}
  readonly url = `http://127.0.0.1:${PORT}`
  readonly provider = new Provider(18229)
  readonly wire = new Wire(18223, PORT)
  private readonly child = Bun.spawn([PROGRAM, 'dev', '--port', String(PORT)], { cwd: ROOT, env: { ...process.env, PWD: ROOT }, stdout: 'pipe', stderr: 'inherit' })

  static async start() {
    const product = new Product()
    try { await product.open() } catch (error) {
      await product.stop()
      throw error
    }
    return product
  }
  private async open() {
    let said = ''
    for await (const bytes of this.child.stdout) {
      said += new TextDecoder().decode(bytes)
      if (said.includes('Requests as they come')) break
    }
    const file = /^ *\. (.*\/env)$/m.exec(said)?.[1]
    if (!file) throw new Error(`ix dev did not start:\n${said}`)
    for (const [, name, value] of (await Bun.file(file).text()).matchAll(/^export (\w+)='(.*)'$/gm)) this.env[name] = value

    const code = /#login\/(\w+)/.exec(this.ix('login', OWNER))![1]
    const signed = await fetch(`${this.url}/api/session`, { method: 'POST', headers: { origin: this.url, 'content-type': 'application/json' }, body: JSON.stringify({ code }) })
    this.cookie = signed.headers.get('set-cookie')!.split(';')[0]
    const providers = () => this.api<{ id: string; models: number; accounts: { id: string }[] }[]>('GET', '/providers')
    for (const { id, accounts } of await providers()) {
      // At another address the old keys are not used, so they come again.
      await this.api('PATCH', `/providers/${id}`, { address: this.provider.url, accounts: accounts.map(({ id }) => ({ id, secret: 'sk-provider' })) })
    }
    // Two more, so that there is a model for every format.
    const account = { name: 'Main', secret: 'sk-provider' }
    await this.api('POST', '/providers', { name: 'Local', address: `${this.provider.url}/local`, formats: ['chat'], prices: 'xai', account })
    await this.api('POST', '/providers', { name: 'Google', preset: 'gemini', address: `${this.provider.url}/google`, account })
    // The old models are forgotten too, and the new ones are asked for a few seconds later.
    while ((await providers()).some(({ models }) => !models)) await Bun.sleep(50)
  }
  /** It deletes everything it has made. */
  async stop() {
    this.child.kill('SIGINT')
    await this.child.exited
    this.provider.stop()
    this.wire.stop()
  }

  /** A command of `ix` that looks at this installation. */
  ix(...words: string[]) {
    return Bun.spawnSync([PROGRAM, ...words], { cwd: ROOT, env: { PATH: process.env.PATH!, HOME: process.env.HOME!, TMPDIR: process.env.TMPDIR!, ...this.env } }).stdout.toString()
  }
  /** Changes the database behind its back, for what would take ten minutes otherwise. */
  sql(text: string) {
    const { success, stderr } = Bun.spawnSync(['sqlite3', `${this.env.IX_DATA}/ix.db`, `PRAGMA busy_timeout=5000; ${text}`])
    if (!success) throw new Error(stderr.toString())
  }

  async api<T = void>(method: string, path: string, body?: object): Promise<T> {
    const answer = await fetch(`${this.url}/api${path}`, { method, headers: { origin: this.url, cookie: this.cookie, 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
    const text = await answer.text()
    if (!answer.ok) throw new Error(`${method} ${path}: ${answer.status} ${text}`)
    return (text ? JSON.parse(text) : undefined) as T
  }

  key(id: string) { return this.api<Key>('GET', `/keys/${id}`) }
  /** A new key, Alice's own unless it says otherwise. */
  async newKey({ name = `Laptop ${++this.made}`, owner, limits = [], ...rules }: NewKey = {}) {
    owner ??= { kind: 'person', id: (await this.person(OWNER)).id }
    const { id } = await this.api<Key>('POST', '/keys', { name, owner, limits, expires_at: null, ...rules })
    return id
  }
  async secret(key: string) { return (await this.api<{ secret: string }>('POST', `/keys/${key}/devices`, { name: 'Server' })).secret }
  /** What the button Connect gives, and what was chosen for it. */
  async line(key: string, setup?: Setup) { return (await this.api<{ command: string }>('POST', `/keys/${key}/connect`, setup && { setup })).command }
  async person(email: string) { return (await this.api<Page<{ id: string; email: string }>>('GET', '/people')).items.find(person => person.email === email)! }

  /** The latest requests of a key, newest first. */
  async requests(key: string) { return (await this.api<Page<Row>>('GET', `/requests?key=${key}&limit=200`)).items }
  /** A request that is over. That is written down a moment after the answer. */
  async request(id: string) {
    for (const until = performance.now() + 5000; ;) {
      const found = await this.api<Request>('GET', `/requests/${id}`).catch((error: Error) => error)
      const late = performance.now() > until
      if (!(found instanceof Error) && (late || found.status !== 'running')) return found
      if (late) throw found
      await Bun.sleep(20)
    }
  }
}
