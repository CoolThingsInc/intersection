// Speech, transcription and reranking through a gateway as it runs on a server. The pretend providers take what the real ones
// take and answer in their words, also where those say nothing about usage.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { join } from 'node:path'
import type { RequestDetail } from '../../console/src/api/types'
import { Plain } from './plain'

const tone = (name: string) => Bun.file(join(import.meta.dir, '../vectors/sound', `tone-${name}`)).bytes()
type Call = { path: string; type: string; json?: any; form?: FormData }
const calls: Call[] = []
const events = (list: object[]) => new Response(list.map(e => `data: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } })
const SOUND = crypto.getRandomValues(new Uint8Array(60_000))
let gateway: Plain
const maker = Bun.serve({
  port: 0, hostname: '127.0.0.1',
  async fetch(req) {
    const path = new URL(req.url).pathname, type = req.headers.get('content-type') ?? ''
    if (req.method === 'GET') return Response.json({ data: ['tts-1', 'gpt-4o-mini-tts', 'whisper-1', 'gpt-4o-transcribe', 'whisper-large-v3', 'rerank-v5.0-pro', 'gpt-6-luna'].map(id => ({ id, object: 'model' })) })
    if (path.endsWith('/audio/transcriptions') || path.endsWith('/audio/translations')) {
      const form = await req.formData(), model = form.get('model'), how = form.get('response_format') ?? 'json'
      calls.push({ path, type, form })
      if (!(form.get('file') instanceof File)) return Response.json({ error: { message: 'file is required', type: 'invalid_request_error' } }, { status: 400 })
      if (how === 'srt') return new Response('1\n00:00:00,000 --> 00:00:03,000\npong\n', { headers: { 'content-type': 'text/plain; charset=utf-8' } })
      if (path.startsWith('/groq')) return Response.json({ text: 'pong', x_groq: { id: 'req_1' } })
      if (model === 'whisper-1') return Response.json({ text: 'pong', usage: { type: 'duration', seconds: 4 } })
      const usage = { type: 'tokens', input_tokens: 45, input_token_details: { text_tokens: 5, audio_tokens: 40 }, output_tokens: 2, total_tokens: 47 }
      return form.get('stream') === 'true' ? events([{ type: 'transcript.text.delta', delta: 'pong' }, { type: 'transcript.text.done', text: 'pong', usage }]) : Response.json({ text: 'pong', usage })
    }
    const json = await req.json()
    calls.push({ path, type, json })
    if (path.endsWith('/audio/speech')) return json.stream_format === 'sse'
      ? events([{ type: 'speech.audio.delta', audio: 'AAAA' }, { type: 'speech.audio.done', usage: { input_tokens: 10, output_tokens: 100, total_tokens: 110 } }])
      : new Response(SOUND, { headers: { 'content-type': 'audio/mpeg' } })
    if (path.endsWith('/rerank')) return Response.json({ id: 'r', results: [{ index: 1, relevance_score: 0.9 }, { index: 0, relevance_score: 0.1 }], meta: { billed_units: { input_tokens: 1000 } } })
    return Response.json({ error: { message: 'Unknown request URL', type: 'invalid_request_error', code: 'unknown_url' } }, { status: 404 })
  },
})
beforeAll(async () => {
  gateway = await Plain.start({})
  const at = `http://127.0.0.1:${maker.port}`, account = { name: 'Main', secret: 'sk-1' }
  await gateway.api('POST', '/providers', { name: 'OpenAI', preset: 'openai', address: `${at}/openai`, account })
  await gateway.api('POST', '/providers', { name: 'Groq', preset: 'groq', address: `${at}/groq`, account })
  await gateway.api('POST', '/providers', { name: 'Cohere', address: `${at}/cohere/v2`, formats: ['rerank'], prices: 'cohere', account })
  await gateway.api('PUT', '/aliases/ears', { targets: [{ provider: 'openai', model: 'whisper-1' }] })
  for (const end = performance.now() + 15_000; (await gateway.send('/v1/rerank', { model: 'cohere/rerank-v5.0-pro', query: 'a', documents: ['b'] })).status !== 200; await Bun.sleep(100)) if (performance.now() > end) throw new Error('It never became ready')
}, 60_000)
afterAll(async () => { await gateway.stop(); await maker.stop(true) })

const last = () => calls.at(-1)!
const written = async (reply: Response) => {
  await reply.body?.cancel().catch(() => {})
  for (const end = performance.now() + 5000; ; await Bun.sleep(50)) {
    const r = await gateway.api<RequestDetail>('GET', `/requests/${reply.headers.get('x-ix-request-id')}`).catch(() => undefined)
    if (r && r.status !== 'running') return r
    if (performance.now() > end) throw new Error('It was never written down')
  }
}
const say = (model: string, more: object = {}) => gateway.send('/v1/audio/speech', { model, input: 'Grüße, Alice', voice: 'alloy', ...more })
const hear = async (model: string, more: Record<string, string> = {}, file = 'wav', path = '/v1/audio/transcriptions') => {
  const form = new FormData()
  form.set('file', new File([await tone(file)], `tone.${file}`))
  for (const [name, value] of Object.entries({ model, ...more })) form.set(name, value)
  return fetch(`${gateway.url}${path}`, { method: 'POST', headers: { authorization: `Bearer ${gateway.secret}` }, body: form })
}

