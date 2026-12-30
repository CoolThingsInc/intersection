// Changes providers, accounts and secrets of a running gateway while requests go through it, with `ix apply` from
// outside and over its own API, and kills it with SIGKILL soon after. Every answer names the secret its provider was
// shown, so each request can be judged: a change over the API is in force when the API answers, one from outside
// within two seconds, every one after a restart, and no request fails because of a change.
//   bun tests/crash/ways.ts [ROUNDS] [SEED]
// The gateway is the real ./out/ix. The providers are made up, and everybody listens on 127.0.0.1 only.
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const rounds = Number(process.argv[2] ?? 60)
let state = Number(process.argv[3] ?? 7)
/** For `ix apply`, which promises a second; the rest is for a computer that does other things too. */
const PATIENCE_MS = 2_000
const SLOW_MS = 2_500
const repo = join(import.meta.dir, '../..')

/** Mulberry32: the same seed makes the same changes. */
function chance() {
  state = (state + 0x6d2b79f5) | 0
  let t = Math.imul(state ^ (state >>> 15), 1 | state)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
}
const pick = <T>(list: T[]) => list[Math.floor(chance() * list.length)]

// Whoever stops this program must not leave its gateway running.
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => process.exit(1))
const root = mkdtempSync(join(tmpdir(), 'ix-ways-'))
let running: Bun.Subprocess | undefined
// However this ends, nothing of it stays behind.
process.once('exit', () => {
  running?.kill('SIGKILL')
  rmSync(root, { recursive: true, force: true })
})
mkdirSync(join(root, 'secrets'))
// From the local disk: a checkout can lie on a network one, and a program whose pages come from there late dies of SIGBUS.
const program = join(root, 'ix')
copyFileSync(join(repo, 'out/ix'), program)

const NAMES = ['alpha', 'beta', 'gamma']
const vendors = NAMES.map(name => Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(req) {
    // The gateway also asks what models there are.
    if (req.method !== 'POST') return Response.json({ object: 'list', data: [{ id: 'm', object: 'model' }] })
    const shown = req.headers.get('authorization') ?? 'nothing'
    const { messages } = await req.json()
    await Bun.sleep(Number(messages[0].content))
    return Response.json({
      id: 'chatcmpl-1', object: 'chat.completion', created: 1, model: 'm',
      choices: [{ index: 0, message: { role: 'assistant', content: `${name} ${shown.replace('Bearer ', '')}` }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    })
  },
}))
const spare = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response() })
const port = spare.port
await spare.stop(true)
const home = `http://127.0.0.1:${port}`

/** Whatever else begins with IX_ would be refused as an unknown setting. An empty IX_PRICES_URL: nothing is fetched. */
const env = {
  PATH: process.env.PATH, HOME: process.env.HOME, IX_LISTEN: String(port), IX_DATA: join(root, 'data'), IX_ASSETS: repo,
  IX_SECRETS_DIR: join(root, 'secrets'), IX_PRICES_URL: '',
}
mkdirSync(env.IX_DATA)

type Setup = Map<string, Map<string, string>>
/** What was asked for, when it was begun, when we were told that it is so, and from when on that has to be true. */
interface Change { what: string, setup: Setup, begun: number, said: number, inForce: number, byApi: boolean }
const changes: Change[] = []
const wrong: string[] = []
const deaths: string[] = []

const secretFile = (provider: string, account: string) => join(root, 'secrets', `${provider}-${account}`)
const copyOf = (setup: Setup): Setup => new Map([...setup].map(([p, accounts]) => [p, new Map(accounts)]))

