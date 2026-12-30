// A stand-in for Intersection: the same addresses, refusals and event streams, no provider behind it.
// It serves local preview and the examples test. In production the real program answers.
import { existsSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Config } from '../config'
import { answerOf, calls } from './api'
import type { Facts } from './facts'

type Options = { config: Config; facts: Facts; port: number; /** Serve the built site too. */ site?: boolean; /** Milliseconds between two pieces of an answer. */ pace?: number; extra?: (request: Request) => Response | undefined }

/** What each key of the stand-in gets instead of an answer. */
const refused: Record<string, string> = { '': 'key_required', 'sk-ix-limit': 'budget_exceeded', 'sk-ix-off': 'key_inactive' }
const kinds: Record<number, [messages: string, others: string]> = {
  400: ['invalid_request_error', 'invalid_request_error'],
  401: ['authentication_error', 'invalid_request_error'], 402: ['billing_error', 'insufficient_quota'],
  403: ['permission_error', 'invalid_request_error'], 404: ['not_found_error', 'invalid_request_error'],
}

export function startGateway({ config, facts, port, site, pace = 0, extra }: Options) {
  let count = 0
  const server = Bun.serve({
    hostname: '127.0.0.1', port, idleTimeout: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url)
      const own = extra?.(request)
      if (own) return own
      if (site && (pathname === config.base || pathname.startsWith(`${config.base}/`))) return file(config.out, pathname.slice(config.base.length), request)
      if (site && pathname === '/') return Response.redirect(config.base, 302)
      // Whoever opens the preview is signed in as the owner, and every call answers with its own example.
      if (pathname === '/api/session' && request.method === 'GET') return Response.json({ me: { name: 'Alice', role: 'owner' } })
      if (pathname.startsWith('/api/')) {
        const call = calls(facts.api).find(({ method, path }) => method === request.method && new RegExp(`^${path.replace(/\{\w+\}/g, '[^/]+')}$`).test(pathname))
        if (!call) return Response.json({ error: { code: 'not_found', message: 'There is no such call.' } }, { status: 404 })
        const { status, value } = answerOf(call, facts.api)
        return value === undefined ? new Response(null, { status }) : Response.json(value, { status })
      }

      const id = `ixr_test${String(++count).padStart(4, '0')}`
      // /v1/messages is for everybody, /anthropic/v1/messages for one provider.
      const [, provider = '', path = ''] = /^\/(?:([\w-]+)\/)?v1\/(.*)$/.exec(pathname) ?? []
      const refuse = (code: string) => {
        const { text, http } = facts.reasons.find(reason => reason.code === code)!
        const message = text.replace('{link}', `${new URL(request.url).origin}${config.places.requests}${id}?reason=${code}`)
        // Codex shows the whole text at once only of this one form, and Claude Code hides it behind a 404.
        const agent = request.headers.get('user-agent') ?? ''
        const codex = agent.startsWith('codex')
        const status = codex ? 400 : http === 404 && agent.startsWith('claude-cli/') ? 403 : http
        return Response.json(path.startsWith('messages')
          ? { type: 'error', error: { type: kinds[status]![0], message, details: { error_code: code } }, request_id: id }
          : { error: { message, type: kinds[status]![1], param: null, code: codex ? 'invalid_prompt' : code } },
        { status, headers: { [config.headers.reason]: code, [config.headers.request]: id, 'x-request-id': id, 'cache-control': 'no-store', 'x-should-retry': 'false' } })
      }
      if (!path || !['', 'anthropic', 'openai'].includes(provider)) return refuse('path_not_found')
      const key = (request.headers.get('authorization')?.replace(/^bearer /i, '') ?? request.headers.get('x-api-key') ?? '').trim()
      if (key !== 'sk-ix-demo') return refuse(refused[key] ?? 'key_not_found')

      const headers = { [config.headers.request]: id, 'cache-control': 'no-cache' }
      if (path === 'models') return Response.json({ object: 'list', data: [{ id: 'claude-haiku-5-5', object: 'model' }] }, { headers })
      const body = await request.json().catch(() => undefined) as { model?: string; stream?: boolean } | undefined
      if (typeof body?.model !== 'string') return Response.json({ error: { type: 'invalid_request_error', message: 'no model in the body' } }, { status: 400, headers })
      const text = JSON.stringify(body).includes('ping') ? 'pong' : 'This is a test answer, no model wrote it. A real Intersection passes the words of the model on as soon as they appear and does not wait for the end.'
      const events = path.startsWith('responses') ? responses(body.model, text) : path.startsWith('chat/completions') ? chat(body.model, text) : messages(body.model, text)
      if (!body.stream) return Response.json({ id: 'msg_test', type: 'message', role: 'assistant', model: body.model, content: [{ type: 'text', text }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 3, output_tokens: 4 } }, { headers })
      return new Response(async function* () {
        for (const event of events) {
          yield event
          if (pace) await Bun.sleep(pace)
        }
      } as unknown as BodyInit, { headers: { ...headers, 'content-type': 'text/event-stream; charset=utf-8' } })
    },
  })
  return { url: `http://127.0.0.1:${server.port}`, stop: () => server.stop(true) }
}

