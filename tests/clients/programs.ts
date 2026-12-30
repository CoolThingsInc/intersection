// The real Claude Code, Codex, omp and OpenCode: how each is asked a question, and a home for each that our own script has
// set up. omp and OpenCode are here twice, because they can be set up in two ways.
import { Glob } from 'bun'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Computer, STORE } from '../connect/world'
import type { Product, Setup } from './product'
import { folder, plain, run, type Ran, type Running } from './sandbox'
import { BINARIES } from './versions'

export const ASK = 'Reply with the single word pong.'
/** The models of the played provider, as the common address calls them. Each speaks another format. */
export const OPUS = 'anthropic/claude-opus-5-6', HAIKU = 'anthropic/claude-haiku-5-5', GPT = 'openai/gpt-5.5', GROK = 'local/grok-4.5', GEMINI = 'google/gemini-3.8-flash'

export type Protocol = 'messages' | 'responses'
export type Program = {
  title: string
  /** What a person types. */
  command: string
  how: 'usual' | 'instead'
  /** The model for a test that does not care, and the format of it. */
  model: string
  protocol: Protocol
  /** `picture` is a file that a person shows with the question. */
  argv: (model: string, ask: string, picture?: string) => string[]
  env?: Record<string, string>
  /** How many requests one question may cost when only a person can lift the refusal. */
  most: number
  /** Refusals for which it has words of its own instead of ours. */
  hides?: string[]
}
/** Claude Code and Codex know a model without its maker, and the usual way of the others has our name before it. */
const bare = (model: string) => model.split('/').at(-1)!, ours = (model: string) => `acme/${model}`, theirs = (model: string) => model
const omp = (model: string, name: (model: string) => string) => ({ model, protocol: 'messages' as const, command: 'omp', argv: (model: string, ask: string, picture?: string) => ['-p', '--model', name(model), ...(picture ? [`@${picture}`] : []), ask] })
const opencode = (model: string, name: (model: string) => string) => ({ model, protocol: 'messages' as const, command: 'opencode', argv: (model: string, ask: string, picture?: string) => ['run', '--standalone', '--model', name(model), ...(picture ? ['--file', picture] : []), ask] })
export const PROGRAMS: Record<string, Program> = {
  claude: {
    title: 'Claude Code', command: 'claude', how: 'usual', model: OPUS, protocol: 'messages',
    // It has no word for a picture, but it can look at a file by itself.
    argv: (model, ask) => ['-p', '--model', bare(model), '--dangerously-skip-permissions', ask],
    // It repeats a refusal that may pass ten times and shows nothing meanwhile. Two are enough to see the end.
    env: { CLAUDE_CODE_MAX_RETRIES: '2' }, most: 2, hides: ['body_too_large'],
  },
  codex: {
    title: 'Codex', command: 'codex', how: 'usual', model: GPT, protocol: 'responses',
    argv: (model, ask, picture) => ['exec', '--skip-git-repo-check', '--dangerously-bypass-approvals-and-sandbox', '-m', bare(model), ...(picture ? [`--image=${picture}`] : []), ask], most: 1,
  },
  omp: { title: 'omp', how: 'usual', ...omp(OPUS, ours), most: 1 },
  // One question is a name for the session, asked of a small model.
  opencode: { title: 'OpenCode', how: 'usual', ...opencode(OPUS, ours), most: 4 },
  // In the place of the makers they know a model only when it is older than they are, and this one is. omp tries an address
  // that is not Anthropic's own with seven small questions.
  ompInstead: { title: 'omp, in the place of the makers', how: 'instead', ...omp(HAIKU, theirs), most: 8 },
  opencodeInstead: { title: 'OpenCode, in the place of the makers', how: 'instead', ...opencode(HAIKU, theirs), most: 4 },
}

/** Everything with our address or our key in it. The last two are written by our project script, for the project `support`. */
const IN_REPOSITORY = ['work/.claude/settings.json', 'work/opencode.json']
const SETTINGS = ['.claude/settings.json', '.codex/config.toml', '.omp/agent/models.yml', '.config/opencode/opencode.json', `${STORE}/key`, ...IN_REPOSITORY]

