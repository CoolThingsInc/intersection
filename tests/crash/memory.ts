// Sends the real gateway a steady mix of requests and looks at its memory: little at rest, and no more after many
// requests than after some. A map that nobody empties or a queue that never shrinks shows here within a minute, and in
// an installation after months.
//   bun tests/crash/memory.ts [THOUSANDS OF REQUESTS]
// The gateway is the real ./out/ix. The provider is made up, and everybody listens on 127.0.0.1 only.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const total = Number(process.argv[2] ?? 120) * 1000
/** By then every cache is full. */
const WARM = 40_000
const PER_SECOND = 3_000
/** In megabytes, without the pages. On a Mac with ten cores it is 21 at rest, 51 when it is warm, and 0 to 3 more in the next 80,000. */
const AT_REST = 30, AT_WORK = 90, GROWTH = 8
const repo = join(import.meta.dir, '../..')

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => process.exit(1))
const root = mkdtempSync(join(tmpdir(), 'ix-memory-'))
let running: Bun.Subprocess | undefined
process.once('exit', () => {
  running?.kill('SIGKILL')
  rmSync(root, { recursive: true, force: true })
})
// From the local disk: a checkout can lie on a network one, and a program whose pages come from there late dies of SIGBUS.
const program = join(root, 'ix')
copyFileSync(join(repo, 'out/ix'), program)

const usage = '"usage":{"prompt_tokens":5000,"completion_tokens":70,"total_tokens":5070}'
const whole = `{"id":"c_1","object":"chat.completion","created":1,"model":"m","choices":[{"index":0,"message":{"role":"assistant","content":"hi"},"finish_reason":"stop"}],${usage}}`
const piece = 'data: {"id":"c_1","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{"content":"hello"}}]}\n\n'
const stream = piece.repeat(10) + `data: {"id":"c_1","object":"chat.completion.chunk","created":1,"model":"m","choices":[],${usage}}\n\ndata: [DONE]\n\n`
const provider = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(request) {
    if (request.method !== 'POST') return Response.json({ object: 'list', data: [{ id: 'm', object: 'model' }] })
    const asked = await request.json()
    if (asked.fail) return Response.json({ error: { message: 'made up', type: 'invalid_request_error' } }, { status: asked.fail })
    return asked.stream ? new Response(stream, { headers: { 'content-type': 'text/event-stream' } }) : new Response(whole, { headers: { 'content-type': 'application/json' } })
  },
})
const spare = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response() })
const port = spare.port
await spare.stop(true)
const home = `http://127.0.0.1:${port}`

const env = { PATH: process.env.PATH, HOME: process.env.HOME, IX_LISTEN: String(port), IX_DATA: join(root, 'data'), IX_ASSETS: join(root, 'assets'), IX_PRICES_URL: '' }
mkdirSync(env.IX_DATA)
// The gateway keeps every page of the console and the documentation in memory. It gets them as they are in the image, if
// they have been built. In the checkout itself it would take node_modules for pages.
mkdirSync(env.IX_ASSETS)
for (const [from, to] of [['config', 'config'], ['console/dist', 'console'], ['out/docs', 'docs']]) {
  if (existsSync(join(repo, from!))) symlinkSync(join(repo, from!), join(env.IX_ASSETS, to!))
}
const pages = ['console', 'docs'].map(name => join(env.IX_ASSETS, name)).filter(existsSync)
  .flatMap(folder => (readdirSync(folder, { recursive: true }) as string[]).map(name => statSync(join(folder, name))))
  .reduce((sum, file) => sum + (file.isFile() ? file.size : 0), 0) / 1024 / 1024

let log = ''
async function start() {
  log = ''
  const child = Bun.spawn([program, 'serve'], { env, stdout: 'ignore', stderr: 'pipe' })
  running = child
  void (async () => {
    const text = new TextDecoder()
    for await (const chunk of child.stderr) log += text.decode(chunk, { stream: true })
  })()
  for (const end = performance.now() + 20_000; !log.includes('ix: ready'); await Bun.sleep(20)) {
    if (child.exitCode !== null || performance.now() > end) throw new Error(`the gateway did not start: ${log}`)
  }
  return child
}