const event = (data: { type: string } & Record<string, unknown>) => `event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`
const words = (text: string) => text.match(/\S+\s*/g)!

function* messages(model: string, text: string) {
  yield event({ type: 'message_start', message: { id: 'msg_test', type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 3, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 1 } } })
  yield event({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
  yield event({ type: 'ping' })
  for (const word of words(text)) yield event({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: word } })
  yield event({ type: 'content_block_stop', index: 0 })
  yield event({ type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: words(text).length } })
  yield event({ type: 'message_stop' })
}

function* responses(model: string, text: string) {
  const response = { id: 'resp_test', object: 'response', created_at: 1, model }
  const item = { type: 'message', id: 'msg_test', role: 'assistant' }
  const done = { ...item, status: 'completed', content: [{ type: 'output_text', text, annotations: [] }] }
  let order = 0
  yield event({ type: 'response.created', sequence_number: order++, response: { ...response, status: 'in_progress', output: [] } })
  yield event({ type: 'response.output_item.added', sequence_number: order++, output_index: 0, item: { ...item, status: 'in_progress', content: [] } })
  yield event({ type: 'response.content_part.added', sequence_number: order++, item_id: item.id, output_index: 0, content_index: 0, part: { type: 'output_text', text: '', annotations: [] } })
  for (const delta of words(text)) yield event({ type: 'response.output_text.delta', sequence_number: order++, item_id: item.id, output_index: 0, content_index: 0, delta })
  yield event({ type: 'response.output_item.done', sequence_number: order++, output_index: 0, item: done })
  yield event({ type: 'response.completed', sequence_number: order++, response: { ...response, status: 'completed', output: [done], usage: { input_tokens: 3, input_tokens_details: { cached_tokens: 0 }, output_tokens: 1, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 4 } } })
}

function* chat(model: string, text: string) {
  const chunk = { id: 'chatcmpl-test', object: 'chat.completion.chunk', created: 1, model }
  for (const content of words(text)) yield `data: ${JSON.stringify({ ...chunk, choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: null }] })}\n\n`
  yield `data: ${JSON.stringify({ ...chunk, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`
  yield 'data: [DONE]\n\n'
}

/** Everything the real program has to do to serve the site. */
function file(site: string, pathname: string, request: Request) {
  const path = join(site, decodeURIComponent(pathname))
  const found = [path, join(path, 'index.html')].find(candidate => existsSync(candidate) && statSync(candidate).isFile())
  // Each language has a page of its own for a wrong address.
  let folder = path
  while (!found && folder !== site && !existsSync(join(folder, '404.html'))) folder = dirname(folder)
  const target = found ?? join(folder, '404.html')
  const packed = request.headers.get('accept-encoding')?.includes('br') && existsSync(`${target}.br`)
  return new Response(Bun.file(packed ? `${target}.br` : target), {
    status: found ? 200 : 404,
    headers: {
      'content-type': target.endsWith('.md') ? 'text/markdown; charset=utf-8' : target.endsWith('.txt') ? 'text/plain; charset=utf-8' : Bun.file(target).type,
      'cache-control': pathname.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      vary: 'accept-encoding',
      ...(packed && { 'content-encoding': 'br' }),
    },
  })
}