test('speech comes back byte for byte and is billed by the letter', async () => {
  const reply = await say('openai/tts-1')
  expect(reply.headers.get('content-type')).toBe('audio/mpeg')
  expect(Bun.hash(await reply.clone().arrayBuffer())).toBe(Bun.hash(SOUND))
  expect(last()).toMatchObject({ path: '/openai/v1/audio/speech', json: { model: 'tts-1', input: 'Grüße, Alice', voice: 'alloy' } })
  const r = await written(reply)
  // Twelve letters at 15 dollars a million.
  expect([r.tokens?.characters, r.cost_nusd, r.price?.estimated]).toEqual([12, 180_000, false])
})

test('a voice that is billed by tokens has a price when it comes in events, and an honest gap when not', async () => {
  const told = await written(await say('openai/gpt-4o-mini-tts', { stream_format: 'sse' }))
  expect([told.tokens?.input, told.tokens?.audio_output, told.cost_nusd]).toEqual([10, 100, 10 * 600 + 100 * 12_000])
  const silent = await written(await say('openai/gpt-4o-mini-tts'))
  expect([silent.status, silent.cost_nusd, silent.price?.estimated]).toEqual(['ok', null, true])
})

test('what is written down costs by the minute or by the token, as its provider bills', async () => {
  const minute = await hear('openai/whisper-1')
  expect(await minute.clone().json()).toMatchObject({ text: 'pong' })
  expect(new Uint8Array(await (last().form!.get('file') as File).arrayBuffer())).toEqual(await tone('wav'))
  // Four seconds at 0.6 cents a minute.
  expect((await written(minute)).cost_nusd).toBe(400_000)
  for (const more of [{}, { stream: 'true' }]) {
    const r = await written(await hear('openai/gpt-4o-transcribe', more))
    expect([r.tokens?.input, r.tokens?.audio_input, r.tokens?.output, r.cost_nusd]).toEqual([5, 40, 2, 5 * 2500 + 40 * 6000 + 2 * 10_000])
  }
  const r = await written(await hear('openai/whisper-1', {}, 'm4a', '/v1/audio/translations'))
  expect([last().path, r.cost_nusd]).toEqual(['/openai/v1/audio/translations', 400_000])
})

test('where the answer is silent the recording itself says how long it is', async () => {
  // Groq, at 11.1 cents an hour and at least ten seconds.
  const groq = await written(await hear('groq/whisper-large-v3', {}, 'opus.ogg'))
  expect(groq.tokens?.audio_ms).toBeWithin(3490, 3520)
  expect(groq.cost_nusd).toBe(308_333)
  const subtitles = await hear('openai/whisper-1', { response_format: 'srt' }, 'flac')
  expect(await subtitles.clone().text()).toContain('-->')
  expect((await written(subtitles)).cost_nusd).toBe(350_000)
})

test('an alias stands for a model in a form too, and the recording stays whole', async () => {
  expect((await hear('ears', { language: 'en' })).status).toBe(200)
  const { form } = last()
  expect([form!.get('model'), form!.get('language')]).toEqual(['whisper-1', 'en'])
  expect(new Uint8Array(await (form!.get('file') as File).arrayBuffer())).toEqual(await tone('wav'))
})

test('a reranker is asked at the address of its provider and billed by its words', async () => {
  const reply = await gateway.send('/v1/rerank', { model: 'cohere/rerank-v5.0-pro', query: 'a', documents: ['b', 'c'] })
  expect((await reply.clone().json()).results[0].index).toBe(1)
  expect(last().path).toBe('/cohere/v2/rerank')
  expect((await written(reply)).cost_nusd).toBe(50_000)
})

test('who does not do it says so before anything is sent', async () => {
  const before = calls.length
  const reply = await gateway.send('/v1/audio/speech', { model: 'cohere/rerank-v5.0-pro', input: 'a', voice: 'b' })
  expect([reply.status, calls.length]).toEqual([404, before])
  expect((await reply.json()).error.message).toContain('/cohere/v1/rerank')
})

test('what a provider refuses reaches the program, and costs nothing', async () => {
  const form = new FormData()
  form.set('model', 'openai/whisper-1')
  const reply = await fetch(`${gateway.url}/v1/audio/transcriptions`, { method: 'POST', headers: { authorization: `Bearer ${gateway.secret}` }, body: form })
  expect([reply.status, (await reply.clone().json()).error.message]).toEqual([400, 'file is required'])
  expect((await written(reply)).cost_nusd ?? 0).toBe(0)
})
