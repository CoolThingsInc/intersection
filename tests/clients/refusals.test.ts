// The real Claude Code, Codex, omp and OpenCode, set up by our own script in a throwaway home and then refused by the
// product for every reason that a person can meet. Each has to show our words and the link. What they show is printed at
// the end. `LONG=1` adds the provider that says nothing for 15 minutes.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { connect, type Socket } from 'node:net'
import { Product, type NewKey } from './product'
import { ASK, OPUS, PROGRAMS, Seat, shown, type Place, type Protocol } from './programs'
import { plain, realSettings, sweep, type Running } from './sandbox'
import { OLD_OMP } from './versions'
import { read } from './wire'

setDefaultTimeout(1_200_000)
const before = realSettings(), table: Record<string, Record<string, string>> = {}
let product: Product, seats: Record<string, Seat>

/** Names that the programs know. This installation serves none of them, or something else under them. */
const NAMES = {
  unknown: { messages: 'anthropic/claude-haiku-4-5', responses: 'openai/gpt-5.4' },
  empty: { messages: 'anthropic/claude-fable-5', responses: 'openai/gpt-5.3' },
  dead: { messages: 'anthropic/claude-fable-5-1', responses: 'openai/gpt-5.2' },
  unpriced: { messages: 'anthropic/claude-sonnet-5-5', responses: 'openai/gpt-5.4-mini' },
}
/** Under our own name omp and OpenCode ask only for what our list has, so these cannot come about. */
const UNLISTED = ['model_not_found', 'model_unpriced', 'provider_not_configured', 'provider_unreachable']
/** omp asks for the list first, and at an address that refuses it there is no model to ask. */
const NO_LIST = ['path_not_found', 'provider_blocked']
/** omp 18 keeps no list, so when a key is refused it only says that there is no such model. And what may pass it repeats for
    minutes without a word. */
const BEFORE_19: Record<string, string[]> = {
  omp: ['key_required', 'key_not_found', 'key_inactive', 'key_expired', 'owner_suspended', 'owner_blocked', 'project_expired', 'project_not_found', 'model_blocked', 'busy'],
  ompInstead: ['provider_not_configured', 'provider_unreachable', 'busy'],
}
const cannot = (id: string, reason: string) => reason === 'ambiguous_key' && id !== 'claude' || OLD_OMP && !!BEFORE_19[id]?.includes(reason)
  || ['omp', 'opencode'].includes(id) && UNLISTED.includes(reason) || id === 'omp' && NO_LIST.includes(reason)
const PROVIDER: Record<Protocol, string> = { messages: 'anthropic', responses: 'openai' }
const OTHER: Record<Protocol, string> = { messages: 'openai', responses: 'anthropic' }
/** Keys whose owners are about to lose their access, for each program. */
const suspended: Record<string, string> = {}, blocked: Record<string, string> = {}, ended: Record<string, string> = {}

beforeAll(async () => {
  product = await Product.start()
  seats = await Seat.all(product)
  await product.api('POST', '/projects', { name: 'Pilot', id: 'pilot' })
  const { id: bob } = await product.person('bob@example.com')
  for (const id in PROGRAMS) {
    suspended[id] = await product.secret(await product.newKey({ owner: { kind: 'person', id: bob } }))
    blocked[id] = await product.secret(await product.newKey({ owner: { kind: 'project', id: 'search' } }))
    ended[id] = await product.secret(await product.newKey({ owner: { kind: 'project', id: 'pilot' } }))
  }
  // A person has had the list before something goes wrong, and omp keeps it.
  seats.omp.settle({ secret: await secret(), url: product.wire.url })
  await seats.omp.ask(ASK)
  await product.api('PATCH', `/people/${bob}`, { active: false })
  await product.api('PATCH', '/projects/search', { blocked: true })
  await product.api('PATCH', '/projects/pilot', { expires_at: new Date(Date.now() - 1000).toISOString() })

  const both = { formats: ['messages', 'responses'], prices: 'anthropic' }
  await product.api('POST', '/providers', { name: 'Empty', address: product.provider.url, ...both })
  // Nobody listens there.
  await product.api('POST', '/providers', { name: 'Dead', address: 'http://127.0.0.1:18219', account: { name: 'Main', secret: 'x' }, ...both })
  for (const protocol of ['messages', 'responses'] as const) {
    for (const [name, provider] of [[NAMES.empty, 'empty'], [NAMES.dead, 'dead'], [NAMES.unpriced, PROVIDER[protocol]]] as const) {
      await product.api('PUT', `/aliases/${name[protocol].split('/')[1]}`, { targets: [{ provider, model: 'brand-new' }] })
    }
  }
})
afterAll(async () => {
  await product.stop()
  sweep()
  for (const [title, reasons] of Object.entries(table)) {
    console.log(`\n${title}`)
    for (const [reason, how] of Object.entries(reasons)) console.log(`  ${reason.padEnd(24)} ${how}`)
  }
  expect(realSettings()).toEqual(before)
})

