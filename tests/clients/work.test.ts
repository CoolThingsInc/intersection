// A day of the real programs through the product: tools, streams and pictures in every format of ours, a helper, Ctrl-C
// in the middle of a stream, a conversation that has to be summed up, a request over a megabyte. Every request is
// compared, byte for byte, with what the provider got, and every answer with what the provider said.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Product } from './product'
import { GEMINI, GPT, GROK, HAIKU, OPUS, PROGRAMS, Seat } from './programs'
import type { Received } from './provider'
import { plain, realSettings, sweep, type Ran, type Running } from './sandbox'
import { OLD_OMP } from './versions'
import { read, type Message, type Talk } from './wire'

setDefaultTimeout(600_000)
const before = realSettings(), table: Record<string, Record<string, string>> = {}
let product: Product, seats: Record<string, Seat>

beforeAll(async () => {
  product = await Product.start()
  seats = await Seat.all(product)
  for (const { home, program } of Object.values(seats)) {
    writeFileSync(join(home, 'work/picture.png'), Buffer.from(PICTURE, 'base64'))
    // By itself it shortens a conversation without asking a model. omp ends its file without a line feed.
    if (program.command === 'omp') appendFileSync(join(home, '.omp/agent/config.yml'), '\ncompaction:\n  methodOrder: [soft]\n  keepRecentTokens: 1\n')
  }
})
afterAll(async () => {
  await product.stop()
  sweep()
  for (const [title, cases] of Object.entries(table)) {
    console.log(`\n${title}`)
    for (const [name, how] of Object.entries(cases)) console.log(`  ${name.padEnd(48)} ${how}`)
  }
  expect(realSettings()).toEqual(before)
})
/** Eight red points by eight. */
const PICTURE = 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC'

/** Which model a program is asked for, and at which address of ours. The formats are those of the models. */
type Road = { id: string; name: string; model: string; /** What follows the address of the gateway. */ at?: string }
const ROADS: Road[] = [
  { id: 'claude', name: 'Messages', model: OPUS }, { id: 'claude', name: 'Messages at the provider\'s own address', model: OPUS, at: '/anthropic' },
  { id: 'codex', name: 'Responses', model: GPT }, { id: 'codex', name: 'Responses at the provider\'s own address', model: GPT, at: '/openai' },
  ...['omp', 'opencode'].flatMap(id => [
    { id, name: 'Messages', model: OPUS }, { id, name: 'Responses', model: GPT }, { id, name: 'Chat', model: GROK },
    { id: `${id}Instead`, name: 'Messages', model: HAIKU }, { id: `${id}Instead`, name: 'Responses', model: GPT },
  ]),
  { id: 'opencode', name: 'Gemini', model: GEMINI },
]

type Exchange = { asked: Message; answered?: Message; got?: Received; talk: Talk }
type Work = { road: Road; ran: Ran; key: string; all: Exchange[]; /** The questions to a model. */ questions: Exchange[] }

/** Lets a program do something with a key of its own, so that its requests can be told from the others. */
async function work(road: Road, ask: string, more: Running & { model?: string; more?: string[]; picture?: string } = {}, interrupt?: (talks: () => Talk[]) => Promise<unknown>): Promise<Work> {
  const seat = seats[road.id], key = await product.newKey({ limits: [{ unit: 'nusd', amount: 1e12, period: 'day' }] }), secret = await product.secret(key)
  const talks = () => product.wire.talks.filter(({ asked }) => asked.some(({ bytes }) => bytes.includes(secret)))
  seat.settle({ secret, url: product.wire.url + (road.at ?? '') })
  const ran = await seat.ask(ask, { cwd: join(seat.home, 'work'), model: road.model, ...more, interrupt: interrupt?.(talks) })
  const all = talks().flatMap(talk => {
    const answered = read(talk.answered)
    return read(talk.asked).map((asked, i): Exchange => {
      const body = forwarded(asked.body)
      return { asked, answered: answered[i], got: product.provider.received.find(got => got.at >= asked.at && got.body.equals(body)), talk }
    })
  })
  return { road, ran, key, all, questions: all.filter(({ asked }) => asked.first.startsWith('POST')) }
}