/** A computer on which the real programs can be found, for `line` to be typed on. */
export function computer(url: string, commands = Object.keys(BINARIES)) {
  const made = new Computer({ url }, '/bin/sh', { tools: [], path: '/usr/bin:/bin:/usr/sbin:/sbin' })
  for (const command of commands) made.program(command, `exec "${BINARIES[command]}" "$@"`)
  return made
}
/** What the script prints when all four work. */
export const ALL_WORK = /Claude Code +works, N s\n +Codex +works, N s\n +omp +works, N s\n +OpenCode +works, N s\n/
/** omp and OpenCode in the place of the two makers whose models they know. */
export const INSTEAD: Setup = { programs: { omp: { how: 'instead' }, opencode: { how: 'instead' } } }

/** A computer where the line has connected all four, and where the repository `work` belongs to the project `support`. */
async function connected(product: Product, setup?: Setup) {
  const made = computer(product.url), { text } = await made.type(await product.line(await product.newKey(), setup), ['enter'])
  if (!ALL_WORK.test(text)) throw new Error(text)
  await made.type('mkdir work && cd work && git init -q && git remote add origin git@github.com:acme/support.git')
  const { text: told, exit } = await made.run('connect/project/support', ['y'], { cwd: made.path('work') })
  if (exit !== 0) throw new Error(told)
  // It would go on answering for the home that is copied from here.
  await made.type('opencode service stop')
  return made
}

export type Place = { secret: string; url: string; project?: string }

/** One program with a copy of the home that our script has set up, warm caches and all. */
export class Seat {
  readonly home = join(folder(), 'home')
  readonly program: Program
  private last: Promise<unknown> = Promise.resolve()

  /** One for every program and way. */
  static async all(product: Product) {
    const homes = { usual: await connected(product), instead: await connected(product, INSTEAD) }
    return Object.fromEntries(Object.entries(PROGRAMS).map(([id, { how }]) => [id, new Seat(id, homes[how])]))
  }
  private constructor(id: string, private readonly template: Computer) {
    this.program = PROGRAMS[id]
    // macOS copies it without copying a byte.
    Bun.spawnSync(['cp', process.platform === 'darwin' ? '-cR' : '-R', template.home, this.home])
    // They have another address, the one of the recorder.
    this.forgetModels()
  }

  /** One thing at a time, because the settings are shared. */
  inTurn<T>(work: () => Promise<T>) {
    const mine = this.last.then(work, work)
    this.last = mine
    return mine
  }

  /** Writes the settings anew: this secret, this address, and in `work` this project. */
  settle({ secret, url, project = 'support' }: Place) {
    const { template, home } = this
    for (const path of SETTINGS) {
      if (!template.has(path)) continue
      const text = template.read(path).replaceAll(template.key, secret).replaceAll(template.gateway.url, url).replaceAll(template.home, home)
      mkdirSync(dirname(join(home, path)), { recursive: true })
      writeFileSync(join(home, path), IN_REPOSITORY.includes(path) ? text.replaceAll('support', project) : text)
    }
  }
  /** omp keeps a list of models for a day, and after a change of address its names are known to nobody. */
  private forgetModels() { for (const file of new Glob('.omp/agent/models.db*').scanSync({ cwd: this.home, dot: true })) rmSync(join(this.home, file)) }

  ask(ask: string, { model = this.program.model, more = [], picture, env, ...rest }: Running & { model?: string; more?: string[]; picture?: string } = {}): Promise<Ran> {
    const { command, argv } = this.program
    return run([BINARIES[command], ...more, ...argv(model, ask, picture)], { home: this.home, ...rest, env: { ...this.program.env, ...env } })
  }
}

/** The last line in which it printed `text`, with `{text}` for that, or its last line of all. */
export function shown({ out, err }: Ran, text: RegExp) {
  const lines = plain(`${out}\n${err}`).split('\n').filter(line => line.trim())
  const line = lines.findLast(line => text.test(line))
  return { found: line !== undefined, line: (line ?? lines.at(-1) ?? 'nothing').replace(text, '{text}').trim() }
}