/** What is put into the settings of a program, and what else is different when it is started. */
type Case = Partial<Place> & Running & { ask?: string; model?: string; more?: string[] }
const secret = async (rules?: NewKey) => product.secret(await product.newKey(rules))
async function changed(body: object) {
  const id = await product.newKey(), secret = await product.secret(id)
  await product.api('PATCH', `/keys/${id}`, body)
  return { secret }
}

/** How each reason comes about. */
const WAYS: Record<string, (protocol: Protocol, id: string) => Case | Promise<Case>> = {
  path_not_found: () => ({ url: `${product.wire.url}/opnai` }),
  // Each program has a wrong key of its own: they ask at the same time, and requests are told apart by the key.
  key_required: (_, id) => ({ secret: `somebody-elses-key-of-${id}` }),
  // Only Claude Code has two places for a key.
  ambiguous_key: async () => ({ env: { ANTHROPIC_API_KEY: await secret() } }),
  key_not_found: (_, id) => ({ secret: `sk-ix-${id.padEnd(43, '0')}` }),
  key_inactive: () => changed({ enabled: false }),
  key_expired: () => changed({ expires_at: new Date(Date.now() - 1000).toISOString() }),
  owner_suspended: (_, id) => ({ secret: suspended[id] }),
  owner_blocked: (_, id) => ({ secret: blocked[id] }),
  project_expired: (_, id) => ({ secret: ended[id] }),
  // Codex has no file of a repository to take a project from.
  project_not_found: (_, id) => ({ project: 'acmee', more: id === 'codex' ? ['-c', 'model_providers.acme.http_headers={"x-ix-project"="acmee"}'] : [] }),
  provider_blocked: async protocol => ({ secret: await secret({ providers: [{ id: OTHER[protocol], accounts: null }] }), url: `${product.wire.url}/${PROVIDER[protocol]}` }),
  body_too_large: async () => {
    const mine = await secret()
    product.wire.announced.set(mine, 65 * 1024 * 1024)
    return { secret: mine }
  },
  model_not_found: protocol => ({ model: NAMES.unknown[protocol] }),
  model_blocked: async protocol => ({ secret: await secret({ models: [`${PROVIDER[protocol]}/*-small`] }) }),
  model_unpriced: async protocol => ({ secret: await secret({ limits: [{ unit: 'nusd', amount: 1e9, period: 'day' }] }), model: NAMES.unpriced[protocol] }),
  budget_exceeded: async () => {
    const mine = await secret({ limits: [{ unit: 'nusd', amount: 1, period: 'day' }] }), body = JSON.stringify({ model: OPUS, max_tokens: 1, messages: [{ role: 'user', content: ASK }] })
    // What an answer has cost is known a moment after it.
    while ((await fetch(`${product.url}/v1/messages`, { method: 'POST', headers: { 'x-api-key': mine }, body })).ok) await Bun.sleep(20)
    return { secret: mine }
  },
  // This one runs out in the middle of the work: the first answer asks for a command.
  token_limited: async () => ({ secret: await secret({ limits: [{ unit: 'tokens', amount: 1, period: 'hour' }] }), ask: 'SCENE tools' }),
  provider_not_configured: protocol => ({ model: NAMES.empty[protocol] }),
  provider_unreachable: protocol => ({ model: NAMES.dead[protocol] }),
}
/** Programs are right to try again. */
const MAY_PASS = ['busy', 'provider_busy', 'provider_unreachable', 'provider_timeout']

describe.concurrent('every refusal is shown with its reason and link', () => {
  for (const [id, { title, protocol }] of Object.entries(PROGRAMS)) {
    for (const [reason, way] of Object.entries(WAYS)) {
      if (!cannot(id, reason)) test(`${title}: ${reason}`, () => seats[id].inTurn(async () => refusal(id, reason, await way(protocol, id))))
    }
  }

  test('Codex goes on without WebSocket', () => seats.codex.inTurn(async () => {
    const mine = await secret()
    seats.codex.settle({ secret: mine, url: product.wire.url })
    const { out, exit } = await seats.codex.ask(ASK, { more: ['-c', 'model_providers.acme.supports_websockets=true'] })
    expect([exit, out.trim()]).toEqual([0, 'pong'])
    expect(product.wire.asked.some(({ headers }) => headers.some(([, value]) => value === 'websocket') && headers.some(([, value]) => value.endsWith(mine)))).toBe(true)
  }))
})

test('every program says that there is no place', async () => {
  // One key gets no more than a quarter of all places, and here silent requests have taken them.
  const mine = await secret(), body = JSON.stringify({ model: OPUS, max_tokens: 1, messages: [{ role: 'user', content: 'SCENE silent' }] })
  const head = `POST /v1/messages HTTP/1.1\r\nhost: ix\r\nx-api-key: ${mine}\r\ncontent-type: application/json\r\ncontent-length: ${body.length}\r\n\r\n`
  const from = product.provider.received.length, waiting: Socket[] = []
  let refused = 0
  // In small portions: a provider's door is narrower than ours, and the journal keeps sixty refusals of a key a minute.
  while (!refused) {
    for (let i = 0; i < 8; i++) {
      const socket = connect(Number(new URL(product.url).port), '127.0.0.1')
      socket.on('error', () => {}).on('data', () => { refused++ })
      socket.write(head + body)
      waiting.push(socket)
    }
    while (product.provider.received.length - from + refused < waiting.length) await Bun.sleep(1)
  }
  // One after the other, because they share the key.
  for (const id in PROGRAMS) if (!cannot(id, 'busy')) await refusal(id, 'busy', { secret: mine })
  for (const socket of waiting) socket.destroy()
})

