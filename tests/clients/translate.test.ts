// One name stands for two models whose makers read different formats. Whoever answers, the client hears its own format,
// and a provider that reads it gets the client's own bytes, whatever was tried before.
import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test'
import type { RequestDetail } from '../../console/src/api/types'
import { Product } from './product'

const GPT = { provider: 'openai', model: 'gpt-5.5' }, CLAUDE = { provider: 'anthropic', model: 'claude-opus-5-6' }
/** Spaces and a letter that a translation and back would write otherwise. */
const body = (model: string, more = '') => `{ "model" : "${model}",\t"max_tokens":  100, ${more}"messages":[ {"role":"user","content":"SCENE plain \\u041f"} ] }`
let product: Product, secret: string

beforeAll(async () => {
  product = await Product.start()
  secret = await product.secret(await product.newKey())
  await product.api('PUT', '/aliases/gpt-first', { targets: [GPT, CLAUDE] })
  await product.api('PUT', '/aliases/claude-first', { targets: [CLAUDE, GPT] })
}, 120_000)
beforeEach(() => { product.provider.received.length = 0; product.provider.refuse = undefined })
afterAll(() => product.stop())

async function ask(sent: string) {
  const reply = await fetch(`${product.url}/v1/messages`, { method: 'POST', headers: { 'x-api-key': secret, 'content-type': 'application/json', 'anthropic-version': '2023-06-01' }, body: sent })
  const said = await reply.json() as { type: string; content: { type: string; text: string }[] }, id = reply.headers.get('x-ix-request-id')!
  await product.request(id)
  return { status: reply.status, said, asked: product.provider.received.map(({ path, body }) => ({ path, body: body.toString() })), card: await product.api<RequestDetail>('GET', `/requests/${id}`) }
}

test('a provider that reads the format gets the own bytes of the client after another one has failed', async () => {
  product.provider.refuse = { at: '/v1/responses', status: 529, type: 'overloaded_error', message: 'Overloaded' }
  const { status, said, asked, card } = await ask(body('gpt-first'))
  expect([status, said.type, said.content[0].text]).toEqual([200, 'message', 'pong'])
  // OpenAI has two accounts.
  expect(asked.map(({ path }) => path)).toEqual(['/v1/responses', '/v1/responses', '/v1/messages'])
  expect(JSON.parse(asked[0].body)).toMatchObject({ model: 'gpt-5.5', max_output_tokens: 100, input: [{ role: 'user' }] })
  expect(asked[2].body).toBe(body('claude-opus-5-6'))
  expect([card.attempts.map(({ provider }) => provider), card.translated]).toEqual([['openai', 'openai', 'anthropic'], null])
})

test('a provider of another format takes over, and the client does not notice', async () => {
  product.provider.refuse = { at: '/v1/messages', status: 529, type: 'overloaded_error', message: 'Overloaded' }
  const { status, said, asked, card } = await ask(body('claude-first'))
  expect([status, said.type, said.content[0].text]).toEqual([200, 'message', 'pong'])
  expect(asked[0].body).toBe(body('claude-opus-5-6'))
  expect(asked[1].path).toBe('/v1/responses')
  expect(card.translated).toEqual({ format: 'responses', dropped: [] })
})

test('what cannot be translated goes to the one who reads it as it is', async () => {
  const { status, asked, card } = await ask(body('gpt-first', '"stop_sequences":["END"], '))
  expect([status, asked.map(({ path }) => path)]).toEqual([200, ['/v1/messages']])
  expect(asked[0].body).toBe(body('claude-opus-5-6', '"stop_sequences":["END"], '))
  expect(card.attempts.map(({ provider, reason }) => [provider, reason])).toEqual([['openai', 'format_unsupported'], ['anthropic', null]])
})

test('a conversation goes on with the maker of another model, without the thoughts of the first', async () => {
  const thought = (seal: string) => `{"type":"reasoning","id":"rs_1","summary":[],"encrypted_content":"${seal}"}`
  const talk = (...items: string[]) => `{"model":"openai/gpt-5.5", "input":[${[...items, '{"role":"user","content":"SCENE plain"}'].join(',')}] }`
  const send = async (sent: string) => {
    product.provider.received.length = 0
    const reply = await fetch(`${product.url}/v1/responses`, { method: 'POST', headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' }, body: sent })
    expect(reply.status).toBe(200)
    return product.provider.received[0].body.toString().replace('"gpt-5.5"', '"openai/gpt-5.5"')
  }
  expect(await send(talk(thought('ix1.signed.Eq'), thought('gAAA')))).toBe(talk(thought('gAAA')))
  expect(await send(talk(thought('gAAA')))).toBe(talk(thought('gAAA')))
})