/** Memory that belongs to this process alone, in megabytes. */
function memory(pid: number) {
  if (process.platform === 'linux') return Number(/^Anonymous: +(\d+)/m.exec(readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8'))![1]) / 1024
  const [, size, unit] = /Physical footprint: +([\d.]+)([KMG])/.exec(Bun.spawnSync(['vmmap', '-summary', String(pid)]).stdout.toString())!
  return Number(size) * { K: 1 / 1024, M: 1, G: 1024 }[unit]!
}

let cookie = ''
async function call(method: string, path: string, body?: unknown) {
  const r = await fetch(home + path, { method, headers: { origin: home, cookie, 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
  const text = await r.text()
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${text}`)
  cookie = r.headers.get('set-cookie')?.split(';')[0] ?? cookie
  return text && JSON.parse(text)
}

// The first owner, a provider and ten keys. Then a new start, so that nothing of this is still in memory.
let child = await start()
const link = () => /#setup\/([A-Z0-9]+)/.exec(log)?.[1]
for (const end = performance.now() + 10_000; !link() && performance.now() < end;) await Bun.sleep(20)
const { me } = await call('POST', '/api/setup', { code: link(), name: 'Alice', email: 'alice@example.com', password: 'made up for this test' })
await call('POST', '/api/providers', { name: 'alpha', address: `http://127.0.0.1:${provider.port}`, formats: ['chat'], billing: 'free', account: { name: 'Main', secret: 'made-up-secret-0001' } })
const secrets: string[] = []
for (let i = 0; i < 10; i++) {
  const key = await call('POST', '/api/keys', { name: `Test ${i}`, owner: { kind: 'person', id: me.id } })
  secrets.push((await call('POST', `/api/keys/${key.id}/devices`, { name: 'laptop' })).secret)
}
child.kill('SIGTERM')
await child.exited
child = await start()
await Bun.sleep(3_000)
const rest = memory(child.pid)

const wrong = new Map<string, number>()
async function one(i: number) {
  const key = i % secrets.length, turn = Math.floor(i / secrets.length), kind = turn % 50
  const headers = { authorization: `Bearer ${secrets[key]}`, 'content-type': 'application/json', 'user-agent': 'claude-cli/2.1.200 (external, cli)', 'x-session-id': `talk-${key}-${Math.floor(turn / 40)}` }
  const chat = (body: object) => fetch(`${home}/alpha/v1/chat/completions`, { method: 'POST', headers, body: JSON.stringify({ model: 'm', messages: [], ...body }) })
  const [good, answer] = kind === 0 ? [400, chat({ fail: 400 })]
    : kind === 1 ? [429, chat({ fail: 429 })]
    // Claude Code hears 403 instead of 404, because it hides our words behind a 404.
    : kind === 2 ? [403, fetch(`${home}/alpha/v1/files`, { headers })]
    : kind === 3 ? [401, fetch(`${home}/api/keys`)]
    : kind === 4 ? [401, fetch(`${home}/alpha/v1/models`)]
    : kind < 15 ? [200, chat({})]
    : [200, chat({ stream: true })]
  const r = await answer
  await r.arrayBuffer()
  if (r.status !== good) wrong.set(`${good} became ${r.status}`, (wrong.get(`${good} became ${r.status}`) ?? 0) + 1)
}

/** Sends the requests from `from` to `to`, waits until they are written down, and looks. */
async function send(from: number, to: number) {
  const begun = performance.now()
  let next = from
  await Promise.all(Array.from({ length: 32 }, async () => {
    for (let i = next++; i < to; i = next++) {
      const early = begun + (i - from) * 1000 / PER_SECOND - performance.now()
      if (early > 1) await Bun.sleep(early)
      await one(i)
    }
  }))
  await Bun.sleep(3_000)
  return memory(child.pid)
}
const warm = await send(0, WARM)
const late = await send(WARM, total)
const mb = (n: number) => `${n.toFixed(1)} MB`
console.log(`${mb(rest)} at rest, ${mb(warm)} after ${WARM} requests, ${mb(late)} after ${total}, with ${mb(pages)} of pages`)

const faults = [...wrong].map(([what, n]) => `${n} times ${what}`)
if (rest - pages > AT_REST) faults.push(`it takes more than ${AT_REST} MB at rest`)
if (warm - pages > AT_WORK) faults.push(`it takes more than ${AT_WORK} MB at work`)
if (late - warm > GROWTH) faults.push(`it grows: ${mb(late - warm)} in the last ${total - WARM} requests`)
child.kill('SIGTERM')
if (await child.exited !== 0) faults.push(`it ended with ${child.exitCode}: ${log}`)
for (const fault of faults) console.error(fault)
process.exit(faults.length ? 1 : 0)
