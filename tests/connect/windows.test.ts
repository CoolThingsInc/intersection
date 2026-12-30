// The real Claude Code, Codex, omp and OpenCode on real Windows. Our line sets them up, and a played gateway answers them.
// What else they do with us is the same on every system, and tests/clients asks for that.
import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdirSync } from 'node:fs'
import { delimiter, dirname } from 'node:path'
import { sweep } from '../clients/sandbox'
import { Gateway, HAIKU } from './gateway'
import { Computer, SHELLS, WINDOWS } from './world'

setDefaultTimeout(600_000)
// They are large, so nobody else fetches them for this.
const BINARIES = WINDOWS ? (await import('../clients/versions')).BINARIES : {}
const acme = new Gateway(18228)
afterAll(async () => { await acme.stop(); sweep() })

/** Settings that a person may have already, with the ends of lines that Notepad writes, and one file without the last. */
const MINE: Record<string, string> = {
  '.claude/settings.json': '{\r\n  "permissions": { "allow": ["Bash(ls:*)"] }\r\n}',
  '.codex/config.toml': '# mine\r\nmodel_reasoning_effort = "low"\r\n\r\n[projects."C:\\\\work"]\r\ntrust_level = "trusted"',
  '.config/opencode/opencode.json': '\ufeff{\r\n  "share": "disabled"\r\n}\r\n',
  '.omp/agent/models.yml': 'providers:\r\n  groq:\r\n    baseUrl: https://groq.example.com/v1 # fast\r\n    apiKey: GROQ\r\n',
  // Codex asks GitHub for its plugins with git, and leaves that git behind when it has answered. It holds the outputs of Codex,
  // and here it gets no answer until the tests are over.
  '.gitconfig': `[url "${acme.url}/never/"]\r\n  insteadOf = https://github.com/openai/\r\n`,
}
const works = (text: string) => [...text.matchAll(/^ {2}(\S.*?) +works, N s$/gm)].map(([, title]) => title)
const ALL = ['Claude Code', 'Codex', 'omp', 'OpenCode']

for (const shell of WINDOWS ? SHELLS : []) test(`the real programs are connected by ${shell}, both ways, and get everything back`, async () => {
  const computer = new Computer(acme, shell, { tools: [], path: Object.values(BINARIES).map(dirname).join(delimiter) })
  for (const [path, text] of Object.entries(MINE)) computer.write(path, text)
  const mine = () => Object.fromEntries(Object.keys(MINE).map(path => [path, computer.read(path)]))
  // The screen is there to be read when something does not work.
  const first = await computer.run(`connect/${acme.code('Alice')}`, ['enter'])
  expect([first.text, works(first.text)]).toEqual([first.text, ALL])
  expect(acme.seen.some(({ path }) => path.startsWith('/never/'))).toBe(true)
  for (const [path, text] of Object.entries(mine())) expect([path, text.replaceAll('\r\n', '').includes('\n')]).toEqual([path, false])

  const key = acme.keys.get(computer.key)!
  key.setup = { ...key.setup, codex: { on: true, how: 'asked' }, omp: { on: true, how: 'instead' }, opencode: { on: true, how: 'instead' } }
  const second = await computer.run('connect', ['enter'])
  expect([second.text, works(second.text)]).toEqual([second.text, ALL])
  expect(computer.read('.codex/config.toml')).toBe(MINE['.codex/config.toml'])

  // omp asks its own bash for the project: the command in its settings is the one for macOS and Linux.
  mkdirSync(computer.path('work'))
  for (const words of [['init', '-q'], ['remote', 'add', 'origin', 'https://github.com/Acme/Support']]) await computer.start('git', words, computer.path('work'))
  await computer.run('connect/project/support', ['y'], { cwd: computer.path('work') })
  const from = acme.seen.length, said = await computer.start('omp', ['-p', '--no-session', '--model', HAIKU, 'Say pong.'], computer.path('work'))
  const projects = acme.seen.slice(from).filter(({ method, path }) => method === 'POST' && path.endsWith('/messages')).map(({ headers }) => headers['x-ix-project'])
  expect([said, projects.length > 0, new Set(projects)]).toEqual([said, true, new Set(['support'])])

  const undone = await computer.run('connect/undo', ['y'])
  expect([undone.exit, mine()]).toEqual([0, MINE])
  expect([computer.key, computer.has('.codex/acme.config.toml')]).toEqual(['', false])
})
test.skipIf(WINDOWS)('the real programs run in tests/clients on other systems', () => {})
