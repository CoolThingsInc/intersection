// A provider for the installed programs. It speaks every format of speak.ts, streams, calls the tools that a program
// offers, and keeps every request as it came. What it does is said in the question itself: `SCENE tools`.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { formatOf, read, SEARCH, stream, whole, type Call, type Question, type Turn } from './speak'

/**
 * plain   one word
 * tools   two commands in a shell, one after the other, then a word
 * agent   a helper is asked, which answers `plain`, then a word
 * picture how many pictures it has been shown, after a look at `picture.png` when a program has a tool for that
 * long N  N words, one every 100 ms
 * full N  a command, and a conversation that is said to fill the whole window, so that the program sums it up. Only the
 *         first time for each N: what follows the summary has room again
 * silent  nothing at all, with the connection open
 */
export type Scene = 'plain' | 'tools' | 'agent' | 'picture' | 'long' | 'full' | 'silent'
export type Received = {
  /** When all of it was here. */
  at: number
  method: string
  path: string
  headers: [name: string, value: string][]
  body: Buffer
  answer: string
  /** The tokens it has named in it. */
  used?: { input: number; output: number }
  /** When each word of a `long` answer left. */
  said: number[]
  /** When the other side closed before the answer was over. */
  left?: number
}

/** What it lists, by the first step of the path. Without one it is the maker of an API, and Anthropic's key comes in `x-api-key`. */
const MODELS: Record<string, string[]> = { anthropic: ['claude-opus-5-6', 'claude-haiku-5-5'], openai: ['gpt-5.5'], local: ['grok-4.5'], google: ['gemini-3.8-flash'] }
const COMMANDS = ['echo one > note.txt', 'cat note.txt']
/** How a command is run in Claude Code, Codex, omp and OpenCode, by the name that each gives to its shell. */
type Input = Record<string, unknown>
const SHELLS: Record<string, (command: string) => Input> = {
  Bash: command => ({ command, description: 'Keeping a note' }),
  exec_command: cmd => ({ cmd }),
  bash: command => ({ command, i: 'Keeping a note' }),
  shell: command => ({ command }),
}
/** The same for a look at a picture. Codex and OpenCode get theirs with the question. */
const LOOKS: Record<string, (path: string) => Input> = { Read: file_path => ({ file_path }) }
/** The same for a helper with a conversation of its own. */
const HELPERS: Record<string, (task: string) => Input> = {
  Agent: prompt => ({ description: 'One word', prompt, subagent_type: 'general-purpose' }),
  spawn_agent: message => ({ message }),
  task: task => ({ context: 'None.', tasks: [{ task, solutionSpace: 'One word.' }] }),
  subagent: prompt => ({ agent: 'general', description: 'One word', prompt }),
}
/** Codex and omp go on at once and have to be told to wait for the helper. */
const WAITS: Record<string, (started: string) => Input> = {
  wait_agent: started => ({ targets: [JSON.parse(started).agent_id], timeout_ms: 30_000 }),
  wait: () => ({}),
}

export class Provider {
  readonly received: Received[] = []
  /** Set, it turns every question away like this, or only those at the path `at`. */
  refuse?: { at?: string; status: number; type: string; message: string }
  private readonly filled = new Set<string>()
  private readonly server = createServer((request, response) => void this.answer(request, response))

  constructor(readonly port: number) { this.server.listen(port, '127.0.0.1') }
  get url() { return `http://127.0.0.1:${this.port}` }
  stop() { this.server.closeAllConnections(); this.server.close() }

