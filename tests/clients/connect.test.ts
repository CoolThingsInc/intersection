// The line from the console, typed on clean computers with the real programs and answered by the product itself. Every
// case with every shell is in tests/connect, against a stand-in; here is what only the real two can show.
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from 'bun:test'
import type { Computer } from '../connect/world'
import { Product } from './product'
import { ALL_WORK, computer, GEMINI, GPT, GROK, HAIKU, INSTEAD, PROGRAMS } from './programs'
import { realSettings, sweep } from './sandbox'
import { BINARIES } from './versions'

setDefaultTimeout(900_000)
const before = realSettings()
let product: Product, key: string, laptop: Computer
beforeAll(async () => {
  product = await Product.start()
  key = await product.newKey({ name: NAME })
  laptop = computer(product.url)
})
afterAll(async () => {
  await product.stop()
  sweep()
  expect(realSettings()).toEqual(before)
})

/** A name is what a person has typed, and it goes through a shell. */
const NAME = `Alice's "$(touch pwned)" laptop`
const REPOSITORY = 'mkdir work && cd work && git init -q && git remote add origin git@github.com:acme/support.git'
/** The settings as they are, without what the programs keep for themselves. */
const FILES = ['.claude/settings.json', '.codex/config.toml', '.codex/acme.config.toml', '.omp/agent/models.yml', '.omp/agent/config.yml', '.config/opencode/opencode.json']
const settings = (computer: Computer) => Object.fromEntries(FILES.filter(path => computer.has(path)).map(path => [path, computer.read(path)]))
const refused = async (secret: string) => (await fetch(`${product.url}/v1/models`, { headers: { authorization: `Bearer ${secret}` } })).headers.get('x-ix-reason')
/** What a person asks each program, and the models that were asked for because of it. The last one is written down a moment after its answer. */
async function asks(computer: Computer, key: string, command: string, cwd = computer.home, least = 1) {
  const had = (await product.requests(key)).length, { exit, text } = await computer.type(`${command} </dev/null`, undefined, cwd)
  if (exit !== 0) throw new Error(text)
  for (const until = performance.now() + 5000; ; await Bun.sleep(20)) {
    const rows = await product.requests(key), asked = rows.slice(0, rows.length - had).filter(({ model }) => model)
    if (asked.length >= least && asked.every(({ status }) => status !== 'running') || performance.now() > until) return asked
  }
}

test('one line connects the four programs, and only once', async () => {
  const line = await product.line(key), { text, exit } = await laptop.type(line, ['enter'])
  expect(text).toStartWith(`Acme: key "${NAME}"\n\n`)
  expect(text).toMatch(ALL_WORK)
  expect(exit).toBe(0)
  expect(laptop.has('pwned')).toBe(false)
  // This closes the window in the console, which now shows how each is set up.
  expect((await product.key(key)).devices).toEqual([expect.objectContaining({
    kind: 'computer', name: 'MacBook-Pro', tools: ['claude-code', 'codex', 'omp', 'opencode'], connect_id: expect.any(String),
    setup: expect.objectContaining({ name: 'acme', programs: { 'claude-code': expect.objectContaining({ on: true }), codex: expect.objectContaining({ on: true, how: 'default' }), omp: expect.objectContaining({ on: true, how: 'own' }), opencode: expect.objectContaining({ on: true, how: 'own' }) } }),
  })])

  expect(await computer(product.url).type(line, [])).toEqual({ exit: 1, text: 'This line has expired or was already used. Make a new one: HOST → Keys → your key → Connect.\n' })
})

test('the second time it only looks whether they work', async () => {
  const had = settings(laptop), { text, exit } = await laptop.run('connect', ['enter'])
  expect(text).toStartWith(`Acme: key "${NAME}", connected already\n`)
  expect(text).toMatch(ALL_WORK)
  expect(text).toEndWith('\nEverything is in place.\n')
  expect([exit, settings(laptop)]).toEqual([0, had])
  expect((await product.key(key)).devices.length).toBe(1)
})