async function apply(what: string, setup: Setup) {
  const begun = performance.now()
  for (const [p, accounts] of setup) for (const [a, secret] of accounts) writeFileSync(secretFile(p, a), secret)
  const items = [...setup].map(([id, accounts]) => ({
    id, kind: 'compatible', address: `http://127.0.0.1:${vendors[NAMES.indexOf(id)].port}`, formats: ['chat'], billing: 'free',
    accounts: [...accounts.keys()].map(name => ({ name, secret: `file:${secretFile(id, name)}` })),
  }))
  const file = join(root, 'setup.json')
  writeFileSync(file, JSON.stringify({ providers: { only: true, items } }))
  const run = Bun.spawn([program, 'apply', '--yes', file], { env, stdout: 'pipe', stderr: 'pipe' })
  const code = await run.exited
  const said = performance.now()
  if (code !== 0) throw new Error(`${what}: ix apply ended with ${code}: ${await new Response(run.stdout).text()}${await new Response(run.stderr).text()}`)
  changes.push({ what, setup, begun, said, inForce: said + PATIENCE_MS, byApi: false })
}

/** The same over the API: one call for each thing that is different. */
async function change(what: string, setup: Setup) {
  const before = changes.at(-1)!.setup, begun = performance.now()
  const known = await call('GET', '/api/providers') as { id: string, accounts: { id: string, name: string }[] }[]
  const place = (p: string, a: string) => `/api/providers/${p}/accounts/${known.find(x => x.id === p)!.accounts.find(x => x.name === a)!.id}`
  for (const p of before.keys()) if (!setup.has(p)) await call('DELETE', `/api/providers/${p}`)
  for (const [p, accounts] of setup) {
    const had = before.get(p)
    if (!had) {
      const [[name, secret]] = accounts
      await call('POST', '/api/providers', { name: p, address: `http://127.0.0.1:${vendors[NAMES.indexOf(p)].port}`, formats: ['chat'], billing: 'free', account: { name, secret } })
      continue
    }
    for (const a of had.keys()) if (!accounts.has(a)) await call('DELETE', place(p, a))
    for (const [name, secret] of accounts) {
      if (!had.has(name)) await call('POST', `/api/providers/${p}/accounts`, { name, secret })
      else if (had.get(name) !== secret) await call('PATCH', place(p, name), { secret })
    }
  }
  const said = performance.now()
  changes.push({ what: `${what} (API)`, setup, begun, said, inForce: said, byApi: true })
}

/** When nobody could answer: from the kill until the next one was ready. */
const gaps: { from: number, to: number }[] = []

class Gateway {
  log = ''
  private readonly child = Bun.spawn([program, 'serve'], { env, stdout: 'ignore', stderr: 'pipe' })
  private open = Promise.withResolvers<void>()

  constructor() {
    running = this.child
    void this.listen()
  }

  private async listen() {
    const text = new TextDecoder()
    for await (const chunk of this.child.stderr) {
      this.log += text.decode(chunk, { stream: true })
      if (this.log.includes('ix: ready')) this.open.resolve()
    }
    this.open.resolve()
  }

  async ready() {
    await this.open.promise
    if (!this.log.includes('ix: ready')) throw new Error(`the gateway did not start: ${this.log}`)
    return this
  }

  async kill() {
    if (this.child.exitCode !== null) deaths.push(`exit ${this.child.exitCode}: ${this.log.slice(-400)}`)
    gaps.push({ from: performance.now(), to: Infinity })
    this.child.kill('SIGKILL')
    await this.child.exited
  }
}

let gateway = await new Gateway().ready()

