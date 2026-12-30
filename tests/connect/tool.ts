// Plays Claude Code, Codex, omp or OpenCode for the scripts: finds its settings where the real one does, reads them with
// a strict parser, sends the question and prints what comes back the way the real one prints it. The real ones are in
// tests/clients.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Format } from '../clients/speak'

// Settings of the four tools as far as the scripts write them. A file of another shape fails the case, as it should.
type Words = Record<string, string>
type Claude = { model?: string; env?: Words }
type Codex = {
  model?: string; model_context_window?: number; model_provider?: string; profiles?: Record<string, unknown>
  model_providers?: Record<string, { base_url: string; env_key?: string; auth?: { command: string; args: string[] } }>
}
type Omp = { providers?: Record<string, { baseUrl: string; apiKey: string; api?: string; headers?: Words; discovery?: { type: 'proxy' } }> } | null
type Roles = { modelRoles?: Words } | null
type Listed = { data: { id: string; supported_endpoint_types: string[] }[] }
type OpenCode = {
  model?: string
  providers?: Record<string, { package?: string; settings?: Words; headers?: Words; models?: Record<string, { package?: string; settings?: Words }> }>
  provider?: Record<string, { options?: { baseURL?: string; apiKey?: string; headers?: Words } }>
}

const [tool, ...args] = process.argv.slice(2)
const WINDOWS = process.platform === 'win32'
const HOME = (WINDOWS ? process.env.USERPROFILE : process.env.HOME) ?? '/', VERSION = process.env.VERSION ?? ''

const text = (path: string) => existsSync(path) ? readFileSync(path, 'utf8') : ''
const flag = (name: string) => args.includes(name) ? args[args.indexOf(name) + 1] : undefined
const run = (...argv: string[]) => Bun.spawnSync(argv, { stderr: 'ignore' }).stdout.toString().trim()
const older = (than: string) => Bun.semver.order(`${VERSION}.0.0`.split('.').slice(0, 3).join('.'), than) < 0
function die(words: string, stream: 'log' | 'error' = 'error'): never { console[stream](words); process.exit(1) }
/** A command in the settings of omp. On Windows omp has a bash inside of it, which windows.test.ts asks for the same. Here it
    is played, because there every program that is started takes its time: the key, or the project of this repository. */
function command(line: string) {
  if (!WINDOWS) return run('/bin/sh', '-c', line)
  const [, file] = /^cat ~\/(.*)$/.exec(line) ?? []
  if (file) return text(join(HOME, file)).trim()
  let folder = process.cwd()
  while (!existsSync(join(folder, '.git')) && dirname(folder) !== folder) folder = dirname(folder)
  return /x-ix-project: *([a-z0-9-]*)/.exec(text(join(folder, '.claude/settings.json')))?.[1] ?? ''
}

/** Where a question in each format goes, after the address that a program knows. */
const PLACES: Record<Format, (model: string) => string> = {
  messages: () => '/messages', responses: () => '/responses', chat: () => '/chat/completions', gemini: model => `/models/${model}:streamGenerateContent?alt=sse`,
}

/** Sends the question. The answer's word is empty and `message` is not when the gateway refuses. */
async function ask(address: string, format: Format, headers: Words, model: string) {
  const url = address + PLACES[format](model)
  const answer = await fetch(url, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ model, stream: true }) })
    .catch(() => die(`Error: cannot connect to ${url}`))
  const raw = await answer.text()
  const message: string = answer.ok ? '' : JSON.parse(raw).error.message
  return { status: answer.status, raw, message, word: /pong/.exec(raw)?.[0] ?? '' }
}

async function claude() {
  const { model, env = {} }: Claude = JSON.parse(text(join(process.env.CLAUDE_CONFIG_DIR ?? join(HOME, '.claude'), 'settings.json')) || '{}')
  if (!env.ANTHROPIC_BASE_URL) die('Not logged in · Please run /login', 'log')
  const headers = { authorization: `Bearer ${env.ANTHROPIC_AUTH_TOKEN}`, 'user-agent': 'claude-cli/2.1.357 (external, sdk-cli)' }
  const { status, message, word } = await ask(`${env.ANTHROPIC_BASE_URL}/v1`, 'messages', headers, flag('--model') ?? model ?? env.ANTHROPIC_DEFAULT_OPUS_MODEL ?? 'claude-opus-5-6')
  if (message) die(`${status === 401 ? 'Failed to authenticate. ' : ''}API Error: ${status} ${message}`, 'log')
  console.log(word)
}

