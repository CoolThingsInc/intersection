// Claude and Gemini at Vertex AI with a service account. The pretend Google checks the signature of the account, and takes
// only requests of the shape that Anthropic's own library for Vertex AI makes.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { createPublicKey, generateKeyPairSync, verify } from 'node:crypto'
import type { Provider, RequestDetail } from '../../console/src/api/types'
import { Plain } from './plain'

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } })
type Call = { path: string; query: string; headers: Headers; body: Record<string, any> }
const calls: Call[] = [], AT = '/v1/projects/acme/locations/us'
let given = 0, denied = false, gateway: Plain
const claims = (jwt: string) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString())
const events = (list: object[]) => new Response(list.map(e => `event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } })
const google = Bun.serve({
  port: 0, hostname: '127.0.0.1',
  async fetch(req) {
    const url = new URL(req.url), text = await req.text()
    const token = () => Response.json({ access_token: `ya29.${++given}`, expires_in: 3599, token_type: 'Bearer' })
    if (url.pathname === '/token') {
      const form = new URLSearchParams(text), jwt = form.get('assertion')!, [head, body, signature] = jwt.split('.'), said = claims(jwt)
      const right = form.get('grant_type') === 'urn:ietf:params:oauth:grant-type:jwt-bearer' && said.iss === 'gate@acme.example' && said.exp - said.iat === 3600 && Math.abs(said.iat - Date.now() / 1000) < 60
        && verify('RSA-SHA256', Buffer.from(`${head}.${body}`), createPublicKey(publicKey), Buffer.from(signature, 'base64url'))
      return right ? token() : Response.json({ error: 'invalid_grant', error_description: 'Invalid JWT Signature.' }, { status: 400 })
    }
    if (url.pathname === '/computeMetadata/v1/instance/service-accounts/default/token') return req.headers.get('metadata-flavor') === 'Google' ? token() : new Response(null, { status: 403 })
    const body = JSON.parse(text || '{}'), wrong = (why: string, status = 400) => Response.json({ error: { code: status, message: why, status: 'INVALID_ARGUMENT' } }, { status })
    calls.push({ path: url.pathname, query: url.search, headers: req.headers, body })
    if (req.headers.get('authorization') !== `Bearer ya29.${given}`) return wrong('Request had invalid authentication credentials.', 401)
    if (denied) return Response.json({ error: { code: 403, message: `Permission 'aiplatform.endpoints.predict' denied on resource '//aiplatform.googleapis.com${url.pathname}' (or it may not exist).`, status: 'PERMISSION_DENIED' } }, { status: 403 })
    if (!url.pathname.startsWith(`${AT}/`)) return new Response('<html>404</html>', { status: 404 })
    const call = url.pathname.slice(AT.length)
    const claude = /^\/publishers\/anthropic\/models\/(claude-[\w-]+):(rawPredict|streamRawPredict)$/.exec(call)
    if (claude) {
      if ('model' in body) return wrong('model: Extra inputs are not permitted')
      if (!body.anthropic_version) return wrong('anthropic_version: Field required')
      if (!!body.stream !== (claude[2] === 'streamRawPredict')) return wrong('stream does not fit the address')
      const message = { id: 'msg_1', type: 'message', role: 'assistant', model: claude[1], content: [{ type: 'text', text: 'pong' }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 100 } }
      return !body.stream ? Response.json(message) : events([
        { type: 'message_start', message: { ...message, content: [], stop_reason: null, usage: { input_tokens: 1000, output_tokens: 1 } } },
        { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'pong' } }, { type: 'content_block_stop', index: 0 },
        { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 100 } }, { type: 'message_stop' },
      ])
    }
    if (call === '/publishers/anthropic/models/count-tokens:rawPredict') return body.model && body.anthropic_version ? Response.json({ input_tokens: 7 }) : wrong('model: Field required')
    if (/^\/publishers\/google\/models\/gemini-[\w.-]+:generateContent$/.test(call)) return Response.json({ candidates: [{ content: { role: 'model', parts: [{ text: 'pong' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 100, totalTokenCount: 1100 } })
    if (call === '/endpoints/openapi/chat/completions') return /^google\/gemini-/.test(body.model) ? Response.json({ id: 'c', object: 'chat.completion', created: 1, model: body.model, choices: [{ index: 0, message: { role: 'assistant', content: 'pong' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1000, completion_tokens: 100, total_tokens: 1100 } }) : wrong('Malformed publisher model')
    return new Response('<html>404</html>', { status: 404 })
  },
})
const file = (more: object = {}) => JSON.stringify({ type: 'service_account', project_id: 'acme', private_key_id: 'abcdef0123456789', private_key: privateKey, client_email: 'gate@acme.example', token_uri: `http://127.0.0.1:${google.port}/token`, universe_domain: 'googleapis.com', ...more }, null, 2)
const address = `http://127.0.0.1:${google.port}${AT}`
beforeAll(async () => {
  gateway = await Plain.start({ GCE_METADATA_HOST: `127.0.0.1:${google.port}` })
  await gateway.api('POST', '/providers', { name: 'Vertex AI', preset: 'vertex', address, account: { name: 'Main', secret: file() } })
  for (const end = performance.now() + 15_000; (await gateway.send('/v1/messages', { model: 'vertex-ai/claude-haiku-5-5', max_tokens: 9, messages: [] })).status !== 200; await Bun.sleep(100)) if (performance.now() > end) throw new Error('It never answered')
}, 60_000)
afterAll(async () => { await gateway.stop(); await google.stop(true) })

const hi = [{ role: 'user', content: 'Hi' }], last = () => calls.at(-1)!
const cost = async (reply: Response) => {
  await reply.body?.cancel().catch(() => {})
  for (const end = performance.now() + 5000; ; await Bun.sleep(50)) {
    const r = await gateway.api<RequestDetail>('GET', `/requests/${reply.headers.get('x-ix-request-id')}`).catch(() => undefined)
    if (r && r.status !== 'running') return r.cost_nusd
    if (performance.now() > end) throw new Error('It was never written down')
  }
}

test('Claude is asked as its own library asks, and costs what Google Cloud charges in that place', async () => {
  const whole = await gateway.send('/v1/messages?beta=true', { model: 'vertex-ai/claude-opus-5-6', max_tokens: 9, messages: hi }, { 'anthropic-version': '2023-06-01', 'anthropic-beta': 'x-1' })
  expect((await whole.clone().json()).content[0].text).toBe('pong')
  expect(last().path).toEndWith('/models/claude-opus-5-6:rawPredict')
  expect(last().body).toEqual({ max_tokens: 9, messages: hi, anthropic_version: 'vertex-2023-10-16' })
  expect([last().headers.get('anthropic-version'), last().headers.get('anthropic-beta'), last().query]).toEqual([null, 'x-1', ''])
  // 1000 at 4 dollars and 100 at 20 for a million, and a tenth more outside of `global`.
  expect(await cost(whole)).toBe(6_600_000)
  const stream = await gateway.send('/v1/messages', { model: 'vertex-ai/claude-opus-5-6', max_tokens: 9, stream: true, messages: hi }, { 'anthropic-version': '2026-10-21' })
  expect(await stream.clone().text()).toContain('message_stop')
  expect([last().path.split(':')[1], last().body.anthropic_version, last().body.stream]).toEqual(['streamRawPredict', '2026-10-21', true])
  expect(await cost(stream)).toBe(6_600_000)
  const count = await gateway.send('/v1/messages/count_tokens', { model: 'vertex-ai/claude-opus-5-6', messages: hi })
  expect([await count.json(), last().body.model]).toEqual([{ input_tokens: 7 }, 'claude-opus-5-6'])
}, 30_000)

test('Gemini answers in both of its formats, and a program of another format is translated for', async () => {
  const own = await gateway.send('/vertex-ai/v1beta/models/gemini-3.5-flash:generateContent', { contents: [{ role: 'user', parts: [{ text: 'Hi' }] }] })
  expect([own.status, last().path]).toEqual([200, `${AT}/publishers/google/models/gemini-3.5-flash:generateContent`])
  const chat = await gateway.send('/v1/chat/completions', { model: 'vertex-ai/gemini-3.5-flash', messages: hi })
  expect([chat.status, last().body.model]).toEqual([200, 'google/gemini-3.5-flash'])
  // Claude Code with Gemini, and Codex with Claude.
  const code = await gateway.send('/v1/messages', { model: 'vertex-ai/gemini-3.5-flash', max_tokens: 9, messages: hi })
  expect([(await code.json()).content[0].text, last().path, last().body.model]).toEqual(['pong', `${AT}/endpoints/openapi/chat/completions`, 'google/gemini-3.5-flash'])
  const codex = await gateway.send('/v1/responses', { model: 'vertex-ai/claude-opus-5-6', input: 'Hi' })
  expect([codex.status, last().path.split('/').at(-1), 'model' in last().body, last().body.anthropic_version]).toEqual([200, 'claude-opus-5-6:rawPredict', false, 'vertex-2023-10-16'])
  // Nobody translates from Chat. The gateway says so itself, and names what works.
  const before = calls.length, old = await gateway.send('/v1/chat/completions', { model: 'vertex-ai/claude-opus-5-6', messages: hi })
  expect([old.status, calls.length]).toEqual([404, before])
  expect(await old.text()).toContain('/vertex-ai/v1/messages')
}, 30_000)

test('Test names what is missing, the machine can stand in for a file, and nothing secret is shown', async () => {
  const tried = (secret: string, at = address) => gateway.api<{ ok: boolean; message: string }>('POST', '/providers/test', { name: 'Vertex AI', preset: 'vertex', address: at, account: { secret }, answer: true })
  expect(await tried(file())).toMatchObject({ ok: true, message: null })
  denied = true
  expect((await tried(file())).message).toContain("Permission 'aiplatform.endpoints.predict' denied")
  denied = false
  const other = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } }).privateKey
  expect((await tried(file({ private_key: other }))).message).toContain('Invalid JWT Signature')
  expect((await tried(file({ private_key: '-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----\n' }))).message).toContain('no RSA key')
  expect((await tried('{"type":"authorized_user"}')).message).toContain('authorized_user')
  expect(await tried('{"cloud":"google"}')).toMatchObject({ ok: true })
  expect(tried(file(), 'https://aiplatform.googleapis.com')).rejects.toThrow('names the project and the place')
  const all = JSON.stringify(await gateway.api<Provider[]>('GET', '/providers'))
  expect(all).not.toMatch(/PRIVATE KEY|ya29/)
  expect(all).toContain('"tail":"6789"')
}, 30_000)