/** On the common address a model has its provider in front, and that is cut off. */
const forwarded = (body: Buffer) => Buffer.from(body.toString('latin1').replace(/"model":"(anthropic|openai|local|google)\//, '"model":"'), 'latin1')

/** What the gateway takes out or writes anew. */
const NOT_FORWARDED = /^(authorization|x-api-key|x-goog-api-key|host|content-length|connection|transfer-encoding|accept-encoding|x-ix-.*)$/i
const header = ({ headers }: { headers: [string, string][] }, name: string) => headers.find(([key]) => key.toLowerCase() === name)?.[1]

/** Every request and every answer has passed unchanged, and the journal knows what each has used. */
async function faithful({ road, key, all, questions }: Work) {
  expect(questions.length).toBeGreaterThan(0)
  for (const { asked, answered, got } of questions) {
    if (!got || !answered) throw new Error(`never reached the provider: ${asked.first} ${asked.body.toString().slice(0, 300)}`)
    expect(got.headers.filter(([name]) => !NOT_FORWARDED.test(name))).toEqual(asked.headers.filter(([name]) => !NOT_FORWARDED.test(name)))
    expect(header(got, 'accept-encoding')).toBe('identity')
    expect(answered.body.toString()).toBe(got.answer)
    expect(header(answered, 'request-id')).toMatch(/^req_\d+$/)
  }
  const rows = await Promise.all(questions.map(({ answered }) => product.request(header(answered!, 'x-ix-request-id')!)))
  for (const [i, row] of rows.entries()) expect(row).toMatchObject({ status: 'ok', http_status: 200, key: { id: key }, tokens: questions[i].got!.used })
  // Codex looks for the repository while it is already asking, so its first question may come without one.
  expect([...new Set(rows.map(({ project }) => project?.id ?? (road.id === 'codex' ? 'support' : 'none')))]).toEqual(['support'])
  // An attempt with WebSocket is refused before anybody looks at the key, so it does not count as a request of it.
  expect((await product.requests(key)).length).toBe(all.filter(({ answered }) => !answered?.first.includes(' 426')).length)
}

const note = ({ id }: Road, name: string, text: string) => { (table[PROGRAMS[id].title] ??= {})[name] = text }
function finished({ ran: { exit, out, err } }: Work, word = 'pong') {
  if (exit !== 0 || !plain(out).includes(word)) throw new Error(`exit ${exit}\n${plain(out).slice(-1000)}\n${plain(err).slice(-1000)}`)
}
/** What each asks for when a conversation has grown too long. */
const COMPACTION = /summar|checkpoint|<template>/i
function lastWords({ asked }: Exchange) {
  const { messages, input }: { messages?: object[]; input?: object[] } = JSON.parse(asked.body.toString())
  return JSON.stringify((messages ?? input ?? []).at(-1))
}
/** Before version 19.1 omp took nothing but the names from our list, so a model that it did not know had no eyes. */
const blind = ({ id }: Road) => id === 'omp' && OLD_OMP

describe.concurrent('the work of a day', () => {
  const on = (road: Road, name: string, run: () => Promise<string>) => {
    const said = `${road.name}: ${name}`
    test(`${PROGRAMS[road.id].title}, ${said}`, () => seats[road.id].inTurn(async () => note(road, said, await run())))
  }

  for (const road of ROADS) {
    on(road, 'tools', async () => {
      const done = await work(road, 'SCENE tools')
      finished(done)
      await faithful(done)
      return `${done.questions.length} requests`
    })

    on(road, 'a stream', async () => {
      const done = await work(road, 'SCENE long 30')
      finished(done, 'word30')
      await faithful(done)
      const { got, talk } = done.questions.find(({ got }) => got!.said.length === 30)!
      // The words leave the provider one by one, and each has to be here long before the last one is said.
      const lag = got!.said.map((at, i) => talk.answered.find(({ bytes }) => new RegExp(`word${i + 1}\\b`).test(bytes.toString()))!.at - at)
      expect(Math.max(...lag)).toBeLessThan(500)
      return `${lag.toSorted((a, b) => a - b)[15].toFixed(2)} ms from provider to program for a word`
    })

    if (!blind(road)) on(road, 'a picture', async () => {
      const done = await work(road, 'SCENE picture', { picture: 'picture.png' })
      finished(done, 'pictures: 1')
      await faithful(done)
      return `${done.questions.length} requests`
    })
  }

  // Neither maker reads the other's format, and many providers read neither, so the gateway translates. Nothing can be compared byte for byte here, only what
  // comes of it.
  const turned: Road[] = [{ id: 'claude', name: 'Messages to a model that reads Responses', model: GPT }, { id: 'codex', name: 'Responses to a model that reads Messages', model: OPUS },
    { id: 'claude', name: 'Messages to a model that reads Chat', model: GROK }, { id: 'codex', name: 'Responses to a model that reads Chat', model: GROK }]
  for (const [i, road] of turned.entries()) for (const [name, scene, word, least] of [['tools', 'tools', 'pong', 3], ['a stream', 'long 30', 'word30', 1], ['a picture', 'picture', 'pictures: 1', 1], ['a helper', 'agent', 'pong', 3], ['a summary', `full ${70 + i}`, 'pong', 3]] as const) {
    on(road, name, async () => {
      const done = await work(road, `SCENE ${scene}`, scene === 'picture' && road.id === 'codex' ? { picture: 'picture.png' } : {})
      finished(done, word)
      const rows = await Promise.all((await product.requests(done.key)).filter(({ model }) => model).map(({ id }) => product.request(id)))
      expect(rows.length).toBeGreaterThanOrEqual(least)
      const [provider, model] = road.model.split('/')
      for (const row of rows) expect(row).toMatchObject({ status: 'ok', http_status: 200, provider, model, tokens: { output: 7 }, translated: { format: { openai: 'responses', anthropic: 'messages', local: 'chat' }[provider] } })
      return `${rows.length} requests`
    })
  }

  // The rest does not depend on the format, so once for every program is enough.
  for (const [id, { protocol, command }] of Object.entries(PROGRAMS)) if (!id.endsWith('Instead')) {
    const road = ROADS.find(road => road.id === id)!, messages = protocol === 'messages'

    on(road, 'a helper', async () => {
      const done = await work(road, 'SCENE agent')
      finished(done)
      expect(done.questions.some(({ asked }) => asked.body.includes('SCENE plain. Say one word.') && !asked.body.includes('SCENE agent'))).toBe(true)
      await faithful(done)
      return `${done.questions.length} requests`
    })

    on(road, 'Ctrl-C', async () => {
      const seen = async (talks: () => Talk[]) => { while (!talks().some(({ answered }) => answered.some(({ bytes }) => bytes.includes('word5 ')))) await Bun.sleep(10) }
      const done = await work(road, 'SCENE long 600', {}, seen), { got, talk } = done.questions.find(({ got }) => got && got.said.length > 4)!
      // Nobody pays for words that nobody hears.
      const late = got!.left! - talk.left!
      expect(late).toBeLessThan(1000)

      const rows = async () => {
        const rows = await product.requests(done.key)
        return rows.some(({ status }) => status === 'running') ? undefined : rows
      }
      let ended = await rows()
      while (!ended) ended = await rows()
      const cancelled = await Promise.all(ended.filter(({ status }) => status !== 'ok').map(({ id }) => product.request(id)))
      expect(cancelled.length).toBeGreaterThan(0)
      // Anthropic names the input at once and OpenAI everything at the end. What is missing is estimated for the limit.
      // OpenCode asks a small model of any maker for a title at the same time, and that one says other numbers.
      const asked = cancelled.filter(({ model }) => road.model.endsWith(`/${model}`))
      expect(asked.length).toBeGreaterThan(0)
      for (const row of asked) expect(row).toMatchObject({ status: 'cancelled', reason: 'client_left', price: { estimated: true }, tokens: messages ? { input: 10, output: 1 } : null })
      const known = ended.reduce((sum, { cost_nusd }) => sum + (cost_nusd ?? 0), 0)
      // The sums of limits are written once a second.
      let used = 0
      for (const until = performance.now() + 2000; used <= known && performance.now() < until; await Bun.sleep(50)) used = (await product.key(done.key)).limits[0].used
      expect(used).toBeGreaterThan(known)
      return `exit ${done.ran.exit}, provider let go after ${late.toFixed(1)} ms, ${cancelled.length} cancelled, $${known / 1e9} known, $${used / 1e9} counted in the limit`
    })

    on(road, 'a summary', async () => {
      const done = await work(road, `SCENE full ${id.length}`, command === 'omp' ? { model: HAIKU, more: ['Go on.'] } : {})
      finished(done)
      expect(done.questions.some(exchange => COMPACTION.test(lastWords(exchange)))).toBe(true)
      await faithful(done)
      return `${done.questions.length} requests`
    })

    on(road, 'over a megabyte', async () => {
      const input = 'Кавычка " и \\ черта, 😀 и строка\n'.repeat(30_000), done = await work(road, 'SCENE plain', { input })
      finished(done)
      const largest = Math.max(...done.questions.map(({ asked }) => asked.body.length))
      expect(largest).toBeGreaterThan(1 << 20)
      await faithful(done)
      return `${(largest / (1 << 20)).toFixed(1)} MB`
    })
  }
})