async function codex() {
  const folder = process.env.CODEX_HOME ?? join(HOME, '.codex'), profile = flag('-p')
  const read = (name: string) => Bun.TOML.parse(text(join(folder, name))) as Codex
  const base = read('config.toml')
  const reserved = ['openai', 'ollama', 'lmstudio', 'amazon-bedrock'].filter(name => base.model_providers?.[name])
  if (reserved.length) die(`Error loading config.toml: model_providers contains reserved built-in provider IDs: \`${reserved}\`. Built-in providers cannot be overridden.`)
  if (profile && base.profiles?.[profile]) die(`Error loading config.toml: --profile \`${profile}\` cannot be used while config.toml contains legacy [profiles.${profile}]`)
  const over = profile ? read(`${profile}.config.toml`) : {}, config = { ...base, ...over, model_providers: { ...base.model_providers, ...over.model_providers } }
  const provider = config.model_providers[config.model_provider ?? ''] ?? die('ERROR: Not logged in')
  const key = provider.auth ? run(provider.auth.command, ...provider.auth.args) : process.env[provider.env_key ?? ''] ?? ''
  const { message, word } = await ask(provider.base_url, 'responses', { authorization: `Bearer ${key}`, 'user-agent': 'codex_exec/0.165.0' }, flag('-m') ?? config.model ?? 'gpt-6.3-astra')
  if (message) die(`2026-12-24T00:00:00Z ERROR codex_models_manager: failed to refresh available models: ${message}\nuser\n${args.at(-1)}\nERROR: ${message}\nERROR: ${message}`)
  console.error(`user\n${args.at(-1)}\ncodex\n${word}`)
  console.log(word)
}

/** Who the person has a key for besides us, in a variable that omp and OpenCode know. */
const elsewhere = ['groq', 'anthropic'].filter(maker => process.env[`${maker.toUpperCase()}_API_KEY`])

async function omp() {
  const folder = process.env.PI_CODING_AGENT_DIR ?? join(HOME, '.omp/agent'), file = join(folder, 'config.yml')
  if (args[0] === 'config') return ompConfig(folder, file)
  const settings = Bun.YAML.parse(text(join(folder, 'models.yml')) || text(join(folder, 'models.yaml'))) as Omp
  const secret = (value: string) => value.startsWith('!') ? command(value.slice(1)) : process.env[value] || value
  const roles = (Bun.YAML.parse(text(file)) as Roles)?.modelRoles ?? {}

  /** Every model that it can ask, with the format it takes for it. A provider with a list of its own tells more. */
  const known: { id: string; provider: string; format: Format }[] = elsewhere.map(provider => ({ id: 'llama', provider, format: 'chat' }))
  const ask_as = (provider: string) => {
    const { baseUrl, apiKey, headers = {} } = settings!.providers![provider], all: Words = { authorization: `Bearer ${secret(apiKey)}`, 'user-agent': 'omp/19.7.1' }
    for (const [name, value] of Object.entries(headers)) if (secret(value)) all[name] = secret(value)
    return { headers: all, address: /\/v1$/.test(baseUrl) ? baseUrl : `${baseUrl}/v1` }
  }
  for (const [provider, { discovery }] of Object.entries(settings?.providers ?? {})) {
    if (!discovery) { known.push({ id: '', provider, format: provider === 'anthropic' ? 'messages' : 'responses' }); continue }
    const { headers, address } = ask_as(provider), list: Listed = await fetch(`${address}/models`, { headers }).then(answer => answer.ok ? answer.json() as Promise<Listed> : { data: [] })
    for (const { id, supported_endpoint_types: types } of list.data) known.push({ id, provider, format: types.includes('anthropic') ? 'messages' : types.includes('openai') ? 'chat' : 'responses' })
  }
  if (args[0] === 'models') return console.log(JSON.stringify({ models: ['apple', ...known.map(({ provider }) => provider)].map(provider => ({ provider })) }))

  const named = flag('--model') ?? roles.default ?? die('No models available'), [provider, ...rest] = named.split('/'), model = rest.join('/')
  const found = known.find(known => known.provider === provider && ['', model].includes(known.id)) ?? die(settings?.providers?.[provider] ? `Model not found: ${named}` : `No API key found for ${provider}`)
  const { headers, address } = ask_as(provider), { status, raw, message, word } = await ask(address, found.format, headers, model)
  console.error('Working...')
  if (message) die(found.format === 'messages' ? `${status} ${raw}` : `${status} ${message} (type=x param=y)`)
  console.log(word)
}