let cookie = ''
/** As the owner's browser does it. */
async function call(method: string, path: string, body?: unknown) {
  const headers = { origin: home, cookie, 'content-type': 'application/json', connection: 'close' }
  const r = await fetch(home + path, { method, headers, body: body && JSON.stringify(body), keepalive: false })
  const text = await r.text()
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${text}`)
  cookie = r.headers.get('set-cookie')?.split(';')[0] ?? cookie
  return text && JSON.parse(text)
}

/** Comes in as the first owner does, by the link in the log, and connects a computer. */
async function secretOfMine(): Promise<string> {
  // The link comes a moment after the port is open, and with its end it is whole.
  const link = () => /#setup\/([A-Z0-9]+)\s/.exec(gateway.log)?.[1]
  for (const end = performance.now() + 10_000; !link() && performance.now() < end;) await Bun.sleep(20)
  const { me } = await call('POST', '/api/setup', { code: link(), name: 'Alice', email: 'alice@example.com', password: 'made up for this test' })
  const key = await call('POST', '/api/keys', { name: 'Test', owner: { kind: 'person', id: me.id } })
  return (await call('POST', `/api/keys/${key.id}/devices`, { name: 'laptop' })).secret
}
const secret = await secretOfMine()

/** `told`: the secret its provider was shown, or why we refused. */
interface Asked { provider: string, sent: number, done: number, status: number, told: string }
const asked: Asked[] = []
let going = true

async function client(n: number) {
  for (let i = 0; going; i++) {
    const provider = NAMES[(n + i) % NAMES.length]
    const wait = i % 40 === n ? SLOW_MS : (i * 7) % 30
    const sent = performance.now()
    let status = 0, told = ''
    try {
      const r = await fetch(`${home}/${provider}/v1/chat/completions`, {
        method: 'POST', keepalive: false,
        headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json', connection: 'close', 'x-session-id': `s${(i * 13 + n) % 60}` },
        body: JSON.stringify({ model: 'm', messages: [{ role: 'user', content: String(wait) }] }),
      })
      status = r.status
      told = status === 200 ? (await r.json()).choices[0].message.content : r.headers.get('x-ix-reason') ?? await r.text()
    } catch (e) { status = 0; told = String(e) }
    asked.push({ provider, sent, done: performance.now(), status, told })
    await Bun.sleep(50)
  }
}

/** Whether the answer is the one of this setup. */
function fits(a: Asked, setup: Setup) {
  const accounts = setup.get(a.provider)
  if (!accounts) return a.status === 404
  return a.status === 200 && [...accounts.values()].some(s => a.told === `${a.provider} ${s}`)
}

/** The setups a request may have met: from the last that must have been in force when it was sent to the last that was begun before it ended. */
function met(a: Asked) {
  const from = changes.findLastIndex(c => c.inForce <= a.sent)
  return changes.slice(Math.max(from, 0)).filter((c, i) => i === 0 || c.begun <= a.done)
}

function judge(a: Asked) {
  if (a.status === 0 && gaps.some(g => a.done >= g.from && a.sent <= g.to)) return
  if (met(a).some(c => fits(a, c.setup))) return
  wrong.push(`after "${met(a).map(c => c.what).join('", "')}" ${a.provider} answered ${a.status} ${a.told}`)
}

/** Waits until every account of the setup has been used and every provider that is gone has been refused. */
async function seen(since: number) {
  const { what, setup } = changes.at(-1)!
  const missing = () => NAMES.flatMap(p => setup.has(p) ? [...setup.get(p)!.values()].map(s => `${p} ${s}`) : [`${p} is gone`])
    .filter(told => !asked.some(a => a.sent >= since && (told.endsWith(' is gone') ? told.startsWith(a.provider) && a.status === 404 : a.told === told)))
  for (const end = performance.now() + 10_000; missing().length; await Bun.sleep(20)) {
    if (performance.now() > end) { wrong.push(`after "${what}" nobody saw: ${missing().join(', ')}`); return }
  }
}

let made = 0
/** As long as a real one: `ix apply` tells a new secret by the end of it, and a short one shows none. */
const newSecret = () => `made-up-secret-${String(++made).padStart(4, '0')}`

/** One change that is possible now. */
function next(now: Setup): [string, Setup] {
  const setup = copyOf(now)
  const absent = NAMES.filter(p => !setup.has(p))
  const [provider, accounts] = pick([...setup])
  const [account] = pick([...accounts.keys()].map(a => [a]))
  switch (pick(['provider comes', 'provider goes', 'account comes', 'account goes', 'secret changes', 'secret changes'])) {
    case 'provider comes':
      if (!absent.length) break
      setup.set(absent[0], new Map([['Main', newSecret()]]))
      return [`${absent[0]} comes`, setup]
    case 'provider goes':
      if (setup.size === 1) break
      setup.delete(provider)
      return [`${provider} goes`, setup]
    case 'account comes': {
      const name = ['Main', 'Second', 'Third'].find(a => !accounts.has(a))
      if (!name) break
      setup.get(provider)!.set(name, newSecret())
      return [`${provider} gets the account ${name}`, setup]
    }
    case 'account goes':
      if (accounts.size === 1) break
      setup.get(provider)!.delete(account)
      return [`${provider} loses the account ${account}`, setup]
  }
  setup.get(provider)!.set(account, newSecret())
  return [`${provider} gets a new secret for ${account}`, setup]
}

const began = performance.now()
await apply('the beginning', new Map([['alpha', new Map([['Main', newSecret()]])]]))
await Bun.sleep(PATIENCE_MS)
const clients = Array.from({ length: 6 }, (_, n) => client(n))
let kills = 0
for (let round = 0; round < rounds; round++) {
  await (chance() < 0.5 ? apply : change)(...next(changes.at(-1)!.setup))
  const last = changes.at(-1)!
  if (chance() < 0.5) {
    // Sometimes before the gateway has noticed, sometimes after.
    await Bun.sleep(chance() * 1_200)
    await gateway.kill()
    kills++
    gateway = await new Gateway().ready()
    gaps.at(-1)!.to = performance.now()
    // Whoever starts reads what is there.
    last.inForce = Math.min(last.inForce, performance.now())
  }
  await Bun.sleep(last.inForce - performance.now())
  await seen(last.inForce)
}

// A secret can also change where it lies, without anybody telling the gateway: it looks every minute.
await apply('all secrets from files', changes.at(-1)!.setup)
await Bun.sleep(PATIENCE_MS)
const setup = copyOf(changes.at(-1)!.setup)
const [provider, accounts] = [...setup][0]
const [account] = [...accounts.keys()]
accounts.set(account, newSecret())
writeFileSync(secretFile(provider, account), accounts.get(account)!)
const turned = performance.now()
changes.push({ what: 'a secret file is written anew', setup, begun: turned, said: turned, inForce: turned + 60_000 + PATIENCE_MS, byApi: false })
while (performance.now() < changes.at(-1)!.inForce && !asked.some(a => a.told === `${provider} ${accounts.get(account)}`)) await Bun.sleep(50)
const noticed = performance.now()
await seen(noticed)

going = false
await Promise.all(clients)
await gateway.kill()
for (const v of vendors) await v.stop(true)
for (const a of asked) judge(a)

/** How long after `ix apply` had answered requests still went the old way. Only where no restart came between. */
const late = changes.slice(1, -1).flatMap((c, i) => {
  if (c.byApi || c.inForce < c.said + PATIENCE_MS) return []
  const old = asked.filter(a => a.sent >= c.said && a.sent < c.inForce && !fits(a, c.setup) && fits(a, changes[i].setup))
  return [old.length ? Math.max(...old.map(a => a.sent)) - c.said : 0]
}).sort((a, b) => a - b)
const cut = asked.filter(a => a.status === 0).length
console.log(`${rounds} changes, ${changes.filter(c => c.byApi).length} of them over the API, ${kills} kills, ${asked.length} requests, ${cut} of them cut by a kill, ${((performance.now() - began) / 1000).toFixed(0)} s`)
console.log(`the last request that still went the old way: median ${late[late.length >> 1]?.toFixed(0)} ms, at most ${late.at(-1)?.toFixed(0)} ms after ix apply had answered (${late.length} changes without a restart)`)
console.log(`a secret file written anew was used after ${((noticed - turned) / 1000).toFixed(0)} s`)
if (deaths.length) console.log(`died by itself: ${deaths.join('\n')}`)
if (wrong.length) console.log(`WRONG: ${wrong.length}\n${wrong.slice(0, 12).join('\n')}`)
else console.log('every request met a setup that was in force, and nothing failed because of a change')
process.exit(wrong.length || deaths.length ? 1 : 0)
