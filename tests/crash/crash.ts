// Kills the writing half of the gateway with SIGKILL, again and again, and asks the system's sqlite3 what is left:
// nothing that was reported as written may be missing, every total has to be the sum of the rows it claims to hold, and
// what a killed process still owed to the totals the next one has to add.
//   bun tests/crash/crash.ts one|two [ROUNDS] [SEED]
// `one`: a single process, killed also while it opens the file. `two`: an old and a new version side by side.
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const mode = process.argv[2] === 'two' ? 'two' : 'one'
const rounds = Number(process.argv[3] ?? 250)
let state = Number(process.argv[4] ?? 7)
/** A file grows with every round, and looking at a big one takes longer than killing. */
const ROUNDS_PER_FILE = 25

/** Mulberry32: the same seed kills at the same moments. */
function chance() {
  state = (state + 0x6d2b79f5) | 0
  let t = Math.imul(state ^ (state >>> 15), 1 | state)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
}
const between = (from: number, to: number) => from + chance() * (to - from)

class Gateway {
  readonly written: string[] = []
  /** Refusals beyond the sixty of a minute: counted, not written. */
  counted = 0
  done = false
  private readonly child
  private readonly read: Promise<void>
  private open = Promise.withResolvers<void>()

  constructor(data: string, name: string, count?: number) {
    this.child = Bun.spawn([program, data, name, ...(count ? [String(count)] : [])], { stdout: 'pipe', stderr: 'pipe' })
    this.read = this.listen()
  }

  private async listen() {
    let rest = ''
    const text = new TextDecoder()
    for await (const chunk of this.child.stdout) {
      const lines = (rest + text.decode(chunk, { stream: true })).split('\n')
      rest = lines.pop()!
      for (const line of lines) {
        if (line === 'READY') this.open.resolve()
        else if (line === 'DONE') this.done = true
        else if (line.startsWith('-')) this.counted++
        else this.written.push(line)
      }
    }
    this.open.resolve()
  }

  /** Until it takes requests, or has died. */
  ready() { return this.open.promise }

  /** What it said before it died by itself. Empty: it lived until now. */
  async kill() {
    const died = this.child.exitCode !== null
    this.child.kill('SIGKILL')
    await this.child.exited
    await this.read
    const said = await new Response(this.child.stderr).text()
    return died || said ? `exit ${this.child.exitCode}: ${said}` : ''
  }

  async end() {
    const code = await this.child.exited
    await this.read
    return code
  }
}

function sqlite(file: string, query: string) {
  const { stdout, stderr } = Bun.spawnSync(['sqlite3', '-cmd', '.timeout 5000', file, query], { maxBuffer: 1 << 30 })
  if (stderr.length) throw new Error(stderr.toString())
  return stdout.toString().split('\n').filter(Boolean)
}

/** Every row of one side that the other does not have. */
const differ = (a: string, b: string) => `SELECT * FROM (${a} EXCEPT ${b}) UNION ALL SELECT * FROM (${b} EXCEPT ${a})`
/** Requests that are in the totals: those of a process up to its last word about them, and all of one that has gone. */
const HELD = 'request LEFT JOIN instance ON instance.id = request.instance WHERE usage_state IS NOT NULL AND (nth IS NULL OR instance.id IS NULL OR nth <= counted)'
const OWED = 'SELECT count(*) FROM request JOIN instance ON instance.id = request.instance WHERE nth > counted'
const HOUR = 'request.started_ms - request.started_ms % 3600000'
const owed = (scope: number, owner: string) =>
  `SELECT ${scope}, ${owner}, ${HOUR}, sum(charge_cost), sum(charge_tokens) FROM ${HELD} AND ${owner} IS NOT NULL GROUP BY ${owner}, ${HOUR}`
const SPEND = differ('SELECT scope, subject, hour, cost, tokens FROM spend', `SELECT * FROM (${owed(0, 'key')} UNION ALL ${owed(1, 'person')} UNION ALL ${owed(2, 'project')})`)
const DAY = differ(
  'SELECT day, key, project, provider, model, sum(requests), sum(cost), sum(tokens) FROM day GROUP BY 1, 2, 3, 4, 5',
  `SELECT request.started_ms / 86400000, key, coalesce(project, ''), provider, model, count(*), sum(cost), sum(input + output) FROM ${HELD} GROUP BY 1, 2, 3, 4, 5`,
)

/** `57 3 0 1`: the first step of a scale, and how many answers fell on it and on those after it. */
const answers = "SELECT sum(value) FROM json_each('[' || replace(first_token, ' ', ',') || ']') WHERE key > 0"
const SPEEDS = differ(
  `SELECT day, key, project, provider, model, sum(coalesce((${answers}), 0)) FROM day GROUP BY 1, 2, 3, 4, 5`,
  `SELECT request.started_ms / 86400000, key, coalesce(project, ''), provider, model, coalesce(sum(first_token_us > 0), 0) FROM ${HELD} GROUP BY 1, 2, 3, 4, 5`,
)

/** Most die young. Some live to bring the totals up to date by themselves, once a second. */
const life = (young: number) => (chance() < 0.1 ? between(900, 1_500) : between(0, young))

