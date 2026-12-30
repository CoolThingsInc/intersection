// A gateway as it runs on a server, with one owner and one key. Not `ix dev`: that one keeps the variables of whoever starts
// it away from the gateway. Run `mise run build` first.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = join(import.meta.dir, '../..')
export class Plain {
  secret = ''
  private cookie = ''
  private log = ''
  private constructor(readonly url: string, private readonly folder: string, private readonly child: Bun.Subprocess<'ignore', 'ignore', 'pipe'>) {}

  /** `more`: variables for the gateway. */
  static async start(more: Record<string, string>) {
    const free = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response() }), { port } = free
    await free.stop(true)
    const folder = mkdtempSync(join(tmpdir(), 'ix-plain-'))
    mkdirSync(join(folder, 'data'))
    const env = { PATH: process.env.PATH!, HOME: process.env.HOME!, IX_LISTEN: String(port), IX_DATA: join(folder, 'data'), IX_ASSETS: root, IX_PRICES_URL: '', ...more }
    const plain = new Plain(`http://127.0.0.1:${port}`, folder, Bun.spawn([join(root, 'out/ix'), 'serve'], { cwd: root, stdin: 'ignore', stdout: 'ignore', stderr: 'pipe', env }))
    try { await plain.open() } catch (error) {
      await plain.stop()
      throw error
    }
    return plain
  }
  private async open() {
    void (async () => { const text = new TextDecoder(); for await (const piece of this.child.stderr) this.log += text.decode(piece, { stream: true }) })()
    const code = () => /#setup\/([A-Z0-9]+)/.exec(this.log)?.[1]
    for (const end = performance.now() + 20_000; !this.log.includes('ix: ready') || !code(); await Bun.sleep(20)) if (this.child.exitCode !== null || performance.now() > end) throw new Error(`The gateway did not start: ${this.log}`)
    const { me } = await this.api<{ me: { id: string } }>('POST', '/setup', { code: code(), name: 'Alice', email: 'alice@example.com', password: 'made up for this test' })
    const { id } = await this.api<{ id: string }>('POST', '/keys', { name: 'Test', owner: { kind: 'person', id: me.id } })
    this.secret = (await this.api<{ secret: string }>('POST', `/keys/${id}/devices`, { name: 'laptop' })).secret
  }
  async api<T = void>(method: string, path: string, body?: object): Promise<T> {
    const r = await fetch(`${this.url}/api${path}`, { method, headers: { origin: this.url, cookie: this.cookie, 'content-type': 'application/json' }, body: body && JSON.stringify(body) }), text = await r.text()
    if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${text}`)
    this.cookie = r.headers.get('set-cookie')?.split(';')[0] ?? this.cookie
    return text ? JSON.parse(text) : undefined
  }
  /** What a program sends. */
  send(path: string, body: object, headers: Record<string, string> = {}) {
    return fetch(`${this.url}${path}`, { method: 'POST', headers: { authorization: `Bearer ${this.secret}`, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
  }
  /** It deletes everything it has made. */
  async stop() {
    this.child.kill('SIGTERM')
    await this.child.exited
    rmSync(this.folder, { recursive: true, force: true })
  }
}