test('without a word about a model each starts with one of ours', async () => {
  // omp and OpenCode have no other one here, and OpenCode would go to its makers.
  for (const command of ['claude -p x', 'codex exec --skip-git-repo-check x', 'omp -p x', 'opencode run --standalone x']) expect([command, (await asks(laptop, key, command)).length]).not.toEqual([command, 0])
})

test('a new line of the same key changes the secret', async () => {
  const old = laptop.key, { text, exit } = await laptop.type(await product.line(key), ['enter'])
  expect([exit, text]).toEqual([0, expect.stringMatching(ALL_WORK)])
  expect(laptop.key).not.toBe(old)
  expect([await refused(old), await refused(laptop.key)]).toEqual(['key_not_found', null])
  expect((await product.key(key)).devices.length).toBe(1)
})

test('a line lives for ten minutes', async () => {
  const line = await product.line(key)
  product.sql('UPDATE connect SET expires_ms = 1')
  expect((await computer(product.url).type(line, [])).text).toStartWith('This line has expired')
})

test('work in a repository counts as its project', async () => {
  await laptop.type(REPOSITORY)
  const cwd = laptop.path('work')
  expect((await laptop.run('connect/project/nothing', ['y'], { cwd })).text).toEndWith('There is no project "nothing". Nothing was changed.\n')
  expect((await laptop.run('connect/project/support', ['y'], { cwd })).text).toEndWith("Done. Commit them, and everyone's work here counts as support.\n")
  for (const { command, how, argv, model } of Object.values(PROGRAMS)) {
    if (how !== 'usual') continue
    const asked = await asks(laptop, key, `${command} ${argv(model, 'SCENE tools').map(word => `'${word}'`).join(' ')}`, cwd, 3)
    expect(asked.length).toBeGreaterThan(2)
    expect([command, ...new Set(asked.map(({ project }) => project?.id))]).toEqual([command, 'support'])
  }
})

test('nobody but an admin takes a repository from another project', async () => {
  const { id } = await product.person('bob@example.com'), bob = computer(product.url, ['claude'])
  await bob.type(await product.line(await product.newKey({ owner: { kind: 'person', id } })), ['enter'])
  await bob.type(REPOSITORY)
  expect((await bob.run('connect/project/search', ['y'], { cwd: bob.path('work') })).text).toEndWith('github.com/acme/support belongs to the project Support. An admin can move it. Nothing was changed.\n')
  expect(bob.has('work/.claude/settings.json')).toBe(false)
})

test('a key of a project with a money limit works in all four, and in no other project', async () => {
  const bot = computer(product.url), { text } = await bot.type(await product.line(await product.newKey({ name: 'Bot', owner: { kind: 'project', id: 'support' } })), ['enter'])
  expect(text).toMatch(ALL_WORK)
  await bot.type(REPOSITORY)
  expect((await bot.run('connect/project/support', ['y'], { cwd: bot.path('work') })).text).toEndWith('Key Bot always counts as Support. Nothing was changed.\n')
})

test('a key for one provider connects the programs that can use it', async () => {
  const some = computer(product.url), { text } = await some.type(await product.line(await product.newKey({ name: 'Only OpenAI', models: ['openai/*'] })), ['enter'])
  expect(text).toMatch(/^Claude Code: .*model.*\n/m)
  expect(text).toMatch(/\[-\] Claude Code .* Needs a model, see above\n/)
  expect(text).toMatch(/ +Codex +works, N s\n +omp +works, N s\n +OpenCode +works, N s\n/)
})

test('Claude Code works with a key that has only GPT once a model is chosen', async () => {
  const id = await product.newKey({ name: 'GPT for Claude Code', models: ['openai/*'] }), some = computer(product.url)
  const { text } = await some.type(await product.line(id, { programs: { 'claude-code': { model: GPT } } }), ['enter'])
  expect(text).toMatch(ALL_WORK)
  expect(JSON.parse(settings(some)['.claude/settings.json']).env).toMatchObject({ CLAUDE_CODE_MAX_CONTEXT_TOKENS: expect.stringMatching(/^\d+$/) })
  const asked = await asks(some, id, 'claude -p x')
  expect(asked.length).toBeGreaterThan(0)
  expect(asked.filter(({ status, model }) => status !== 'ok' || model !== 'gpt-5.5')).toEqual([])
})