/** `omp config`. Version 18 writes the file anew and forgets the comments in it, 19 leaves the rest as it is. */
function ompConfig(folder: string, file: string) {
  const [, action, key, value] = args
  if (action === 'path') return console.log(folder)
  if (key !== 'modelRoles') die(`Unknown setting: ${key}`)
  const all = (Bun.YAML.parse(text(file)) ?? {}) as { modelRoles?: Words }
  if (action === 'get') return console.log(JSON.stringify({ key, value: all.modelRoles ?? {}, type: 'record', description: '' }, null, 2))
  const roles = action === 'set' ? JSON.parse(value) as Words : undefined
  const lines = roles ? `modelRoles:\n${Object.entries(roles).map(([role, model]) => `  ${role}: ${model}\n`).join('')}` : ''
  if (older('19.0.0')) {
    const { modelRoles: _, ...rest } = all
    writeFileSync(file, (Object.keys(rest).length ? `${Bun.YAML.stringify(rest, null, 2)}\n` : '') + lines || '{}\n')
  } else {
    const before = text(file), had = /^modelRoles:.*\n(?:[ \t]+.*\n)*/m
    writeFileSync(file, (had.test(before) ? before.replace(had, lines) : before.replace(/^\{\}\n$/, '') + lines) || '{}\n')
  }
  console.log(`✓ ${action} ${key}`)
}

async function opencode() {
  const folder = process.env.OPENCODE_CONFIG_DIR || join(process.env.XDG_CONFIG_HOME ?? join(HOME, '.config'), 'opencode')
  const formats: Record<string, Format> = { anthropic: 'messages', responses: 'responses', 'openai-compatible': 'chat', google: 'gemini' }
  // Of these two the second wins, and an entry in the new format hides an old one of the same file.
  const configs = ['opencode.json', 'opencode.jsonc'].map(file => Bun.JSONC.parse(text(join(folder, file)) || '{}') as OpenCode)
  const root = configs.map(({ model }) => model).findLast(Boolean)
  const mine = configs.flatMap(({ providers = {} }) => Object.entries(providers).flatMap(([id, { models = {} }]) => Object.keys(models).map(model => `${id}/${model}`)))
  if (args[0] === 'models') return console.log([...mine, 'opencode/big-pickle', ...elsewhere.map(maker => `${maker}/llama`)].join('\n'))

  const named = flag('--model') ?? root ?? 'opencode/big-pickle', [id, ...rest] = named.split('/'), model = rest.join('/')
  if (id === 'opencode') return console.log('pong from opencode.ai')
  const found: { baseURL?: string; apiKey?: string; headers: Words; format: Format } = { headers: {}, format: id === 'anthropic' ? 'messages' : 'responses' }
  for (const config of configs) {
    const entry = config.providers?.[id], old = config.provider?.[id], own = entry?.models?.[model]
    // A provider of our own lists its models, and one that is not there yet cannot be asked.
    if (entry?.package) { if (!own) die(`Error: Model unavailable: ${named}`); found.format = formats[(own.package ?? entry.package).split('/').at(-1)!] }
    Object.assign(found, entry?.settings ?? (entry ? {} : old?.options), own?.settings, { headers: { ...found.headers, ...(entry ? entry.headers : old?.options?.headers) } })
  }
  const { baseURL = die(`Error: Model unavailable: ${named}`), apiKey = '', format } = found
  const key = apiKey.replace(/\{file:~\/(.*)\}/, (_, path) => text(join(HOME, path)).trim())
  const headers: Words = { ...found.headers, ...(format === 'messages' ? { 'x-api-key': key } : format === 'gemini' ? { 'x-goog-api-key': key } : { authorization: `Bearer ${key}` }) }
  const { message, word } = await ask(baseURL, format, headers, model)
  if (message) die(`Error: ${message}`)
  console.error(`\n> build · ${model}`)
  console.log(word)
}

/** The program that quill.sh describes. */
async function quill() {
  const { model, providers }: { model: string; providers: Record<string, { url: string; keyFile: string }> } = JSON.parse(text(join(HOME, '.config/quill/settings.json')))
  const [name, ...rest] = (flag('--model') ?? model).split('/'), { url, keyFile } = providers[name]
  const { message, word } = await ask(url, 'chat', { authorization: `Bearer ${text(keyFile).trim()}` }, rest.join('/'))
  if (message) die(message)
  console.log(word)
}

const work = { claude, codex, omp, opencode, quill }[tool as 'claude']
if (process.env.ACTS === 'alone') console.log('pong')
else if (process.env.ACTS === 'silent') process.exit(3)
else if (process.env.ACTS === 'foreign') { writeFileSync(2, Buffer.from('error: \x84\xa0\xab\xad\n', 'latin1')); process.exit(1) }
else if (process.env.ACTS === 'leaves') {
  // Codex does that on Windows: what it has started goes on after it, and has its outputs too.
  Bun.spawn([process.execPath, '-e', 'setTimeout(() => {}, 15_000)'], { cwd: dirname(process.execPath), stdin: 'ignore', stdout: 'inherit', stderr: 'inherit', detached: true }).unref()
  await work()
} else if (process.env.ACTS) {
  // Nobody hears a word of what it has asked.
  if (process.env.ACTS === 'again') { console.log = console.error = () => {}; process.exit = () => new Promise<never>(() => {}) as never; void work() }
  process.on('SIGTERM', () => {})
  setTimeout(() => {}, 1_000_000)
} else await work()
