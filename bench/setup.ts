// Gives a gateway its providers and BENCH_KEYS keys with limits that a run never reaches. The harness calls it, see main.go.
//   bun setup.ts bifrost        before the first start: writes the settings file
//   bun setup.ts intersection   after the first start: does what an owner does in the console
import { readFileSync, writeFileSync } from 'node:fs'

const { BENCH_DIR, BENCH_URL, BENCH_UPSTREAM, BENCH_LOG, BENCH_KEYS_FILE, BENCH_KEYS } = process.env as Record<string, string>
const numbers = Array.from({ length: Number(BENCH_KEYS) }, (_, i) => String(i + 1).padStart(3, '0'))
const save = (keys: string[]) => writeFileSync(BENCH_KEYS_FILE!, `${keys.join('\n')}\n`)

function bifrost() {
  const config = JSON.parse(readFileSync(`${import.meta.dir}/targets/bifrost.config.json`, 'utf8'))
  const { budgets: [budget], rate_limits: [rate], virtual_keys: [key] } = config.governance
  const secret = (n: string) => `${key.value}-${n}`
  config.governance = {
    budgets: numbers.map((n) => ({ ...budget, id: `${budget.id}-${n}`, virtual_key_id: `${key.id}-${n}` })),
    rate_limits: numbers.map((n) => ({ ...rate, id: `${rate.id}-${n}` })),
    virtual_keys: numbers.map((n) => ({ ...key, id: `${key.id}-${n}`, name: `${key.name}-${n}`, value: secret(n), rate_limit_id: `${rate.id}-${n}` })),
  }
  writeFileSync(`${BENCH_DIR}/config.json`, JSON.stringify(config, null, 2))
  save(numbers.map(secret))
}

async function intersection() {
  let cookie = ''
  async function call(method: string, path: string, body: unknown) {
    const headers = { origin: BENCH_URL!, cookie, 'content-type': 'application/json' }
    const r = await fetch(BENCH_URL + path, { method, headers, body: JSON.stringify(body) })
    const text = await r.text()
    if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${text}`)
    cookie = r.headers.get('set-cookie')?.split(';')[0] ?? cookie
    return JSON.parse(text)
  }
  const link = () => /#setup\/([A-Z0-9]+)/.exec(readFileSync(BENCH_LOG!, 'utf8'))?.[1]
  let code = link()
  for (const end = performance.now() + 10_000; !code && performance.now() < end; code = link()) await Bun.sleep(20)
  if (!code) throw new Error(`no link for the first sign-in in ${BENCH_LOG}`)
  await call('POST', '/api/setup', { code, name: 'Alice', email: 'alice@example.com', password: 'made up for this bench' })
  for (const [name, preset] of [['OpenAI', 'openai'], ['Anthropic', 'anthropic']]) {
    await call('POST', '/api/providers', { name, preset, address: BENCH_UPSTREAM, account: { name: 'Main', secret: 'sk-made-up-0001' } })
  }
  // Keys of a project: all keys of one person together get no more places than one of these.
  const { id: project } = await call('POST', '/api/projects', { name: 'Bench' })
  const keys: string[] = []
  for (const n of numbers) {
    const key = await call('POST', '/api/keys', {
      name: `Bench ${n}`, owner: { kind: 'project', id: project },
      // A million dollars and a trillion tokens a month, as in Bifrost.
      limits: [{ unit: 'nusd', amount: 1e15, period: 'month' }, { unit: 'tokens', amount: 1e12, period: 'month' }],
    })
    keys.push((await call('POST', `/api/keys/${key.id}/devices`, { name: 'bench' })).secret)
  }
  save(keys)
}

async function litellm() {
  const keys: string[] = []
  for (const n of numbers) {
    const r = await fetch(`${BENCH_URL}/key/generate`, {
      method: 'POST', headers: { authorization: 'Bearer sk-bench', 'content-type': 'application/json' },
      body: JSON.stringify({ key_alias: `bench-${n}`, max_budget: 1e6, budget_duration: '30d', tpm_limit: 1e12, rpm_limit: 1e9 }),
    })
    if (!r.ok) throw new Error(`key ${n}: ${r.status} ${await r.text()}`)
    keys.push(((await r.json()) as { key: string }).key)
  }
  save(keys)
}

const what = { bifrost, intersection, litellm }[process.argv[2]!]
if (!what) throw new Error('Usage: bun setup.ts bifrost|intersection|litellm')
await what()
