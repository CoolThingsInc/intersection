// What an owner sets at one provider: fields of its own, how many requests it takes at once, and a proxy.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { connect, createServer, type Socket } from 'node:net'
import type { Provider, RequestDetail } from '../../console/src/api/types'
import { Product } from './product'

let product: Product, secret: string
beforeAll(async () => {
  product = await Product.start()
  secret = await product.secret(await product.newKey())
}, 60_000)
afterAll(() => product.stop())

const body = (model: string, said = 'Hello') => JSON.stringify({ model, messages: [{ role: 'user', content: said }] })
const send = (model: string, { said, signal, headers }: { said?: string; signal?: AbortSignal; headers?: Record<string, string> } = {}) =>
  fetch(`${product.url}/v1/chat/completions`, { method: 'POST', signal, headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json', ...headers }, body: body(model, said) })
const change = (id: string, patch: object) => product.api<Provider>('PATCH', `/providers/${id}`, patch)
const card = async (reply: Response) => {
  await reply.body?.cancel()
  const { id } = await product.request(reply.headers.get('x-ix-request-id')!)
  return product.api<RequestDetail>('GET', `/requests/${id}`)
}
const until = async (ready: () => boolean) => { for (const end = performance.now() + 5000; !ready(); await Bun.sleep(10)) if (performance.now() > end) throw new Error('It did not come') }
const last = () => product.provider.received.at(-1)!
const values = (name: string) => last().headers.filter(([key]) => key.toLowerCase() === name).map(([, value]) => value)

test('Fields of its own go along with every request, in the place of the same ones of a program', async () => {
  await change('openai', { headers: [{ name: 'OpenAI-Organization', value: 'org-acme' }, { name: 'X-Team', value: 'platform' }] })
  await (await send('openai/gpt-5.5', { headers: { 'x-team': 'mine', 'openai-organization': 'org-of-a-client', 'x-other': 'stays' } })).text()
  expect([values('openai-organization'), values('x-team'), values('x-other')]).toEqual([['org-acme'], ['platform'], ['stays']])
  // Nobody else gets them, and `Test` sends them too.
  await (await send('local/grok-4.5', { headers: { 'x-team': 'mine' } })).text()
  expect([values('openai-organization'), values('x-team')]).toEqual([[], ['mine']])
  await product.api('POST', '/providers/test', { id: 'openai' })
  expect(values('x-team')).toEqual(['platform'])
  for (const name of ['Authorization', 'x-api-key', 'Host', 'content-length', 'Accept-Encoding', 'two words', '']) {
    expect(change('openai', { headers: [{ name, value: 'x' }] })).rejects.toThrow('400')
  }
  expect(change('openai', { headers: [{ name: 'X-A', value: 'a\r\nb: c' }] })).rejects.toThrow('400')
  expect((await change('openai', { headers: [] })).headers).toEqual([])
})

test('A provider takes so many requests at once, the next go to somebody else or wait', async () => {
  await change('openai', { most_at_once: 1 })
  await product.api('PUT', '/aliases/either', { targets: [{ provider: 'openai', model: 'gpt-5.5' }, { provider: 'local', model: 'grok-4.5' }] })
  const leaves = new AbortController(), before = product.provider.received.length
  const held = send('openai/gpt-5.5', { said: 'SCENE silent', signal: leaves.signal }).catch(() => undefined)
  await until(() => product.provider.received.length > before)

  const refused = await send('openai/gpt-5.5')
  expect([refused.status, refused.headers.get('retry-after'), refused.headers.get('x-should-retry')]).toEqual([429, '1', null])
  expect(await refused.clone().text()).toContain('openai is answering 1 request already')
  expect((await card(refused)).reason).toBe('provider_busy')
  const other = await send('either')
  expect(other.status).toBe(200)
  const went = await card(other)
  expect([went.provider, went.attempts.map(a => [a.provider, a.reason])]).toEqual(['local', [['openai', 'provider_busy'], ['local', null]]])

  // Whoever leaves gives the place back.
  leaves.abort()
  await held
  for (const end = performance.now() + 5000; ;) {
    const { status } = await send('openai/gpt-5.5')
    if (status === 200) break
    if (performance.now() > end) throw new Error('The place was never given back')
    await Bun.sleep(50)
  }
  // Many at the same moment: exactly as many as there are places, and all places are free afterwards.
  await change('openai', { most_at_once: 3 })
  for (let round = 0; round < 3; round++) {
    const all = await Promise.all(Array.from({ length: 12 }, () => send('openai/gpt-5.5', { said: 'SCENE long 4' }).then(async r => { await r.text(); return r.status })))
    expect(all.filter(s => s === 429).length).toBeLessThanOrEqual(9)
    expect(all.filter(s => s === 200).length).toBeGreaterThanOrEqual(3)
  }
  // Errors of the provider give it back too.
  product.provider.refuse = { status: 500, type: 'server_error', message: 'no' }
  for (let i = 0; i < 5; i++) await (await send('openai/gpt-5.5')).text()
  product.provider.refuse = undefined
  const free = await Promise.all([1, 2, 3].map(() => send('openai/gpt-5.5').then(async r => { await r.text(); return r.status })))
  expect(free).toEqual([200, 200, 200])
  await change('openai', { most_at_once: 0 })
  expect(change('openai', { most_at_once: -1 })).rejects.toThrow('400')
}, 60_000)

test('An alias is shared: a conversation stays, single requests spread, and whoever is full is stood in for', async () => {
  await product.api('PUT', '/aliases/both', { targets: [{ provider: 'openai', model: 'gpt-5.5', share: 1 }, { provider: 'local', model: 'grok-4.5', share: 1 }] })
  const went = async (headers?: Record<string, string>) => { const n = product.provider.received.length; await (await send('both', { headers })).text(); return product.provider.received[n].path.startsWith('/local') ? 'local' : 'openai' }
  const alone = [], talks = []
  for (let i = 0; i < 40; i++) alone.push(await went())
  expect(new Set(alone).size).toBe(2)
  for (let i = 0; i < 12; i++) {
    const talk = { 'session-id': crypto.randomUUID() }, first = await went(talk)
    talks.push(first)
    for (let k = 0; k < 3; k++) expect(await went(talk)).toBe(first)
  }
  expect(new Set(talks).size).toBe(2)
  expect(product.ix('export')).toContain('"shares"')
  expect(product.api('PUT', '/aliases/both', { targets: [{ provider: 'openai', model: 'gpt-5.5', share: 0 }] })).rejects.toThrow('400')
}, 60_000)

test('Keys that do not last are fetched, renewed before they end, and never shown', async () => {
  let lasts = 12, mode: 'body' | 'header' | 'no' = 'body', given = 0
  const asked: { basic: string | null; form: Record<string, string> }[] = []
  const issuer = Bun.serve({
    port: 0, hostname: '127.0.0.1',
    async fetch(req) {
      const form = Object.fromEntries(new URLSearchParams(await req.text())), basic = req.headers.get('authorization')
      asked.push({ basic, form })
      const right = mode === 'body' ? form.client_secret === 'very-secret-words' : mode === 'header' && basic === `Basic ${btoa('gate:very-secret-words')}`
      return right ? Response.json({ access_token: `token-${++given}`, token_type: 'Bearer', expires_in: lasts }) : Response.json({ error: 'invalid_client', error_description: 'Nobody knows this client' }, { status: 401 })
    },
  })
  const grant = JSON.stringify({ token_url: `http://127.0.0.1:${issuer.port}/oauth/token?tenant=acme`, client_id: 'gate', client_secret: 'very-secret-words', scope: 'models.read' })
  try {
    const [account] = (await product.api<Provider[]>('GET', '/providers')).find(p => p.id === 'local')!.accounts
    const enter = (secret: string) => product.api('PATCH', `/providers/local/accounts/${account.id}`, { secret })
    const answers = async () => { for (const end = performance.now() + 15_000; ;) { const r = await send('local/grok-4.5'); await r.text(); if (r.status === 200) return; if (performance.now() > end) throw new Error(`Still ${r.status}`); await Bun.sleep(100) } }
    await enter(grant)
    await answers()
    expect(values('authorization')).toEqual([`Bearer token-${given}`])
    expect(asked[0].form).toEqual({ grant_type: 'client_credentials', client_id: 'gate', client_secret: 'very-secret-words', scope: 'models.read' })
    // Many requests share one key.
    const before = given
    for (let i = 0; i < 10; i++) await (await send('local/grok-4.5')).text()
    expect(given - before).toBeLessThanOrEqual(1)
    // A new one comes by itself, and no request fails meanwhile.
    const seen = new Set<string>()
    for (const end = performance.now() + 14_000; performance.now() < end; await Bun.sleep(150)) {
      const r = await send('local/grok-4.5')
      await r.text()
      expect(r.status).toBe(200)
      seen.add(values('authorization')[0])
    }
    expect(seen.size).toBeGreaterThan(1)
    expect((await product.api<Provider[]>('GET', '/providers')).find(p => p.id === 'local')!.accounts[0].tail).toBe('ords')
    expect(JSON.stringify(await product.api('GET', '/providers'))).not.toMatch(/very-secret|token-\d/)
    expect(product.ix('export')).not.toMatch(/very-secret|token-\d/)

    // Those who want the secret in the header get it there.
    mode = 'header'; lasts = 3600
    await enter(grant.replace('models.read', 'models.other'))
    await answers()
    expect(asked.at(-1)!.form.client_secret).toBeUndefined()

    // A key that the provider turns away is replaced.
    const old = given
    product.provider.refuse = { status: 401, type: 'invalid_request_error', message: 'expired' }
    await (await send('local/grok-4.5')).text()
    product.provider.refuse = undefined
    for (const end = performance.now() + 8000; given === old; await Bun.sleep(50)) if (performance.now() > end) throw new Error('No new key came')

    // Whoever gives the keys does not know us: `Test` says so.
    mode = 'no'
    const test = await product.api<{ ok: boolean; message: string }>('POST', '/providers/test', { id: 'local', account: { secret: grant.replace('"gate"', '"stranger"') } })
    expect(test.ok).toBe(false)
    expect(test.message).toContain('Nobody knows this client')
    expect(test.message).not.toContain('very-secret')
    expect(enter('{"token_url":"https://login.example.com"}')).rejects.toThrow('400')
    await enter('sk-provider')
    await answers()
    expect(values('authorization')).toEqual(['Bearer sk-provider'])
  } finally { await issuer.stop(true) }
}, 90_000)

test('One provider has a proxy, and nobody reads its password', async () => {
  const through: string[] = [], sockets = new Set<Socket>()
  const proxy = createServer(client => {
    sockets.add(client)
    client.on('error', () => {}).once('data', head => {
      const [line] = head.toString().split('\r\n'), to = line.split(' ')[1]
      if (!head.toString().includes(`Proxy-Authorization: Basic ${btoa('ann:s3cret')}`)) return client.end('HTTP/1.1 407 Who are you\r\n\r\n')
      through.push(to)
      const [host, port] = to.split(':'), server = connect(Number(port), host, () => { client.write('HTTP/1.1 200 OK\r\n\r\n'); client.pipe(server).pipe(client) }).on('error', () => client.destroy())
      sockets.add(server)
    })
  })
  await new Promise<void>(open => proxy.listen(0, '127.0.0.1', open))
  const { port } = proxy.address() as { port: number }, shown = `http://ann@127.0.0.1:${port}`
  try {
    const [account] = (await product.api<Provider[]>('GET', '/providers')).find(p => p.id === 'local')!.accounts
    // Without TLS the proxy reads the key, so the key is wanted again.
    expect((await change('local', { proxy: `http://ann:s3cret@127.0.0.1:${port}` })).accounts[0].state).toBe('needs_key')
    const saved = await change('local', { accounts: [{ id: account.id, secret: 'sk-provider' }], proxy: shown })
    expect([saved.proxy, saved.accounts[0].state]).toEqual([shown, 'ok'])
    through.length = 0
    expect((await send('local/grok-4.5')).status).toBe(200)
    expect((await send('openai/gpt-5.5')).status).toBe(200)
    expect(through).toEqual([`127.0.0.1:${product.provider.port}`])
    const audit = JSON.stringify(await product.api('GET', '/audit?limit=50'))
    expect(audit).toContain(shown)
    expect(audit).not.toContain('s3cret')
    expect(product.ix('export')).not.toContain('s3cret')

    await change('local', { proxy: `http://ann:wrong@127.0.0.1:${port}`, accounts: [{ id: account.id, secret: 'sk-provider' }] })
    const refused = await send('local/grok-4.5')
    expect(refused.status).toBe(502)
    expect(await refused.clone().text()).not.toContain(String(port))
    const tried = await product.api<{ ok: boolean; message: string }>('POST', '/providers/test', { id: 'local' })
    expect(tried.message).toContain(`the proxy 127.0.0.1:${port} wants another name or password`)
    expect(change('local', { proxy: 'ftp://x' })).rejects.toThrow('400')
    expect((await change('local', { proxy: null })).proxy).toBeNull()
  } finally { for (const s of sockets) s.destroy(); proxy.close() }
}, 60_000)