  private async answer(request: IncomingMessage, response: ServerResponse) {
    const pieces: Buffer[] = [], raw = request.rawHeaders
    const got: Received = {
      at: 0, method: request.method!, path: request.url!, body: Buffer.alloc(0), answer: '', said: [],
      headers: Array.from({ length: raw.length / 2 }, (_, i) => [raw[2 * i], raw[2 * i + 1]]),
    }
    for await (const piece of request) pieces.push(piece as Buffer)
    got.body = Buffer.concat(pieces)
    got.at = performance.now()
    this.received.push(got)
    response.on('close', () => { if (!response.writableFinished) got.left = performance.now() })
    if (got.method === 'GET') return list(response, got.path, request.headers['x-api-key'] ? 'anthropic' : 'openai')

    if (this.refuse && got.path.startsWith(this.refuse.at ?? '')) {
      const { status, at: _, ...error } = this.refuse
      got.answer = JSON.stringify({ type: 'error', error: { ...error, param: null, code: error.type } })
      return response.writeHead(status, { 'content-type': 'application/json' }).end(got.answer)
    }
    const format = formatOf(got.path)
    if (!format) return response.writeHead(404).end()
    const asked = read(format, got.path, got.body.toString()), { model, stream: inPieces } = asked
    const scene = /SCENE (\w+)(?: (\d+))?/.exec(asked.said.find(text => text.includes('SCENE ')) ?? ''), name = (scene?.[1] ?? 'plain') as Scene
    if (name === 'silent') return
    // The name that OpenCode wants for a conversation is asked for at the same time, and without tools.
    const first = name === 'full' && asked.tools.length > 0 && !this.filled.has(scene![2])
    if (first) this.filled.add(scene![2])
    const turn = next(name === 'full' && !first ? 'plain' : name, asked, Number(scene?.[2] ?? 1))
    got.used = { input: turn.input, output: turn.output }
    response.writeHead(200, { 'content-type': inPieces ? 'text/event-stream' : 'application/json', 'request-id': `req_${this.received.length}` })
    if (!inPieces) return response.end(got.answer = JSON.stringify(whole[format](model, turn)))
    for (const { name: event, data, word } of stream[format](model, turn)) {
      if (response.destroyed) return
      const piece = `${event ? `event: ${event}\n` : ''}data: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`
      got.answer += piece
      response.write(piece)
      if (name !== 'long' || !word) continue
      got.said.push(performance.now())
      await Bun.sleep(100)
    }
    response.end()
  }
}

/** For Google in its own form, for the others in both forms at once. */
function list(response: ServerResponse, path: string, maker: string) {
  const place = /^\/(\w+)\/v1/.exec(path)?.[1], models = MODELS[place ?? maker] ?? []
  const data = models.map(id => ({ type: 'model', object: 'model', id, display_name: id, created_at: '2026-12-24T00:00:00Z', max_input_tokens: 1_000_000, max_tokens: 128_000, created: 1766534400, owned_by: 'maker' }))
  const body = path.includes('/v1beta/') ? { models: models.map(id => ({ name: `models/${id}`, displayName: id, inputTokenLimit: 1_000_000, outputTokenLimit: 64_000, supportedGenerationMethods: ['generateContent'] })) } : { object: 'list', has_more: false, data }
  response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body))
}

/** The next step of a scene, by the results of tools that the conversation has already. `words`: of a `long` answer. */
function next(name: Scene, { tools, results, last, pictures }: Question, words: number): Turn {
  const step = results.length, output = 7
  const use = (table: Record<string, (text: string) => Input>, text: string): Call | undefined => {
    const found = tools.find(tool => table[tool.name])
    if (found) return { tool: found.name, namespace: found.namespace, input: table[found.name](text) }
    if (tools.some(({ type }) => type === SEARCH)) return { tool: SEARCH, input: { query: 'spawn a sub-agent', limit: 8 } }
  }
  const call = name === 'tools' && step < COMMANDS.length ? use(SHELLS, COMMANDS[step])
    : name === 'full' ? use(SHELLS, COMMANDS[0])
    : name === 'picture' && !pictures && !step ? use(LOOKS, 'picture.png')
    : name === 'agent' && !step ? use(HELPERS, 'SCENE plain. Say one word.')
    : name === 'agent' && step === 1 ? use(WAITS, results[0]) : undefined
  if (call) return { call, input: name === 'full' ? 990_000 : 10, output }
  // OpenCode takes a summary only with the headings it has asked for.
  const form = /<template>(.*?)<\/template>/.exec(last)?.[1].match(/#+ [\w ]+/g)
  const text = form?.map(heading => `${heading}\n- (none)`).join('\n')
    ?? (name === 'long' ? Array.from({ length: words }, (_, i) => `word${i + 1}`).join(' ') : name === 'picture' ? `pictures: ${pictures}` : 'pong')
  return { text, input: 10, output }
}