/** What is wrong with the file. `written` has to be in it. */
function look(file: string, written: Iterable<string>) {
  const wrong: string[] = []
  const tables = sqlite(file, "SELECT count(*) FROM sqlite_master WHERE name IN ('request', 'spend', 'day')")[0]
  const must = [...written]
  if (tables !== '3') return must.length ? [`${must.length} written and no tables`] : []
  // One transaction, so that a living process does not write between the questions.
  const [sound, ...rows] = sqlite(file, `PRAGMA integrity_check; BEGIN; SELECT 'spend', * FROM (${SPEND}) LIMIT 5; SELECT 'day', * FROM (${DAY}) LIMIT 5; SELECT 'speeds', * FROM (${SPEEDS}) LIMIT 5; COMMIT;`)
  if (sound !== 'ok') wrong.push(sound)
  wrong.push(...rows)
  const kept = new Set(sqlite(file, 'SELECT id FROM request WHERE response_bytes IS NOT NULL'))
  const lost = must.filter(id => !kept.has(id))
  if (lost.length) wrong.push(`${lost.length} lost, the first is ${lost[0]}`)
  return wrong
}

const root = mkdtempSync(join(tmpdir(), 'ix-crash-'))
// From the local disk: a checkout can lie on a network one, and a program whose pages come from there late dies of SIGBUS.
const program = join(root, 'ix-crash')
copyFileSync(join(import.meta.dir, '../../out/ix-crash'), program)
const wrong: string[] = []
const deaths: string[] = []
let kept = 0, kills = 0, early = 0, looks = 0
const began = performance.now()

/** The file as a crash of the whole computer would leave it: a copy, because sqlite3 tidies up what it opens. */
function after(data: string) {
  const copy = join(root, 'copy.db')
  for (const end of ['', '-wal', '-shm']) rmSync(copy + end, { force: true })
  if (!existsSync(join(data, 'ix.db'))) return
  for (const end of ['', '-wal']) if (existsSync(join(data, `ix.db${end}`))) copyFileSync(join(data, `ix.db${end}`), copy + end)
  return copy
}

for (let from = 0; from < rounds; from += ROUNDS_PER_FILE) {
  const data = join(root, String(from))
  const file = join(data, 'ix.db')
  const all: string[] = []
  const names = mode === 'two' ? ['old', 'new'] : ['only']
  const live = names.map(name => new Gateway(data, name))
  const stop = async (i: number, round: number) => {
    const said = await live[i].kill()
    if (said) deaths.push(`round ${round}, ${names[i]}: ${said}`)
    all.push(...live[i].written)
    kills++
    return live[i].written
  }
  for (let round = from; round < Math.min(from + ROUNDS_PER_FILE, rounds); round++) {
    if (mode === 'one') {
      if (chance() < 0.2) { early++; await Bun.sleep(between(0, 20)) } else { await live[0].ready(); await Bun.sleep(life(80)) }
      const fresh = await stop(0, round)
      const copy = after(data)
      wrong.push(...(copy ? look(copy, fresh) : fresh.length ? ['no file'] : []).map(w => `round ${round}: ${w}`))
      looks++
      live[0] = new Gateway(data, 'only')
      continue
    }
    if (round === from) await Promise.all(live.map(g => g.ready()))
    await Bun.sleep(life(120))
    // The real sqlite3 reads while both write.
    if (round % 5 === 0) { wrong.push(...look(file, live.flatMap(g => [...g.written])).map(w => `round ${round}, alive: ${w}`)); looks++ }
    const whom = [[0], [1], [0, 1]][Math.floor(chance() * 3)]
    for (const i of whom) await stop(i, round)
    for (const i of whom) live[i] = new Gateway(data, names[i])
  }
  for (const i of names.keys()) await stop(i, rounds)
  // The last one ends as it should: everything it took is there.
  const last = new Gateway(data, 'last', 3_000)
  const code = await last.end()
  if (code !== 0 || !last.done) wrong.push(`the clean end was not clean: exit ${code}`)
  if (last.written.length + last.counted !== 3_000 - unfinished(3_000)) wrong.push(`the clean end wrote ${last.written.length} and counted ${last.counted}`)
  const more = Number(sqlite(file, "SELECT coalesce(sum(more), 0) FROM request WHERE id LIKE 'last-%'")[0])
  if (more !== last.counted) wrong.push(`${last.counted} refusals were only counted, the journal speaks of ${more}`)
  all.push(...last.written)
  wrong.push(...look(file, all).map(w => `at the end of file ${from}: ${w}`))
  const owed = Number(sqlite(file, OWED)[0])
  if (owed) wrong.push(`at the end of file ${from}: ${owed} requests are in no total`)
  looks++
  kept += all.length
  rmSync(data, { recursive: true, force: true })
}
rmSync(root, { recursive: true, force: true })

/** Requests of `src/main.blood` that never end. */
function unfinished(count: number) {
  let n = 0
  for (let i = 0; i < count; i++) if (i % 7 !== 3 && i % 11 === 5) n++
  return n
}

const seconds = (performance.now() - began) / 1000
console.log(`${mode}: ${kills} kills in ${rounds} rounds${early ? `, ${early} at a random moment of the start` : ''}, ${kept} records reported as written, ${looks} looks with sqlite3, ${seconds.toFixed(0)} s`)
if (deaths.length) console.log(`died by themselves: ${deaths.length}\n${deaths.slice(0, 5).join('\n')}`)
if (wrong.length) console.log(`WRONG: ${wrong.length}\n${wrong.slice(0, 10).join('\n')}`)
else console.log('nothing lost, every total is the sum of its rows, and nothing is owed')
process.exit(wrong.length || deaths.length ? 1 : 0)
