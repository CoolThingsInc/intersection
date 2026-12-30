// A gateway with its real console, a made-up provider behind it and some use: what somebody finds who has run it for a while.
import { mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Key, Page, Person } from '../../console/src/api/types'
import { Plain } from '../clients/plain'
import { Screen } from './screen'

const root = join(import.meta.dir, '../..')
export const RIGHT = 'sk-right-0123456789abcdef', MODELS = ['gpt-5.5', 'gpt-6.3', 'claude-opus-5-6', 'claude-haiku-5-5']
const provider = (heard: string[]) => Bun.serve({
  port: 0, hostname: '127.0.0.1',
  async fetch(request) {
    const path = new URL(request.url).pathname
    if (path === '/hook') { heard.push(await request.text()); return new Response() }
    const error = (status: number, message: string, code: string) => Response.json({ error: { message, type: code, code } }, { status })
    if (![`Bearer ${RIGHT}`, null].includes(request.headers.get('authorization')) || (request.headers.get('x-api-key') ?? RIGHT) !== RIGHT) return error(401, 'Incorrect API key provided.', 'invalid_api_key')
    if (path.endsWith('/models')) return Response.json({ object: 'list', data: MODELS.map(id => ({ id, object: 'model', type: 'model', display_name: id, created: 1, owned_by: 'made up' })) })
    if (!path.endsWith('/chat/completions')) return error(404, 'Not here.', 'not_found')
    const { model, messages } = await request.json() as { model: string; messages?: { content: string }[] }
    if (!messages?.length) return error(400, 'There is no message.', 'invalid_request_error')
    if (messages.at(-1)?.content === 'Fail') return error(400, 'This request is too long for the model.', 'context_length_exceeded')
    return Response.json({ id: 'one', object: 'chat.completion', created: 1, model, choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'Hello.' } }], usage: { prompt_tokens: 1200, completion_tokens: 300, total_tokens: 1500 } })
  },
})
export class Stand {
  private constructor(readonly plain: Plain, readonly provider: Bun.Server<undefined>, private readonly assets: string, /** What came to `/hook`. */ readonly heard: string[]) {}
  static async start() {
    // As in the image: the built console beside the rest.
    const assets = mkdtempSync(join(tmpdir(), 'ix-flows-')), heard: string[] = [], server = provider(heard)
    for (const name of readdirSync(root)) if (!['console', '.git', 'out'].includes(name)) symlinkSync(join(root, name), join(assets, name))
    symlinkSync(join(root, 'console/dist'), join(assets, 'console'))
    const plain = await Plain.start({ IX_ASSETS: assets })
    const stand = new Stand(plain, server, assets, heard)
    try { await stand.fill() } catch (error) { await stand.stop(); throw error }
    return stand
  }
  private readonly secrets = new Map<string, string>()
  private async fill() {
    const { plain } = this
    await plain.api('POST', '/providers', { name: 'Acme AI', address: this.address, billing: 'billed', prices: 'maker', account: { name: 'Main', secret: RIGHT } })
    await plain.api('POST', '/projects', { name: 'Research', id: 'research' })
    for (const name of ['support-bot', 'nightly-report']) {
      const { id } = await plain.api<Key>('POST', '/keys', { name, owner: { kind: 'project', id: 'research' }, limits: [] })
      this.secrets.set(name, (await plain.api<{ secret: string }>('POST', `/keys/${id}/devices`, { name: 'API key' })).secret)
    }
    for (const [name, model] of [['support-bot', 'gpt-5.5'], ['nightly-report', 'claude-haiku-5-5'], ['support-bot', 'claude-haiku-5-5'], ['support-bot', 'claude-opus-5-6']]) {
      const r = await this.ask(this.secrets.get(name)!, model)
      if (!r.ok) throw new Error(`${name} got ${r.status} for ${model}: ${await r.text()}`)
    }
  }
  keep(name: string, secret: string) { this.secrets.set(name, secret) }
  private list(name: string) { return this.plain.api<Page<Key>>('GET', `/keys?search=${encodeURIComponent(name)}`) }
  async has(name: string) { return (await this.list(name)).items.some(k => k.name === name) }
  async key(name: string) {
    const { id } = (await this.list(name)).items.find(k => k.name === name) ?? (() => { throw new Error(`There is no key ${name}`) })()
    return this.plain.api<Key>('GET', `/keys/${id}`)
  }
  /** One that was made in the console gives its secret again, as it does there. */
  async secret(name: string) {
    const known = this.secrets.get(name)
    if (known) return known
    const { id, devices } = await this.key(name)
    return (await this.plain.api<{ secret: string }>('POST', `/keys/${id}/devices/${devices[0].id}/secret`)).secret
  }
  ask(secret: string, model: string, content = 'Hi') {
    return fetch(`${this.plain.url}/v1/chat/completions`, { method: 'POST', headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' }, body: JSON.stringify({ model, messages: [{ role: 'user', content }] }) })
  }
  async fails() { await (await this.ask(await this.secret('support-bot'), 'gpt-5.5', 'Fail')).text() }
  /** Somebody who has followed an invitation. */
  async join(name: string, email: string) {
    const { url } = await this.plain.api<{ url: string }>('POST', '/invites', { email, role: 'member' })
    const r = await fetch(`${this.plain.url}/api/invites/accept`, { method: 'POST', headers: { origin: this.plain.url, 'content-type': 'application/json' }, body: JSON.stringify({ code: url.split('/').at(-1), name, password: 'made up for this test' }) })
    if (!r.ok) throw new Error(`${name} could not join: ${r.status} ${await r.text()}`)
  }
  async person(name: string) { return (await this.plain.api<Page<Person>>('GET', `/people?search=${name}`)).items.find(p => p.name === name)! }
  get address() { return `http://127.0.0.1:${this.provider.port}/v1` }
  /** A page of somebody who has signed in. */
  async open(size: { width: number; height: number }, folder?: string) {
    const screen = await Screen.open(this.plain.url, size)
    await screen.sees('Password')
    await screen.fill('Email', 'alice@example.com'); await screen.fill('Password', 'made up for this test'); await screen.press({ name: 'Sign in', exact: true })
    await screen.sees('Overview')
    screen.acts.length = 0; screen.folder = folder
    return screen
  }
  async stop() { await this.plain.stop(); await this.provider.stop(true); rmSync(this.assets, { recursive: true, force: true }) }
}