/** What they show of `rate_limited` is not in the table above: none of them ends with it. */
describe.concurrent('every program waits for the next minute and goes on', () => {
  for (const id of ['claude', 'codex', 'omp', 'opencode']) test(PROGRAMS[id].title, () => seats[id].inTurn(async () => {
    // Two commands and a word are three questions, and OpenCode asks for a name beside them.
    const mine = await secret({ limits: [{ unit: 'requests', amount: 2, period: 'minute' }] }), from = product.wire.talks.length
    seats[id].settle({ secret: mine, url: product.wire.url })
    const ran = await seats[id].ask('SCENE tools', { limit: 240_000 })
    expect([ran.exit, plain(ran.out).includes('pong')]).toEqual([0, true])
    const answers = product.wire.talks.slice(from).filter(({ asked }) => asked.some(({ bytes }) => bytes.includes(mine))).flatMap(({ answered }) => read(answered))
    const refused = answers.filter(({ first }) => first.includes(' 429 '))
    expect(refused.length).toBeGreaterThan(0)
    for (const { headers } of refused) {
      const field = Object.fromEntries(headers)
      expect(field['x-ix-reason']).toBe('rate_limited')
      expect(Number(field['retry-after'])).toBeWithin(1, 61)
    }
  }))
})

test.skipIf(!process.env.LONG)('Claude Code and OpenCode can wait as long as the provider may think', async () => {
  // Left to themselves they give up earlier than the gateway. Codex and omp are not here: they ask again without a word,
  // and every time takes a quarter of an hour.
  const ms = '1200000', PATIENT: Record<string, Case> = {
    claude: { env: { API_TIMEOUT_MS: ms, CLAUDE_STREAM_FIRST_BYTE_TIMEOUT_MS: ms, CLAUDE_STREAM_IDLE_TIMEOUT_MS: ms, CLAUDE_CODE_MAX_RETRIES: '0' } },
    opencodeInstead: { env: { OPENCODE_CONFIG_CONTENT: JSON.stringify({ provider: { anthropic: { options: { timeout: false, headerTimeout: false, chunkTimeout: Number(ms) } } } }) } },
  }
  await Promise.all(Object.entries(PATIENT).map(async ([id, patient]) => refusal(id, 'provider_timeout', { ...patient, secret: await secret(), ask: 'SCENE silent', limit: 1_100_000 })))
})

async function refusal(id: string, reason: string, { secret: mine, url = product.wire.url, project, ask = ASK, ...started }: Case) {
  const seat = seats[id], { title, hides = [], most } = seat.program, passing = MAY_PASS.includes(reason), from = product.wire.talks.length
  mine ??= await secret()
  seat.settle({ secret: mine, url, project })
  const ran = await seat.ask(ask, {
    // Only there it has a project.
    ...started, cwd: project ? `${seat.home}/work` : undefined,
    // omp and OpenCode go on for minutes with a refusal that may pass, but they show it at once.
    until: passing && ['omp', 'opencode'].includes(seat.program.command) ? new RegExp(`reason=${reason}`) : undefined,
  })
  const talks = product.wire.talks.slice(from).filter(({ asked }) => asked.some(({ bytes }) => bytes.includes(mine)))
  const count = talks.flatMap(({ asked }) => read(asked)).filter(({ first }) => first.startsWith('POST')).length
  const refused = talks.flatMap(({ answered }) => read(answered)).filter(({ headers }) => headers.some(([name, value]) => name === 'x-ix-reason' && value === reason))
  const messages = refused.map(({ body }) => (JSON.parse(body.toString()) as { error: { message: string } }).error.message)
  // A list can be refused too, in other words when they name its path. A person has to see one of the two.
  const message = messages.find(message => plain(ran.out + ran.err).includes(message)) ?? messages[0]
  expect(message).toMatch(new RegExp(` https?://\\S+/#requests/ixr_\\w+\\?reason=${reason}$`))
  // Word for word the same, but for the number of the request.
  const text = new RegExp(message.replace(/[^\w ]/g, '\\$&').replace(/ixr_\w+/, '(ixr_\\w+)')), { found, line } = shown(ran, text)
  ;(table[title] ??= {})[reason] = `${line}, ${count}${ran.exit === null ? '+' : ''} requests`

  // Our script takes 0 for a tool that works.
  expect(ran.exit).not.toBe(0)
  expect(found).toBe(!hides.includes(reason))
  // The link leads to this very request.
  if (found) expect(await product.request(text.exec(plain(ran.out + ran.err))![1])).toMatchObject({ reason, status: 'failed' })
  expect(count).toBeGreaterThan(0)
  // In the middle of the work one more has been answered before.
  if (!passing) expect(count).toBeLessThanOrEqual(ask === ASK ? most : most + 1)
}