test('what was chosen in the console is what each program asks for', async () => {
  const chosen = { programs: { 'claude-code': { model: HAIKU }, codex: { how: 'asked' }, omp: { model: GROK, fast: HAIKU }, opencode: { model: GEMINI } } }
  const id = await product.newKey(), some = computer(product.url), { text } = await some.type(await product.line(id, chosen), ['enter'])
  expect(text).toMatch(ALL_WORK)
  expect(Object.keys(settings(some))).toEqual(FILES.filter(path => path !== '.codex/config.toml'))
  const models = async (command: string) => (await asks(some, id, command)).map(({ model }) => model)
  expect(await models('claude -p x')).toContain('claude-haiku-5-5')
  expect(await models('codex -p acme exec --skip-git-repo-check x')).not.toEqual([])
  expect(await models('omp -p x')).toContain('grok-4.5')
  expect(await models('opencode run --standalone x')).toContain('gemini-3.8-flash')

  // The other way, chosen in the terminal, and one of them taken off.
  expect((await some.run('connect', ['down', 'right', 'down', 'right', 'down', 'right', 'enter'])).text).toMatch(ALL_WORK)
  expect((await product.key(id)).devices[0].setup?.programs).toMatchObject({ codex: { how: 'default' }, omp: { how: 'instead' }, opencode: { how: 'instead' } })
  expect((await some.run('connect/undo', ['y'], { more: 'omp' })).text).toBe('Take omp off Acme? [Y/n] y\nDone.\n')
  expect(Object.keys(settings(some))).toEqual(['.claude/settings.json', '.codex/config.toml', '.config/opencode/opencode.json'])
  expect((await product.key(id)).devices[0].setup?.programs?.omp?.on).toBe(false)
  expect(await models('claude -p x')).toContain('claude-haiku-5-5')
  await some.run('connect/undo', ['y'])
  expect(settings(some)).toEqual({})
})

test('a program that asks somebody else is not taken for a working one', async () => {
  const away = computer(product.url, ['claude'])
  away.program('claude', `export CLAUDE_CODE_USE_FOUNDRY=1 ANTHROPIC_FOUNDRY_BASE_URL=${product.provider.url} ANTHROPIC_FOUNDRY_API_KEY=x\nexec "${BINARIES.claude}" "$@"`)
  const { text, exit } = await away.type(await product.line(key), ['enter', ''])
  expect(text).toContain('Claude Code   answers, but not through Acme: its settings or your shell send it elsewhere')
  expect([exit, settings(away)]).toEqual([1, {}])
})

test('when the provider is to blame, everybody hears what it said', async () => {
  product.provider.refuse = { status: 401, type: 'authentication_error', message: 'This API key has been revoked.' }
  const blamed = computer(product.url)
  // Claude Code tries again and again, and says nothing. The minute after which that ends passes faster here.
  blamed.program('sleep', '[ "$1" != 60 ] || set -- 10\nexec /bin/sleep "$@"')
  const { text } = await blamed.type(await product.line(key, INSTEAD), ['enter', 'n'])
  product.provider.refuse = undefined
  for (const [title, provider] of [['Claude Code  ', 'anthropic'], ['Codex        ', 'openai'], ['omp          ', 'anthropic'], ['OpenCode     ', 'anthropic']]) {
    expect(text).toContain(`  ${title} failed: ${provider} does not accept the key of the account it was asked with. It said: authentication_error: This API key has been revoked. HOST/#requests/ixr_`)
  }
})

test('undo takes everything back', async () => {
  const { key: secret } = laptop, { text, exit } = await laptop.run('connect/undo', ['y'])
  expect([exit, text]).toEqual([0, 'Disconnect MacBook-Pro from Acme? [Y/n] y\nDone. Claude Code uses your own sign-in again.\n'])
  for (const left of Object.values(settings(laptop))) for (const ours of [secret, product.url, 'intersection', 'acme']) expect(left).not.toContain(ours)
  expect(await refused(secret)).toBe('key_not_found')
})
