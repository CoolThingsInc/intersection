// Ten thousand of everything goes through a running gateway that has ten thousand keys: people from a setup file and
// from a directory, small changes without a pause, copies, and old rows that have to go. Requests run all the while.
// Whoever holds the database keeps the scribe from writing, and when that lasts too long, the gateway ends itself
// with every running answer. So nobody may hold it for long, and no request may fail or be missing afterwards.
//   bun tests/crash/crowd.ts [HOW_MANY] [PART OF A NAME, to run only the steps that are called so]
// The gateway is the real ./out/ix. The provider is made up, and everybody listens on 127.0.0.1 only.
import { Database } from 'bun:sqlite'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const many = Number(process.argv[2] ?? 10_000), only = process.argv[3] ?? ''
/** The scribe bears 30 seconds. Whoever comes near this needs smaller pieces. */
const MOST_MS = 5_000
/** All or nothing, so it cannot be divided: it watches the clock and steps back after ten seconds. */
const WHOLE_MS = 12_000
const repo = join(import.meta.dir, '../..')

// Whoever stops this program must not leave its gateway running.
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => process.exit(1))
const root = mkdtempSync(join(tmpdir(), 'ix-crowd-'))
/** The gateway and whatever runs beside it. */
const started: Bun.Subprocess[] = []
// However this ends, nothing of it stays behind.
process.once('exit', () => {
  for (const child of started) child.kill('SIGKILL')
  rmSync(root, { recursive: true, force: true })
})
// From the local disk: a checkout can lie on a network one, and a program whose pages come from there late dies of SIGBUS.
const program = join(root, 'ix')
copyFileSync(join(repo, 'out/ix'), program)
const data = join(root, 'data')
mkdirSync(data)

const vendor = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(req) {
    if (req.method !== 'POST') return Response.json({ object: 'list', data: [{ id: 'm', object: 'model' }] })
    await req.text()
    await Bun.sleep(20)
    return Response.json({
      id: 'chatcmpl-1', object: 'chat.completion', created: 1, model: 'm',
      choices: [{ index: 0, message: { role: 'assistant', content: 'Yes.' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    })
  },
})
const spare = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response() })
const port = spare.port
await spare.stop(true)
const home = `http://127.0.0.1:${port}`
/** Whatever else begins with IX_ would be refused as an unknown setting. An empty IX_PRICES_URL: nothing is fetched. */
const env = { PATH: process.env.PATH, HOME: process.env.HOME, IX_LISTEN: String(port), IX_DATA: data, IX_ASSETS: repo, IX_PRICES_URL: '' }

let log = ''
async function start() {
  const child = Bun.spawn([program, 'serve'], { env, stdout: 'ignore', stderr: 'pipe' })
  started.push(child)
  log = ''
  const open = Promise.withResolvers<void>()
  void (async () => {
    const text = new TextDecoder()
    for await (const chunk of child.stderr) {
      log += text.decode(chunk, { stream: true })
      if (log.includes('ix: ready')) open.resolve()
    }
    open.resolve()
  })()
  await open.promise
  if (!log.includes('ix: ready')) throw new Error(`the gateway did not start: ${log}`)
  return child
}

/** Runs the program beside the gateway, as somebody in the container would. */
async function beside(...args: string[]) {
  const run = Bun.spawn([program, ...args], { env, stdout: 'pipe', stderr: 'pipe', timeout: 120_000 })
  started.push(run)
  const [out, trouble, code] = await Promise.all([new Response(run.stdout).text(), new Response(run.stderr).text(), run.exited])
  if (code !== 0) throw new Error(`ix ${args[0]} ended with ${code ?? 'no answer in two minutes'}: ${(out + trouble).slice(0, 600)}`)
}

let cookie = ''
/** As the owner's browser does it, or a directory with its token. */
async function call(method: string, path: string, body?: unknown, token?: string) {
  const headers: Record<string, string> = { origin: home, 'content-type': 'application/json' }
  if (token) headers.authorization = `Bearer ${token}`
  else headers.cookie = cookie
  const r = await fetch(home + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await r.text()
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${text.slice(0, 600)}`)
  if (!token) cookie = r.headers.get('set-cookie')?.split(';')[0] ?? cookie
  return text && JSON.parse(text)
}

/** Longer than the scribe bears. */
const LONG_MS = 15_000
/** Does `work` over and over, `atOnce` at a time and without a pause. */
async function withoutEnd(atOnce: number, work: (n: number) => Promise<unknown>) {
  const until = performance.now() + LONG_MS
  let next = 0
  await Promise.all(Array.from({ length: atOnce }, async () => { while (performance.now() < until) await work(next++) }))
  return next
}

// An installation with a past: many keys, old requests and old spending, and a process that died in the middle of its work.
const before = await start()
// The link comes a moment after the port is open, and with its end it is whole.
const link = () => /#setup\/([A-Z0-9]+)\s/.exec(log)?.[1]
for (const end = performance.now() + 10_000; !link() && performance.now() < end;) await Bun.sleep(20)
if (!link()) throw new Error(`no link for the first owner after ten seconds: ${log}`)
const { me } = await call('POST', '/api/setup', { code: link(), name: 'Alice', email: 'alice@example.com', password: 'made up for this test' })
await call('POST', '/api/providers', { name: 'alpha', address: `http://127.0.0.1:${vendor.port}`, formats: ['chat'], billing: 'free', account: { name: 'Main', secret: 'made-up-secret' } })
const key = await call('POST', '/api/keys', { name: 'Test', owner: { kind: 'person', id: me.id } })
const { secret } = await call('POST', `/api/keys/${key.id}/devices`, { name: 'laptop' })
const directory = (await call('POST', '/api/tokens', { name: 'Directory', role: 'admin', scim: true })).secret
before.kill('SIGTERM')
await before.exited
const db = new Database(join(data, 'ix.db'))
db.exec('PRAGMA busy_timeout = 10000')
const DAY = 86_400_000
/** As many as one process can have running. */
const died = 1024
db.transaction(() => {
  const row = db.prepare(`INSERT INTO request(id, started_ms, instance, key, device, project_from, provider, family, billing, method, path, model, stream, client, ip, session, request_bytes, recorded, state)
    VALUES(?, ?, ?, ?, '', 0, 'alpha', 'm', 2, 'POST', '/v1/chat/completions', 'm', 0, '', '', '', 1, 0, ?)`)
  for (let i = 0; i < 30 * many; i++) row.run(`old-${i}`, Date.now() - 420 * DAY + i, 'gone', key.id, 1)
  for (let i = 0; i < died; i++) row.run(`cut-${i}`, Date.now() - DAY + i, 'gone', key.id, 0)
  const teams = db.prepare('INSERT INTO project(id, name, created_ms) VALUES(?, ?, 1)')
  for (let i = 0; i < 50; i++) teams.run(`team-${i}`, `Team ${i}`)
  const keys = db.prepare('INSERT INTO key(id, name, owner_kind, owner, enabled, created_ms) VALUES(?, ?, ?, ?, 1, 1)')
  const devices = db.prepare(`INSERT INTO device(id, key, kind, name, sha256, tail, created_ms) VALUES(?, ?, 1, 'Server', ?, ?, 1)`)
  for (let i = 0; i < many; i++) {
    keys.run(`key_${i}`, `Key ${i}`, i % 2, i % 2 ? me.id : `team-${i / 2 % 50}`)
    devices.run(`dev_${i}`, `key_${i}`, new Bun.CryptoHasher('sha256').update(`key ${i}`).digest(), String(i).padStart(4, '0').slice(-4))
  }
  const spent = db.prepare('INSERT INTO spend(scope, subject, hour, cost, tokens) VALUES(0, ?, ?, 1, 1)')
  const then = Date.now() - 500 * DAY
  for (let i = 0; i < 20 * many; i++) spent.run(`gone-${i % 500}`, then + Math.floor(i / 500) * 3_600_000)
})()
const count = (query: string) => db.query<{ n: number }, []>(query).get()?.n ?? 0

/** What another process sees of the database, looking every few milliseconds. */
interface Seen {
  /** The longest time in which nobody else could have written. */
  held: number
  /** The longest time in which the scribe wrote nothing, though requests came all the time. */
  silent: number
}
const watcher = new Worker(URL.createObjectURL(new Blob([`
  import { Database } from 'bun:sqlite'
  let db, seen = { held: 0, silent: 0 }, free = 0, wrote = 0, last
  self.onmessage = ({ data }) => {
    if (data.path) { db = new Database(data.path); db.exec('PRAGMA busy_timeout = 0'); look() }
    else { postMessage(seen); seen = { held: 0, silent: 0 }; free = wrote = performance.now() }
  }
  function look() {
    let now = performance.now()
    try { db.exec('BEGIN IMMEDIATE'); db.exec('ROLLBACK'); free = performance.now() } catch { if (free) seen.held = Math.max(seen.held, now - free) }
    try {
      const { n } = db.prepare('SELECT max(seq) AS n FROM request').get()
      now = performance.now()
      if (n !== last) { last = n; wrote = now } else if (wrote) seen.silent = Math.max(seen.silent, now - wrote)
    } catch {}
    setTimeout(look, 3)
  }
`], { type: 'application/javascript' })))
function seen(): Promise<Seen> {
  const { promise, resolve } = Promise.withResolvers<Seen>()
  watcher.onmessage = e => resolve(e.data)
  watcher.postMessage({})
  return promise
}

const gateway = await start()
await call('POST', '/api/session', { email: 'alice@example.com', password: 'made up for this test' })
const wrong: string[] = []
let answered = 0, slowest = 0, going = true
async function client() {
  while (going) {
    const sent = performance.now()
    try {
      const r = await fetch(`${home}/alpha/v1/chat/completions`, {
        method: 'POST', headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
        body: '{"model":"m","messages":[{"role":"user","content":"Really?"}]}',
      })
      const text = await r.text()
      if (r.status === 200) answered++
      else wrong.push(`a request was answered with ${r.status}: ${text.slice(0, 200)}`)
    } catch (e) {
      wrong.push(`a request got no answer: ${e}`)
      if (gateway.exitCode !== null) return
    }
    slowest = Math.max(slowest, performance.now() - sent)
    await Bun.sleep(30)
  }
}
const clients = Array.from({ length: 24 }, client)
watcher.postMessage({ path: join(data, 'ix.db') })

const lines: string[][] = [['', 'took', 'database held', 'scribe silent', 'slowest answer']]
async function during(what: string, work: () => Promise<unknown>, most = MOST_MS) {
  if (gateway.exitCode !== null || !what.includes(only)) return
  await seen()
  slowest = 0
  const from = performance.now()
  try { await work() } catch (e) { wrong.push(`${what}: ${e}`) }
  const took = performance.now() - from
  const { held, silent } = await seen()
  if (Math.max(held, silent) > most) wrong.push(`${what}: nobody could write for ${held.toFixed(0)} ms, the scribe wrote nothing for ${silent.toFixed(0)} ms`)
  if (gateway.exitCode !== null) wrong.push(`${what}: the gateway ended with ${gateway.exitCode}: ${log.slice(-300)}`)
  const line = [what, `${(took / 1000).toFixed(1)} s`, ...[held, silent, slowest].map(ms => `${ms.toFixed(0)} ms`)]
  lines.push(line)
  console.log(line.join(' | '))
}

await during('nothing else', () => Bun.sleep(5_000))
await during(`a setup file with ${many} people`, async () => {
  const file = join(root, 'setup.json')
  writeFileSync(file, JSON.stringify({
    people: { items: Array.from({ length: many }, (_, i) => ({ email: `file${i}@example.com`, name: `Person ${i}`, role: 'member', limits: [{ usd: 5, per: 'month' }] })) },
    projects: { items: Array.from({ length: many / 10 }, (_, i) => ({ id: `file-${i}`, name: `Project ${i}`, limits: [{ usd: 50, per: 'month' }] })) },
  }))
  try { await beside('apply', '--yes', file) } catch (e) {
    // On a slow computer that is the right answer.
    if (!String(e).includes('too much at once')) throw e
    console.log('ix apply stepped back, because it would have kept others from writing for too long')
  }
}, WHOLE_MS)
await during('people of a directory without a pause', () => withoutEnd(8, i => call('POST', '/scim/v2/Users', {
  schemas: ['urn:ietf:params:scim:schemas:core:2.0:User'], userName: `scim${i}@example.com`, displayName: `Scim ${i}`,
  emails: [{ value: `scim${i}@example.com`, primary: true }], active: true,
}, directory)))
// A rule about the group, or its members would only be written down and nobody would get another role.
await call('POST', '/api/sign-in', { name: 'Okta', issuer: 'https://okta.example.com', client_id: 'made-up', rules: [{ group: 'everybody', role: 'viewer' }] })
/** Everybody but Alice, who stays an owner because there is no other one. */
const viewers = () => count(`SELECT count(*) AS n FROM person WHERE role = 'viewer'`)
let group = ''
await during('everybody into a group of the directory', async () => {
  const members = db.query<{ value: string }, []>('SELECT id AS value FROM person WHERE deleted_ms IS NULL').all()
  group = (await call('POST', '/scim/v2/Groups', { schemas: ['urn:ietf:params:scim:schemas:core:2.0:Group'], displayName: 'everybody', members }, directory)).id
})
if (group && viewers() !== count('SELECT count(*) - 1 AS n FROM person')) wrong.push(`only ${viewers()} people have the role of the group`)
await during('the group goes', () => call('DELETE', `/scim/v2/Groups/${group}`, undefined, directory))
if (group && viewers()) wrong.push(`${viewers()} people have kept the role of a group that is gone`)
await during('small changes without a pause', () => withoutEnd(16, i =>
  call('PATCH', `/api/keys/${key.id}`, { limits: [{ unit: 'tokens', amount: 1_000_000_000 + i, period: 'day' }] })))
await during('three copies', async () => { for (let i = 0; i < 3; i++) { await beside('backup', join(root, `copy-${i}.db`)) } })
await during('the settings change for everybody', async () => {
  const { member_limit_nusd: was } = await call('GET', '/api/settings')
  await call('PATCH', '/api/settings', { member_limit_nusd: 7_000_000_000 })
  await call('PATCH', '/api/settings', { member_limit_nusd: was })
})

going = false
await Promise.all(clients)
if (gateway.exitCode === null) {
  // Everything that ended is written within a second or two, and a second later it is in the sums.
  const since = `started_ms > ${Date.now() - DAY / 2}`
  for (const end = performance.now() + 10_000; count('SELECT sum(requests) AS n FROM day') < answered && performance.now() < end;) await Bun.sleep(100)
  const kept = count(`SELECT count(*) AS n FROM request WHERE state = 1 AND ${since}`), counted = count('SELECT sum(requests) AS n FROM day')
  if (kept !== answered || counted !== answered) wrong.push(`${answered} requests were answered, ${kept} are in the journal and ${counted} in the sums`)
  const old = count(`SELECT count(*) AS n FROM request WHERE id LIKE 'old-%'`), spent = count(`SELECT count(*) AS n FROM spend WHERE subject LIKE 'gone-%'`)
  const cut = count(`SELECT count(*) AS n FROM request WHERE id LIKE 'cut-%' AND state = 0`)
  console.log(`of ${30 * many} old requests ${old} are left, of ${20 * many} old sums ${spent}; ${died - cut} of ${died} requests of a dead process are marked`)
  if (old === 30 * many || spent === 20 * many || cut) wrong.push('old rows stay, or requests of a dead process still run')
}
console.log(`${answered} requests were answered and counted`)
await seen()
watcher.terminate()
gateway.kill('SIGTERM')
await gateway.exited
await vendor.stop(true)
if (wrong.length) console.log(`WRONG: ${wrong.length}\n${wrong.slice(0, 12).join('\n')}`)
process.exit(wrong.length ? 1 : 0)
