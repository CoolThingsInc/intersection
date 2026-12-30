// Both setup scripts against a stand-in gateway, each case on a computer of its own and with one expectation for the two.
// Whole files and whole screens are compared. The four tools are played by tool.ts; the installed ones are in tests/clients.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { chmodSync, cpSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { Gateway, GEMINI, GPT, HAIKU, joined, LLAMA, MODELS, OPUS, words, type Key, type Kind } from './gateway'
import { folder, realSettings, sweep } from '../clients/sandbox'
import { ABSENT, CLOSED, Computer, CTRL_C, kindOf, lineOf, RUNTIMES, SHELLS, shown, STORE, TOOLS, WINDOWS, type Answer } from './world'
import before010 from './version-0.1.0.json'

setDefaultTimeout(600_000)
const acme = new Gateway(18220), beta = new Gateway(18222, 'Beta', { messages: '/anthropic', responses: '/openai/v1' }), unnamed = new Gateway(18226, 'Intersection')
let before: Record<string, string>
beforeAll(() => { before = realSettings() })
afterAll(() => { for (const gateway of [acme, beta, unnamed]) gateway.stop(); sweep() })

/** A line that ends with a space, as far as a window tells. */
const SPACE = WINDOWS ? '' : ' '
/** A `sleep` for which a minute has so many seconds. It keeps count of the minutes. */
const minutesOf = (seconds: number) => `[ "$1" = 60 ] || exec /bin/sleep "$@"\necho 60 >>"$HOME/minutes"\nexec /bin/sleep ${seconds}`
const LINE = 'HOST → Keys → your key → Connect.'
const COPIES = `Your files as they were: ~/${STORE}/backup/DATE\n`
const CONNECTED = '\nConnected. Restart the programs that are open.\n'
const QUESTION = 'Which programs should use it?\n\n'

const SAID: Record<string, string> = { claude: 'Claude Code 2.1.357', codex: 'Codex 0.165.0', omp: 'omp 19.7.1', opencode: 'OpenCode 2.6.7' }
const TITLES: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', omp: 'omp', opencode: 'OpenCode' }
const WAYS: Record<string, string> = { claude: 'Goes through Acme, not your Claude sign-in', codex: 'Always goes through Acme', omp: 'Shows models from Acme as acme/…', opencode: 'Shows models from Acme as acme/…' }
const row = (tool: string, says = WAYS[tool], box = 'x') => `  [${box}] ${SAID[tool].padEnd(21)} ${says}\n`
const stays = (tool: string) => row(tool, 'Stays as it is', ' ')
const rows = (...tools: string[]) => tools.map(tool => row(tool)).join('')
const works = (...tools: string[]) => tools.map(tool => `  ${TITLES[tool].padEnd(13)} works, N s\n`).join('')

const HEADER = `x-ix-project: "!sed -n \\"s/.*x-ix-project: *\\\\([a-z0-9-]*\\\\).*/\\\\1/p\\" \\"$(git rev-parse --show-toplevel)/.claude/settings.json\\""`
const pretty = (value: object) => `${JSON.stringify(value, null, 2)}\n`
const claude = (more: object = {}, env: object = {}) => pretty({ env: { ANTHROPIC_BASE_URL: 'HOST', ANTHROPIC_AUTH_TOKEN: 'KEY', ...env }, ...more })
const codexTop = (as = 'acme', more = '') => `# intersection\nmodel_provider = "${as}"\n${more}`
const codexTable = (as = 'acme', here = 'Acme') => `# intersection
[model_providers.${as}]
name = "${here}"
base_url = "HOST/v1"
wire_api = "responses"
auth = { command = ${WINDOWS ? '"cmd", args = ["/d", "/c", "type", ' : '"cat", args = ['}"/HOME/${STORE}/key"] }
`
const codex = (as = 'acme', more = '') => `${codexTop(as, more)}\n${codexTable(as)}`
const indented = (text: string, margin: string) => text.replace(/^(?=.)/gm, margin)
const own = (as = 'acme', margin = '  ') => indented(`# intersection
"${as}":
  baseUrl: HOST/v1
  api: openai-responses
  apiKey: "!cat ~/${STORE}/key"
  headers:
    ${HEADER}
  compat:
    thinkingFormat: openai
  discovery:
    type: proxy
`, margin)
const instead = (margin = '  ') => indented(`# intersection
anthropic:
  baseUrl: HOST
  apiKey: "!cat ~/${STORE}/key"
  headers:
    ${HEADER}
# intersection
openai:
  baseUrl: HOST/v1
  api: openai-responses
  apiKey: "!cat ~/${STORE}/key"
  headers:
    ${HEADER}
`, margin)
const omp = (entries: string) => `providers: # intersection\n${entries}`
const roles = (main: string, fast?: string) => `modelRoles:\n  default: ${main}\n${fast ? `  smol: ${fast}\n` : ''}`
const APIKEY = `{file:~/${STORE}/key}`
const PACKAGE = '@opencode/ai/providers/'
/** Our provider in OpenCode with every model of the key. */
const provider = {
  name: 'Acme', package: `${PACKAGE}openai/responses`, settings: { baseURL: 'HOST/v1', apiKey: APIKEY }, discovery: { format: 'openrouter' },
  models: {
    [OPUS]: { package: `${PACKAGE}anthropic` }, [HAIKU]: { package: `${PACKAGE}anthropic` }, [GPT]: {}, [LLAMA]: { package: `${PACKAGE}openai-compatible` },
    [GEMINI]: { package: `${PACKAGE}google`, settings: { baseURL: 'HOST/v1beta' } },
  },
}
const opencode = (model = `acme/${OPUS}`, as = 'acme') => pretty({ providers: { [as]: provider }, model })
const replaced = { settings: { baseURL: 'HOST/v1', apiKey: APIKEY } }
/** What a clean computer has afterwards. */
const FILES = {
  '.claude/settings.json': claude(), '.codex/config.toml': codex(), '.config/opencode/opencode.json': opencode(),
  '.omp/agent/config.yml': roles(`acme/${OPUS}`), '.omp/agent/models.yml': omp(own()),
}

/** Settings a person already has: other formatting, other providers, other secrets. */
const MINE = {
  '.claude/settings.json': '{\n\t"permissions": { "allow": ["Bash(ls:*)"], "deny": [] },\n\t"env": {\n\t\t"FOO": "ж \\u00e9",\n\t\t"ANTHROPIC_BASE_URL": "https:\\/\\/old.example.com",\n\t\t"ANTHROPIC_AUTH_TOKEN": "sk-old-0123456789abcdef"\n\t},\n\t"n": 1.0\n}',
  '.codex/config.toml': '# mine\nmodel_provider = "azure" # work\nmodel = "gpt-5.5"\nnotes = """\n[not a table]\nmodel_provider = "text"\n"""\n\n[model_providers.azure]\nname = "Azure"\nbase_url = "https://azure.example.com/v1"\nenv_key = "AZURE"\n\n[projects."/work"]\ntrust_level = "trusted"\n',
  '.config/opencode/opencode.json': '{"model":"anthropic/claude-opus-5-6","provider":{"anthropic":{"options":{"baseURL":"https://old.example.com/v1"},"models":{"mine":{"name":"Mine"}}}}}\n',
  '.omp/agent/models.yml': '# mine\nproviders:\n   groq:\n      baseUrl: https://groq.example.com/v1 # fast\n      apiKey: GROQ\n\nfallbackImageCountBudget: 50\n',
}
/** The same with ours in them. */
const BOTH = {
  '.claude/settings.json': MINE['.claude/settings.json'].replace('"https:\\/\\/old.example.com"', '"HOST"').replace('sk-old-0123456789abcdef', 'KEY'),
  '.codex/config.toml': `${codexTop()}${MINE['.codex/config.toml'].replace('model_provider = "azure"', '# intersection switched this off: model_provider = "azure"')}\n${codexTable()}`,
  '.config/opencode/opencode.json': MINE['.config/opencode/opencode.json'].replace(/\}\n$/, `,"providers":{"acme":${JSON.stringify(provider)}}}\n`),
  '.omp/agent/models.yml': MINE['.omp/agent/models.yml'].replace('providers:\n', `providers:\n${own('acme', '   ')}`),
}
/** omp and OpenCode in the place of the two makers. The entry of OpenCode 1 stays the one it is. */
const BOTH_INSTEAD = {
  ...BOTH,
  '.config/opencode/opencode.json': `{"model":"anthropic/claude-opus-5-6","provider":{"anthropic":{"options":{"baseURL":"HOST/v1","apiKey":"${APIKEY}"},"models":{"mine":{"name":"Mine"}}}},"providers":{"openai":${JSON.stringify(replaced)}}}\n`,
  '.omp/agent/models.yml': MINE['.omp/agent/models.yml'].replace('providers:\n', `providers:\n${instead('   ')}`),
}
const fill = (computer: Computer, files: Record<string, string>) => { for (const [path, text] of Object.entries(files)) computer.write(path, text) }

/** A connected computer. */
async function connected(shell: string, files: Record<string, string> = {}, options = {}, name = 'Alice', key: Partial<Key> = {}) {
  const computer = new Computer(acme, shell, options)
  fill(computer, files)
  const { exit, text } = await computer.run(`connect/${acme.code(name, key)}`, ['enter'])
  expect([exit, exit ? text : '']).toEqual([0, ''])
  return computer
}

for (const name of ABSENT) test.skip(`${name} is not on this computer`, () => {})
for (const shell of SHELLS) describe.concurrent(shell, () => {
  const kind = kindOf(shell), sh = kind === 'sh', UNDO = `Undo:  ${lineOf(kind, 'HOST/connect/undo')}\n`
  /** Connects while a minute has so many seconds. */
  const quickly = (computer: Computer, code: string, seconds: number, answers: Answer[]) => {
    if (!sh) return computer.play(acme.script('connect', code, kind).replace('$minute_ms = 60000', `$minute_ms = ${seconds * 1000}`), answers)
    computer.program('sleep', minutesOf(seconds))
    return computer.run(`connect/${code}`, answers)
  }

  describe.concurrent('a clean computer', () => {
    for (const runtime of sh ? Object.keys(RUNTIMES) : ['itself']) test(`is connected and disconnected, JSON by ${runtime}`, async () => {
      const computer = new Computer(acme, shell, { runtime }), code = acme.code('Alice laptop')
      const connect = await computer.run(`connect/${code}`, ['enter'])
      expect(connect).toEqual({ exit: 0, text: `Acme: key "Alice laptop"\n\n${QUESTION}${rows(...TOOLS)}\n${works(...TOOLS)}${CONNECTED}${UNDO}` })
      expect(computer.files()).toEqual(FILES)
      expect(computer.store()).toEqual(['changes.json', 'key'])
      if (WINDOWS) for (const path of ['.claude/settings.json', `${STORE}/key`, `${STORE}/changes.json`]) expect(computer.rights(path)).toEqual([expect.stringMatching(new RegExp(`\\\\${process.env.USERNAME}:(\\(I\\))?\\(F\\)$`, 'i'))])
      else expect([STORE, '.claude/settings.json', ...sh ? [`${STORE}/key`, `${STORE}/changes.json`] : []].map(path => computer.mode(path))).toEqual(['700', '600', ...sh ? ['600', '600'] : []])
      // The key is nowhere a neighbour or a scrollback could show it, and it is told which tools work and how.
      expect(connect.text + computer.arguments()).not.toContain(computer.key)
      const { tools, setup, called } = acme.keys.get(computer.key)!
      expect({ tools, setup, called }).toEqual({
        tools: ['claude-code', 'codex', 'omp', 'opencode'], called: 'acme',
        setup: { 'claude-code': { on: true }, codex: { on: true, how: 'default' }, omp: { on: true, how: 'own' }, opencode: { on: true, how: 'own' } },
      })
      expect(acme.codes.has(code)).toBe(false)

      const { key } = computer
      expect(await computer.run('connect/undo', ['y'])).toEqual({ exit: 0, text: 'Disconnect MacBook-Pro from Acme? [Y/n] y\nDone. Claude Code uses your own sign-in again.\n' })
      expect(computer.files()).toEqual({})
      expect(acme.keys.has(key)).toBe(false)
      expect(computer.leftovers()).toEqual([])
    })

    test('asks each program in the format of the model', async () => {
      const computer = await connected(shell), from = acme.seen.length
      for (const model of Object.keys(MODELS)) {
        await computer.start('omp', ['-p', '--model', `acme/${model}`, 'x'])
        await computer.start('opencode', ['run', '--model', `acme/${model}`, 'x'])
      }
      const asked = acme.seen.slice(from).filter(({ method, headers }) => method === 'POST' && JSON.stringify(headers).includes(computer.key)).map(({ path }) => path)
      const gemini = `/v1beta/models/${GEMINI}:streamGenerateContent`
      expect(asked).toEqual(['/v1/messages', '/v1/messages', '/v1/messages', '/v1/messages', '/v1/responses', '/v1/responses', '/v1/chat/completions', '/v1/chat/completions', '/v1/chat/completions', gemini])
    })
  })

  test('the documentation shows what a person sees', async () => {
    const computer = new Computer(unnamed, shell, { tools: ['claude', 'codex'] })
    const { text } = await computer.run(`connect/${unnamed.code('Alice laptop')}`, ['enter'])
    const page = readFileSync(`${import.meta.dir}/../../tools/docs/facts/output/connect.txt`, 'utf8')
    expect(text).toBe(page.replace('https://ix.example.com', 'HOST').replace(/Undo: .*\n/, UNDO).replace(/\d+\.\d s$/gm, 'N s'))
  })

  describe.concurrent('the list', () => {
    test('is walked with arrows and switched with the space bar', async () => {
      const computer = new Computer(acme, shell)
      // Up from the first is the last. The way of the third turns twice and is the first one again, then once more.
      const { text } = await computer.run(`connect/${acme.code('Alice')}`, ['up', 'space', 'up', 'right', 'right', 'right', 'down', 'down', 'down', 'right', 'enter'])
      const chosen = row('claude') + row('codex', 'Goes through Acme only with codex -p acme') + row('omp', 'Shows models from Acme as anthropic/… and openai/…') + stays('opencode')
      expect(text).toBe(`Acme: key "Alice"\n\n${QUESTION}${chosen}\n${works('claude', 'codex', 'omp')}${CONNECTED}${UNDO}`)
      expect(computer.files()).toEqual({ '.claude/settings.json': claude(), '.codex/acme.config.toml': codex(), '.omp/agent/config.yml': roles(OPUS), '.omp/agent/models.yml': omp(instead()) })
      expect(acme.keys.get(computer.key)?.setup?.opencode).toEqual({ on: false, how: 'own' })
    })

    test('is switched with digits, and left without a change', async () => {
      const computer = new Computer(acme, shell), code = acme.code('Alice')
      const { text, exit } = await computer.run(`connect/${code}`, ['3', '9', '1', '3', 'x', 'q'])
      expect([exit, text]).toEqual([0, `Acme: key "Alice"\n\n${QUESTION}${row('claude', 'Stays as it is', ' ')}${row('codex')}${row('omp').replace(' ', '>')}${row('opencode')}\nup/down move   space on or off   right how   d what changes   enter go on   q leave\n\nNothing was changed.\n`])
      expect([computer.files(), computer.store(), acme.codes.has(code), computer.leftovers()]).toEqual([{}, [], true, []])
    })

    test('is typed in numbers where a terminal has no arrows', async () => {
      const computer = new Computer(acme, shell, { env: { TERM: 'dumb' } })
      const ran = await computer.run(`connect/${acme.code('Alice')}`, ['4 1', 'h2', 'd', ''])
      // Outside of Windows PowerShell shows a typed line again with every letter when the terminal can do nothing.
      const text = ran.text.replace(/(go on: ).*?(4 1|h2|d)$/gm, '$1$2')
      const list = (...lines: string[]) => lines.map((line, i) => `${i + 1} ${line.slice(2)}`).join('') + '\n'
      const ask = (answer: string) => `Numbers to switch, h and a number for how, d for what changes, q to leave, or Enter to go on:${answer ? ` ${answer}` : SPACE}\n`
      const switched = [row('claude', 'Stays as it is', ' '), row('codex'), row('omp'), stays('opencode')], turned = [switched[0], row('codex', 'Goes through Acme only with codex -p acme'), ...switched.slice(2)]
      expect(text).toStartWith(`Acme: key "Alice"\n\n${QUESTION}${list(...TOOLS.map(tool => row(tool)))}${ask('4 1')}\n${list(...switched)}${ask('h2')}\n${list(...turned)}${ask('d')}\n\n~/.codex/acme.config.toml\n  + # intersection\n`)
      expect(text).toEndWith(`${list(...turned)}${ask('')}\n${works('codex', 'omp')}${CONNECTED}${UNDO}`)
      expect(Object.keys(computer.files())).toEqual(['.codex/acme.config.toml', '.omp/agent/config.yml', '.omp/agent/models.yml'])
      if (!sh) return
      // The same without the program that sets a terminal up.
      const bare = new Computer(acme, shell, { tools: ['codex'] })
      bare.remove('stty')
      expect((await bare.run(`connect/${acme.code('Alice')}`, [''])).text).toContain(`1 ${row('codex').slice(2)}      Not installed: Claude Code, omp and OpenCode\n\n${ask('')}\n${works('codex')}`)
    })

    test('leaves nothing behind, whatever the way out', async () => {
      for (const answers of [['enter'], ['q'], [CTRL_C], ['d', CTRL_C]]) {
        const computer = new Computer(acme, shell, { tools: ['omp'] })
        await computer.run(`connect/${acme.code('Alice')}`, answers)
        expect([answers, computer.leftovers()]).toEqual([answers, []])
      }
    })

    test.skipIf(!sh)('leaves the terminal as it was, whatever the way out', async () => {
      // `pendin` is set by the system itself whenever a terminal goes back to lines, until the next key.
      const modes = 'modes() { stty -a | sed "s/-*pendin//"; }; before=$(modes); trap : INT; LINE; [ "$before" = "$(modes)" ] && echo same || echo other'
      for (const answers of [['enter'], ['q'], [CTRL_C], ['d', CTRL_C]]) {
        const computer = new Computer(acme, shell, { tools: ['codex'] })
        const { text } = await computer.type(modes.replace('LINE', `curl -fsS ${acme.url}/connect/${acme.code('Alice')} | sh`), answers)
        expect([answers, text.trimEnd().split('\n').at(-1), computer.leftovers()]).toEqual([answers, 'same', []])
      }
      // Nobody is there any more to see the terminal, but the temporary files are ours.
      const closed = new Computer(acme, shell, { tools: ['codex'] }), code = acme.code('Alice')
      await closed.run(`connect/${code}`, ['down', CLOSED])
      await Bun.sleep(500)
      expect([closed.leftovers(), closed.files(), acme.codes.has(code)]).toEqual([[], {}, true])
    })

    test('has one line for each program in every window', async () => {
      const names = { Acme: 80, 'Общество с ограниченной ответственностью «Ромашка»': 60, 深圳市腾讯计算机系统有限公司: 50 }
      const width = (line: string) => [...line].reduce((sum, letter) => sum + (letter >= '\u3000' ? 2 : 1), 0)
      for (const [name, columns] of Object.entries(names)) {
        const computer = new Computer(acme, shell, { columns }), code = acme.code('Alice', { called: 'romashka', setup: { omp: { how: 'instead', model: OPUS } } })
        const { text } = await computer.play(acme.script('connect', code, kind).replaceAll('Acme', name), ['down', 'down', 'space', 'space', 'q'])
        const list = text.split(QUESTION)[1].split('\n\n')[0].split('\n')
        expect([name, ...list.map(line => line.slice(0, 11))]).toEqual([name, '  [x] Claud', '  [x] Codex', '> [x] omp 1', '  [x] OpenC'])
        expect(list.filter(line => width(line) > columns)).toEqual([])
        expect(list[2]).toEndWith('…')
      }
    })

    test('says why a program cannot be chosen', async () => {
      const computer = new Computer(acme, shell), needs = 'Needs a model, see above'
      const { text } = await computer.run(`connect/${acme.code('Guest', { models: { [OPUS]: 'messages' } })}`, ['2', 'enter'])
      expect(text).toStartWith(`Acme: key "Guest"\n\nCodex: No model of this key was made for Codex. Choose the one it should use.\n\n${QUESTION}${row('claude')}${row('codex', needs, '-')}${row('omp')}${row('opencode')}\n${works('claude', 'omp', 'opencode')}`)
      expect(computer.has('.codex')).toBe(false)
      // Not what the person chose, so the console does not hear that it is off.
      expect(Object.keys(acme.keys.get(computer.key)!.setup!)).toEqual(['claude-code', 'omp', 'opencode'])
      const nothing = await new Computer(acme, shell).run(`connect/${acme.code('Nobody', { models: {} })}`, ['enter'])
      const why = TOOLS.map(tool => `${TITLES[tool]}: ${TITLES[tool]} cannot work with any model that this key may use. The settings of the key can allow others.\n`)
      expect(nothing).toEqual({ exit: 0, text: `Acme: key "Nobody"\n\n${why.join('')}\n${QUESTION}${TOOLS.map(tool => row(tool, needs, '-')).join('')}\nNo program is chosen. Nothing was changed.\n` })
    })

    test('takes a program off that has lost its models, and brings it back with them', async () => {
      const computer = await connected(shell, MINE), key = acme.keys.get(computer.key)!, { '.codex/config.toml': theirs } = MINE
      key.models = { [OPUS]: 'messages' }
      const { text } = await computer.run('connect', ['enter'])
      expect(text).toContain(`${row('claude')}${row('codex', 'Needs a model, see above. Goes back to how it was', '-')}`)
      expect(computer.read('.codex/config.toml')).toBe(theirs)
      key.models = MODELS
      expect((await computer.run('connect', ['enter'])).text).toContain(rows(...TOOLS))
      expect(computer.files()).toEqual(BOTH)
    })
  })

  describe.concurrent('a choice', () => {
    test('from the console is taken over', async () => {
      const setup = {
        'claude-code': { model: GPT, opus: GPT, sonnet: LLAMA, haiku: HAIKU, context: 131072, foreign: false }, codex: { how: 'asked', model: LLAMA, context: 131072 },
        omp: { how: 'own', model: GPT, fast: HAIKU }, opencode: { how: 'instead', model: GPT },
      }
      const computer = new Computer(acme, shell)
      const { text } = await computer.run(`connect/${acme.code('Alice', { setup, called: 'on' })}`, ['enter'])
      expect(text).toContain(`${QUESTION}${row('claude', `${WAYS.claude}, starts with gpt-5.5`)}${row('codex', 'Goes through Acme only with codex -p on, starts with llama-4-coder')}${row('omp', 'Shows models from Acme as on/…, starts with gpt-5.5')}${row('opencode', 'Shows models from Acme as anthropic/… and openai/…, starts with gpt-5.5')}\n${works(...TOOLS)}`)
      expect(computer.files()).toEqual({
        '.claude/settings.json': claude({ model: GPT }, { ANTHROPIC_DEFAULT_OPUS_MODEL: GPT, ANTHROPIC_DEFAULT_SONNET_MODEL: LLAMA, ANTHROPIC_DEFAULT_HAIKU_MODEL: HAIKU, CLAUDE_CODE_MAX_CONTEXT_TOKENS: '131072' }),
        '.codex/on.config.toml': codex('on', `model = "${LLAMA}"\nmodel_context_window = 131072\n`),
        '.config/opencode/opencode.json': pretty({ providers: { anthropic: replaced, openai: replaced }, model: GPT }),
        '.omp/agent/config.yml': roles(`on/${GPT}`, `on/${HAIKU}`), '.omp/agent/models.yml': omp(own('on')),
      })
      await computer.run('connect/undo', ['y'])
      expect(computer.files()).toEqual({})
    })

    test('without a real Claude switches the million off', async () => {
      const setup = { 'claude-code': { model: LLAMA, opus: LLAMA, sonnet: LLAMA, haiku: LLAMA, context: 131072, foreign: true } }
      const computer = await connected(shell, {}, { tools: ['claude'] }, 'Local', { models: { [LLAMA]: 'chat' }, setup })
      expect(JSON.parse(computer.read('.claude/settings.json')).env).toMatchObject({ CLAUDE_CODE_MAX_CONTEXT_TOKENS: '131072', CLAUDE_CODE_DISABLE_1M_CONTEXT: '1' })
    })

    test('can be changed again and again, and leaves nothing behind', async () => {
      const mine = { ...MINE, '.omp/agent/config.yml': '# my omp\ntheme: dark # nice\nmodelRoles:\n  default: groq/llama\n  slow: groq/llama\n' }
      const computer = await connected(shell, mine)
      const kept = { ...BOTH, '.omp/agent/config.yml': mine['.omp/agent/config.yml'] }
      expect(computer.files()).toEqual(kept)
      // Codex only when asked, omp and OpenCode in the place of the two makers, Claude Code off.
      await computer.run('connect', ['1', '2', '2', 'right', '3', '3', 'right', '4', '4', 'right', 'enter'])
      expect(computer.files()).toEqual({ ...mine, '.codex/acme.config.toml': codex(), '.config/opencode/opencode.json': BOTH_INSTEAD['.config/opencode/opencode.json'], '.omp/agent/models.yml': BOTH_INSTEAD['.omp/agent/models.yml'] })
      const { text } = await computer.run('connect', ['enter'])
      expect(text).toContain(`${row('claude', 'Stays as it is', ' ')}${row('codex', 'Goes through Acme only with codex -p acme')}`)
      expect(text).toEndWith(`${works('codex', 'omp', 'opencode')}\nEverything is in place.\n`)
      await computer.run('connect', ['1', '2', '2', 'right', '3', '3', 'right', '4', '4', 'right', 'enter'])
      expect(computer.files()).toEqual(kept)
      await computer.run('connect/undo', ['y'])
      expect(computer.files()).toEqual(mine)
    })

    test('of nothing takes everything back and keeps the key', async () => {
      const computer = await connected(shell, MINE), { key } = computer, code = acme.code('Alice')
      const { text } = await computer.run(`connect/${code}`, ['1', '2', '3', '4', 'enter'])
      expect(text).toEndWith(`${TOOLS.map(tool => row(tool, 'Goes back to how it was', ' ')).join('')}\nDone.\n${COPIES}${UNDO}`)
      expect([computer.files(), computer.key, acme.keys.has(key), acme.codes.has(code)]).toEqual([MINE, key, true, true])
      expect((await computer.run('connect', ['enter'])).text).toEndWith('No program is chosen. Nothing was changed.\n')
    })
  })

  describe.concurrent('the main model', () => {
    test('is offered only to who has none, and is not taken from anybody', async () => {
      // A key for another provider: that person has models in both programs without us. One for Anthropic is no less theirs.
      for (const env of [{ GROQ_API_KEY: 'gsk' }, { ANTHROPIC_API_KEY: 'sk-ant' }]) {
        const other = await connected(shell, {}, { tools: ['omp', 'opencode'], env })
        expect(Object.keys(other.files())).toEqual(['.config/opencode/opencode.json', '.omp/agent/models.yml'])
        expect(other.read('.config/opencode/opencode.json')).not.toContain('"model":')
      }
      // Without one, OpenCode would go to opencode.ai.
      const fresh = await connected(shell, {}, { tools: ['omp', 'opencode'] })
      expect([await fresh.start('opencode', ['run', 'x']), await fresh.start('omp', ['-p', 'x'])]).toEqual(['\n> build · anthropic/claude-opus-5-6\npong\n', 'Working...\npong\n'])
      // What the person picks later stays, and the next run does not bring ours back.
      fresh.edit('.config/opencode/opencode.json', text => text.replace(`"model": "acme/${OPUS}"`, '"model": "groq/llama"'))
      fresh.write('.omp/agent/config.yml', roles('groq/llama'))
      const files = fresh.files()
      expect((await fresh.run('connect', ['enter'])).text).toEndWith('Everything is in place.\n')
      expect(fresh.files()).toEqual(files)
      await fresh.run('connect/undo', ['y'])
      expect(fresh.files()).toEqual({ '.config/opencode/opencode.json': '{\n  "model": "groq/llama"\n}\n', '.omp/agent/config.yml': roles('groq/llama') })
    })

    test('stays the one that we have set when the gateway offers another one later', async () => {
      for (const how of ['own', 'instead']) {
        const setup = { omp: { how }, opencode: { how } }, computer = await connected(shell, {}, { tools: ['omp', 'opencode'] }, 'Alice', { models: { 'work/claude-opus-5-6': 'messages' }, setup })
        const main = () => [JSON.parse(computer.read('.config/opencode/opencode.json')).model, computer.read('.omp/agent/config.yml')], wanted = how === 'own' ? 'acme/work/claude-opus-5-6' : 'anthropic/claude-opus-5-6'
        expect(main()).toEqual([wanted, roles(wanted)])
        acme.keys.get(computer.key)!.models = { 'work/claude-fable-6': 'messages', 'work/claude-opus-5-6': 'messages' }
        await computer.run('connect', ['enter'])
        expect(main()).toEqual([wanted, roles(wanted)])
        // Not when the key has lost it.
        acme.keys.get(computer.key)!.models = { 'work/claude-fable-6': 'messages' }
        await computer.run('connect', ['enter'])
        expect(main()).toEqual([wanted.replace('opus-5-6', 'fable-6'), roles(wanted.replace('opus-5-6', 'fable-6'))])
      }
    })

    test('comes back as it was, comments included, also from omp 18', async () => {
      const mine = { '.omp/agent/config.yml': '# mine\ntheme: dark # nice\nmodelRoles:\n  default: groq/llama # good\n  slow: groq/big\n' }
      for (const version of ['18.11.1', '19.7.1']) {
        const chosen = { setup: { omp: { model: GPT, fast: HAIKU } } }, options = { tools: ['omp'], versions: { omp: version } }
        const computer = await connected(shell, mine, options, 'Alice', chosen)
        expect(Bun.YAML.parse(computer.read('.omp/agent/config.yml'))).toEqual({ theme: 'dark', modelRoles: { default: `acme/${GPT}`, slow: 'groq/big', smol: `acme/${HAIKU}` } })
        await computer.run('connect/undo', ['y'])
        expect(computer.files()).toEqual(mine)
        // Something else was set in omp since: that stays, and only our two are taken out.
        const later = await connected(shell, mine, options, 'Alice', chosen)
        later.edit('.omp/agent/config.yml', text => text.replace('theme: dark', 'theme: light'))
        await later.run('connect/undo', ['y'])
        expect(Bun.YAML.parse(later.read('.omp/agent/config.yml'))).toEqual({ theme: 'light', modelRoles: { default: 'groq/llama', slow: 'groq/big' } })
      }
    })
  })

  describe.concurrent('our name in the programs', () => {
    test('gives way to somebody else with the same one, in all of them', async () => {
      const mine = { '.omp/agent/models.yml': 'providers:\n  acme:\n    baseUrl: https://acme.example.com/v1\n    apiKey: X\n' }
      const computer = await connected(shell, mine, {}, 'Alice', { setup: { codex: { how: 'asked' } } })
      expect(Object.keys(computer.files())).toEqual(['.claude/settings.json', '.codex/intersection.config.toml', '.config/opencode/opencode.json', '.omp/agent/models.yml'])
      expect(computer.read('.omp/agent/models.yml')).toBe(mine['.omp/agent/models.yml'].replace('providers:\n', `providers:\n${own('intersection')}`).replaceAll('HOST', acme.url))
      expect(JSON.parse(computer.read('.config/opencode/opencode.json')).providers).toHaveProperty('intersection')
      expect(acme.keys.get(computer.key)?.called).toBe('intersection')
      await computer.run('connect/undo', ['y'])
      expect(computer.files()).toEqual(mine)
    })

    const taken: Record<string, Record<string, string>> = {
      'a profile of Codex': { '.codex/config.toml': '[profiles.acme]\nmodel = "gpt-5.5"\n' },
      'a provider of OpenCode 1': { '.config/opencode/opencode.json': '{"provider":{"acme":{"options":{"baseURL":"https://acme.example.com"}}}}\n' },
      'a provider with comments': { '.config/opencode/opencode.jsonc': '{\n  // work\n  "providers": { "acme": {} }\n}\n' },
    }
    for (const [what, mine] of Object.entries(taken)) test(`gives way to ${what}`, async () => {
      const computer = await connected(shell, mine, {}, 'Alice', { setup: { codex: { how: 'asked' } } })
      expect(computer.has('.codex/intersection.config.toml')).toBe(true)
      expect(await computer.start('codex', ['-p', 'intersection', 'exec', 'x'])).toContain('pong')
      await computer.run('connect/undo', ['y'])
      expect(computer.files()).toEqual(mine)
    })

    test('can change, and nothing of the old one is left', async () => {
      const computer = await connected(shell, {}, {}, 'Alice', { setup: { codex: { how: 'asked' } } })
      Object.assign(acme.keys.get(computer.key)!, { called: 'team' })
      await computer.run('connect', ['enter'])
      const { '.config/opencode/opencode.json': settings, ...files } = computer.files()
      expect(files).toEqual({ '.claude/settings.json': claude(), '.codex/team.config.toml': codex('team'), '.omp/agent/config.yml': roles(`team/${OPUS}`), '.omp/agent/models.yml': omp(own('team')) })
      expect(JSON.parse(settings)).toEqual(JSON.parse(opencode(`team/${OPUS}`, 'team')))
    })
  })

  describe.concurrent('an old version', () => {
    const run = async (versions: Record<string, string>, setup = {}) => {
      const computer = new Computer(acme, shell, { tools: Object.keys(versions), versions })
      const { text } = await computer.run(`connect/${acme.code('Alice', { setup })}`, ['enter'])
      return { computer, text }
    }
    const at = (tool: string, version: string, says: string, box = 'x') => `  [${box}] ${`${TITLES[tool]} ${version}`.padEnd(21)} ${says}\n`

    test('gets what it can do, and one line about the rest', async () => {
      const { computer, text } = await run({ codex: '0.120.0', omp: '15.2.0' }, { codex: { how: 'asked' } })
      expect(text).toStartWith(`Acme: key "Alice"

Codex 0.120.0 is too old for "Goes through Acme only with codex -p acme". That takes 0.132.
omp 15.2.0 is too old for "Shows models from Acme as acme/…". That takes 16.0.

${QUESTION}${at('codex', '0.120.0', WAYS.codex)}${at('omp', '15.2.0', 'Shows models from Acme as anthropic/… and openai/…')}`)
      expect(text).toContain(works('codex', 'omp'))
      expect(Object.keys(computer.files())).toEqual(['.codex/config.toml', '.omp/agent/config.yml', '.omp/agent/models.yml'])
    })

    test('says what it does not learn from the list', async () => {
      const { text } = await run({ omp: '18.11.1', opencode: '2.5.1' })
      expect(text).toContain(`omp 18.11.1 does not ask Acme what a model can do, so new ones get no pictures, no effort and short answers. omp 19.1 does.
OpenCode 2.5.1 does not ask Acme for its models, so new ones come when you run this line again. OpenCode 2.6 does.
`)
      expect(text).toContain(works('omp', 'opencode'))
    })

    test('that reads other settings is not touched', async () => {
      const { computer, text } = await run({ opencode: '1.19.6', codex: '0.165.0' })
      expect(text).toContain(`${at('codex', '0.165.0', WAYS.codex)}${at('opencode', '1.19.6', 'Needs version 2.0 or newer', '-')}      Not installed: Claude Code and omp\n\n${works('codex')}`)
      expect(Object.keys(computer.files())).toEqual(['.codex/config.toml'])
    })
  })

  // That version knew nothing of Windows.
  if (!WINDOWS) describe.concurrent('a computer of version 0.1.0', () => {
    /** It goes on in the place of the two makers until somebody chooses. */
    const both = { providers: { anthropic: replaced, openai: replaced } }, turned = WAYS.omp.replace('acme/…', 'anthropic/… and openai/…')
    const cases = {
      empty: { mine: {}, moved: { ...FILES, '.config/opencode/opencode.json': pretty({ ...both, model: OPUS }), '.omp/agent/config.yml': roles(OPUS), '.omp/agent/models.yml': omp(instead()) }, chosen: FILES },
      'with settings': { mine: MINE, moved: BOTH_INSTEAD, chosen: BOTH },
    }
    for (const which of ['empty', 'with settings'] as const) {
      const { mine, moved, chosen } = cases[which], old = () => {
        const computer = new Computer(acme, shell), secret = acme.secret(), { files, record } = before010[which]
        const real = (text: string) => text.replaceAll('HOST', acme.url).replaceAll('/HOME', computer.home).replaceAll('KEY', secret)
        acme.keys.set(secret, { name: 'Alice laptop', device: 'dev_1', tools: ['claude-code', 'codex', 'omp', 'opencode'] })
        fill(computer, Object.fromEntries(Object.entries(files).map(([path, text]) => [path, real(text!)])))
        computer.write(`${STORE}/changes.json`, real(JSON.stringify(record)), 0o600)
        computer.write(`${STORE}/key`, `${secret}\n`, 0o600)
        return computer
      }
      test(`that was ${which} moves to the new settings`, async () => {
        const computer = old()
        const { text } = await computer.run('connect', ['enter'])
        expect(text).toBe(`Acme: key "Alice laptop", connected already\n\n${QUESTION}${rows('claude', 'codex')}${row('omp', turned)}${row('opencode', turned)}\n${works(...TOOLS)}${CONNECTED}${COPIES}${UNDO}`)
        expect(computer.files()).toEqual(moved)
        await computer.run('connect', ['3', '3', 'right', '4', '4', 'right', 'enter'])
        expect(computer.files()).toEqual(chosen)
        await computer.run('connect/undo', ['y'])
        expect(computer.files()).toEqual(mine)
      })
      test(`that was ${which} can be undone`, async () => {
        const computer = old()
        await computer.run('connect/undo', ['y'])
        expect([computer.files(), computer.key]).toEqual([mine, ''])
      })
    }
  })

  describe.concurrent('settings of a person', () => {
    test('stay byte for byte around ours, and come back', async () => {
      const computer = new Computer(acme, shell)
      fill(computer, MINE)
      const { text } = await computer.run(`connect/${acme.code('Alice')}`, ['enter'])
      expect(text).toEndWith(`${works(...TOOLS)}${CONNECTED}${COPIES}${UNDO}`)
      expect(computer.files()).toEqual(BOTH)
      expect(computer.copies()).toEqual(Object.fromEntries(Object.entries(MINE).map(([path, text]) => [path.split('/').at(-1), text])))
      // The one with the key in it is closed to others now, and nobody touched the rights of the rest.
      if (!WINDOWS) expect(Object.keys(MINE).map(path => computer.mode(path))).toEqual(['600', '644', '644', '644'])
      await computer.run('connect/undo', ['y'])
      expect(computer.files()).toEqual(MINE)
    })

    test('are shown before they change, secrets shortened', async () => {
      const computer = new Computer(acme, shell, { tools: ['claude', 'codex'] })
      fill(computer, { '.claude/settings.json': MINE['.claude/settings.json'], '.codex/config.toml': MINE['.codex/config.toml'] })
      const { text } = await computer.run(`connect/${acme.code('Alice')}`, ['d', 'q'])
      expect(text).toContain(shown(`q leave

~/.claude/settings.json
  - \t\t"ANTHROPIC_BASE_URL": "https:\\/\\/old.example.com",
  - \t\t"ANTHROPIC_AUTH_TOKEN": "sk-old-…cdef"
  + \t\t"ANTHROPIC_BASE_URL": "HOST",
  + \t\t"ANTHROPIC_AUTH_TOKEN": "sk-ix-…"

~/.codex/config.toml
  + # intersection
  + model_provider = "acme"
  - model_provider = "azure" # work
  + # intersection switched this off: model_provider = "azure" # work
  +${SPACE}\n${indented(codexTable(), '  + ')}
> [x] Claude Code 2.1.357`))
      expect(text).toEndWith('q leave\n\nNothing was changed.\n')
    })

    test('that somebody changes before they are written stay, and nothing else is written', async () => {
      const trusted = '\n[projects."/new"]\ntrust_level = "trusted"\n', file = '.codex/config.toml', mine = { ...MINE, [file]: MINE[file] + trusted }
      const stops = `~/${file} was changed in the meantime, so nothing was written. `
      const ready = () => { const computer = new Computer(acme, shell); fill(computer, MINE); return { computer, change: () => computer.edit(file, text => text + trusted) } }
      // Between looking and confirming: the line is not spent, and works the next time.
      const first = ready(), code = acme.code('Alice')
      const looked = await first.computer.run(`connect/${code}`, ['d', () => { first.change(); return 'enter' }])
      expect([looked.exit, looked.text.split('\n').at(-2)]).toEqual([1, `${stops}Run this line again.`])
      expect([first.computer.files(), first.computer.store(), first.computer.leftovers(), acme.codes.has(code)]).toEqual([mine, [], [], true])
      expect((await first.computer.run(`connect/${code}`, ['enter'])).exit).toBe(0)
      expect(first.computer.files()).toEqual({ ...BOTH, [file]: BOTH[file].replace(`\n${codexTable()}`, `${trusted}\n${codexTable()}`) })
      // While the line is being spent: the key that came for it goes again.
      const second = ready(), name = 'Alice overtaken'
      const spent = await second.computer.run(`connect/${acme.code(name, { meanwhile: second.change })}`, ['enter'])
      expect([spent.exit, spent.text.split('\n').at(-2)]).toEqual([1, `${stops}Make a new line: ${LINE}`])
      expect([second.computer.files(), second.computer.store(), acme.keys.values().some(key => key.name === name)]).toEqual([mine, [], false])
    })

    test('may be links into another folder', async () => {
      const computer = new Computer(acme, shell, { tools: ['claude'] })
      computer.write('dotfiles/claude.json', '{}\n', 0o640)
      mkdirSync(computer.path('.claude'))
      symlinkSync('../dotfiles/claude.json', computer.path('.claude/settings.json'))
      await computer.run(`connect/${acme.code('Alice')}`, ['enter'])
      expect(computer.files()).toEqual({ '.claude/settings.json': '-> ../dotfiles/claude.json', 'dotfiles/claude.json': claude() })
      await computer.run('connect/undo', ['y'])
      expect(computer.files()).toEqual({ '.claude/settings.json': '-> ../dotfiles/claude.json', 'dotfiles/claude.json': '{}\n' })
    })

    test('made by hand for this gateway are left alone, and tried', async () => {
      const other = acme.secret(), computer = new Computer(acme, shell)
      acme.keys.set(other, { name: 'Alice', device: 'by hand' })
      const mine = Object.fromEntries(Object.entries({
        '.claude/settings.json': claude(), '.codex/config.toml': codex().replaceAll('# intersection\n', ''), '.config/opencode/opencode.json': opencode().replaceAll(APIKEY, 'KEY'),
        '.omp/agent/models.yml': `providers:\n  acme:\n    baseUrl: "HOST/v1"\n    apiKey: KEY\n    api: openai-responses\n    discovery:\n      type: proxy\n`, hand: 'KEY\n',
      }).map(([path, text]) => [path, text.replaceAll('HOST', acme.url).replaceAll('KEY', other).replace(`/HOME/${STORE}/key`, JSON.stringify(computer.path('hand')).slice(1, -1))]))
      fill(computer, mine)
      const { text } = await computer.run(`connect/${acme.code('Alice')}`, ['d', 'enter'])
      const list = TOOLS.map(tool => row(tool, 'Is set up by hand already')).join('')
      expect(text).toContain(`\n\nNothing changes.\n\n${list}\n${works(...TOOLS)}`)
      expect(text).toEndWith(CONNECTED + UNDO)
      for (const [path, text] of Object.entries(mine)) expect(computer.read(path)).toBe(text)
      await computer.run('connect/undo', ['y'])
      for (const [path, text] of Object.entries(mine)) expect(computer.read(path)).toBe(text)
    })

    test.skipIf(!sh)('give the same screen when somebody behind a pipe has heard enough', async () => {
      // A slow `say` still has something to say when an early reader has gone, and with SIGPIPE switched off that shows.
      const byHand = { '.config/opencode/opencode.json': `{"providers":{"x":{"settings":{"baseURL":"${acme.url}/v1"}}}}\n`, '.config/opencode/opencode.jsonc': `// ${acme.url}/v1\n{}\n` }
      for (const mine of [{}, byHand]) {
        const [slow, usual] = await Promise.all(['sleep 0.01; ', ''].map(async pause => {
          const computer = new Computer(acme, shell), script = acme.script('connect', acme.code('Alice'), kind)
          fill(computer, mine)
          expect(script).toContain('\nsay() { ')
          return (await computer.play(script.replace('\nsay() { ', `\nsay() { ${pause}`), ['enter'])).text
        }))
        expect(slow).toBe(usual)
      }
    })

    test('that cannot be edited safely are left alone, with the lines to add', async () => {
      const mine = {
        '.claude/settings.json': '{\n  // my notes\n  "env": {}\n}\n',
        '.codex/config.toml': 'model_providers = { mine = { name = "Mine" } }\n',
        '.config/opencode/opencode.jsonc': '{\n  "providers": {\n    // work\n    "acme": {},\n    "intersection": {},\n  },\n}\n',
        '.omp/agent/models.yml': 'providers: { acme: { apiKey: X } }\n',
      }
      const computer = new Computer(acme, shell)
      fill(computer, mine)
      const { text, exit } = await computer.run(`connect/${acme.code('Alice')}`, ['enter', 'enter'])
      const locked = TOOLS.map(tool => row(tool, 'Has to be set up by hand, see above', '-')).join('')
      expect(text).toEndWith(`q leave

Claude Code: ~/.claude/settings.json is not strict JSON. Add by hand:
${claude().replace('KEY', `the text of ~/${STORE}/key`)}
Codex: ~/.codex/config.toml already has a provider or a profile "intersection". Add by hand, under another name:
${codex('intersection').replaceAll('# intersection\n', '').replace('\n\n', '\n')}
omp: ~/.omp/agent/models.yml is written in a way this script does not edit. Add by hand:
providers:
${own('intersection').replace('  # intersection\n', '')}
OpenCode: your settings in ~/.config/opencode describe a provider "intersection" already. Add by hand:
${opencode(`intersection/${OPUS}`, 'intersection')}
${locked}
Done.
${UNDO}`)
      expect(exit).toBe(0)
      expect(computer.files()).toEqual(mine)
      expect(computer.key).toStartWith('sk-ix-')
    })

    test('with comments in opencode.jsonc do not stop OpenCode: ours go beside it', async () => {
      const mine = { '.config/opencode/opencode.jsonc': '{\n  // my model\n  "model": "anthropic/claude-opus-5-6",\n}\n' }
      const computer = await connected(shell, mine, { tools: ['opencode'] })
      expect(computer.files()).toEqual({ ...mine, '.config/opencode/opencode.json': pretty({ providers: { acme: provider } }) })
      await computer.run('connect/undo', ['y'])
      expect(computer.files()).toEqual(mine)
    })
  })

  describe.concurrent('running it again', () => {
    test('changes nothing when all is in place, and tries the programs', async () => {
      const computer = await connected(shell, MINE), files = computer.files()
      expect(await computer.run('connect', ['enter'])).toEqual({ exit: 0, text: `Acme: key "Alice", connected already\n\n${QUESTION}${rows(...TOOLS)}\n${works(...TOOLS)}\nEverything is in place.\n` })
      expect(computer.files()).toEqual(files)
    })

    test('adds a program installed since', async () => {
      const computer = await connected(shell, {}, { tools: ['claude'] })
      computer.install('opencode')
      computer.install('codex')
      expect((await computer.run('connect', ['enter'])).text).toBe(`Acme: key "Alice", connected already\n\n${QUESTION}${rows('claude', 'codex', 'opencode')}      Not installed: omp\n\n${works('claude', 'codex', 'opencode')}${CONNECTED}${UNDO}`)
      const { '.omp/agent/models.yml': _, '.omp/agent/config.yml': __, ...three } = FILES
      expect(computer.files()).toEqual(three)
      await computer.run('connect/undo', ['y'])
      expect(computer.files()).toEqual({})
    })

    test('sets damaged lines right and keeps what a person has added', async () => {
      const computer = await connected(shell)
      computer.edit('.codex/config.toml', text => text.replace('/v1"', '/wrong/v1"') + '\n[features]\nmemories = true\n')
      computer.edit('.omp/agent/models.yml', text => `${text.replace('api: openai-responses', 'api: other')}  groq:\n    apiKey: GROQ\n`)
      computer.edit('.config/opencode/opencode.json', text => text.replace('/v1"', '/wrong/v1"').replace('"providers": {', '"theme": "dark",\n  "providers": {'))
      expect((await computer.run('connect', ['enter'])).text).toEndWith(`${works(...TOOLS)}${CONNECTED}${COPIES}${UNDO}`)
      expect(computer.files()).toEqual({
        ...FILES,
        '.codex/config.toml': `${codexTop()}\n[features]\nmemories = true\n\n${codexTable()}`,
        '.config/opencode/opencode.json': FILES['.config/opencode/opencode.json'].replace('"providers": {', '"theme": "dark",\n  "providers": {'),
        '.omp/agent/models.yml': `providers:\n${own()}  groq:\n    apiKey: GROQ\n`,
      })
    })

    test('with a new line for the same key replaces the key and retires the old one', async () => {
      const computer = await connected(shell), { key } = computer
      const { text } = await computer.run(`connect/${acme.code('Alice')}`, ['enter'])
      expect(text).toBe(`Acme: key "Alice", connected already\n\n${QUESTION}${rows(...TOOLS)}\n${works(...TOOLS)}${CONNECTED}${COPIES}${UNDO}`)
      expect(computer.key).not.toBe(key)
      expect(computer.files()).toEqual(FILES)
      expect([acme.keys.has(key), acme.keys.has(computer.key)]).toEqual([false, true])
    })

    test('with a line for another key asks first', async () => {
      const computer = await connected(shell), { key } = computer, code = acme.code('Support bot')
      const question = 'Acme: key "Support bot"\n\nThis computer uses key "Alice". Switch to "Support bot"? [y/N]'
      expect(await computer.run(`connect/${code}`, [''])).toEqual({ exit: 0, text: `${question}${SPACE}\nNothing was changed.\n` })
      expect([computer.key, acme.codes.has(code)]).toEqual([key, true])
      const { text } = await computer.run(`connect/${code}`, ['y', 'enter'])
      expect(text).toBe(`${question} y\n\n${QUESTION}${rows(...TOOLS)}\n${works(...TOOLS)}${CONNECTED}${COPIES}${UNDO}`)
      expect([acme.keys.has(key), acme.keys.get(computer.key)?.name]).toEqual([false, 'Support bot'])
      expect(computer.files()).toEqual(FILES)
    })

    test('with a line of another gateway switches to it, and each key is shown only to its own', async () => {
      const computer = await connected(shell, MINE), { key } = computer
      const run = (address: string, answers: Answer[]) => computer.fetch(`${beta.url}/${address}`, answers)
      const refused = async (address: string) => (await run(address, [])).text
      expect(await refused('connect')).toBe(`This computer is connected to Acme, not to Beta. Get a line for it: ${beta.url} → Keys → your key → Connect.\n`)
      expect(await refused('connect/undo')).toBe(`This computer is connected to Acme. Undo that: ${lineOf(kind, 'HOST/connect/undo')}\n`)
      const { text } = await run(`connect/${beta.code('Bob')}`, ['y', 'enter'])
      expect(text).toStartWith('Beta: key "Bob"\n\nThis computer uses key "Alice" of Acme. Switch to "Bob" of Beta? [y/N] y\n')
      expect(text).toContain(works(...TOOLS))
      const files = computer.files()
      expect(files['.claude/settings.json']).toContain(`"ANTHROPIC_BASE_URL": "${beta.url}/anthropic"`)
      expect(files['.codex/config.toml']).toContain(`[model_providers.beta]\nname = "Beta"\nbase_url = "${beta.url}/openai/v1"`)
      expect(files['.config/opencode/opencode.json']).toContain(`"beta":{"name":"Beta"`)
      expect(Object.values(files).join()).not.toMatch(/HOST|acme/i)
      expect([acme.keys.has(key), beta.keys.has(computer.key)]).toEqual([false, true])
      expect(beta.seen.some(({ headers, body }) => (JSON.stringify(headers) + body).includes(key))).toBe(false)
      await run('connect/undo', ['y'])
      expect(computer.files()).toEqual(MINE)
    })

    test('without a key says where to get one', async () => {
      const computer = new Computer(acme, shell)
      expect(await computer.run('connect', [])).toEqual({ exit: 1, text: `This computer has no key yet. Get a line for it: ${LINE}\n` })
      const other = await connected(shell)
      acme.keys.delete(other.key)
      expect(await other.run('connect', [])).toEqual({ exit: 1, text: `The key of this computer was disconnected. Get a line for it: ${LINE}\n` })
      // A new line helps, and nobody asks about a key that is gone.
      expect((await other.run(`connect/${acme.code('Alice')}`, ['enter'])).text).toStartWith(`Acme: key "Alice"\n\n${QUESTION}`)
    })
  })

  describe.concurrent('a line', () => {
    test('that is spent or expired says so', async () => {
      const code = acme.code('Alice'), computer = new Computer(acme, shell)
      await computer.run(`connect/${code}`, ['enter'])
      const again = new Computer(acme, shell)
      expect(await again.run(`connect/${code}`, [])).toEqual({ exit: 1, text: `This line has expired or was already used. Make a new one: ${LINE}\n` })
      expect(again.files()).toEqual({})
    })

    test('is not spent without a terminal to ask in, and words answer for it', async () => {
      const code = acme.code('Alice', { setup: { omp: { on: false } } }), computer = new Computer(acme, shell, { tools: ['codex', 'omp', 'opencode'], system: 'Linux' })
      const list = `${row('codex')}${stays('omp')}${row('opencode')}      Not installed: Claude Code\n\n`
      expect(await computer.run(`connect/${code}`)).toEqual({ exit: 1, text: `Acme: key "Alice"\n\n${list}Nothing was changed. To apply: ${lineOf(kind, `HOST/connect/${code}`, '--yes codex opencode')}\n` })
      expect([computer.files(), acme.codes.has(code)]).toEqual([{}, true])
      // Words go before what was chosen in the console.
      const { text } = await computer.run(`connect/${code}`, undefined, { more: '--yes omp codex' })
      expect(text).toEndWith(`\n${row('codex')}${row('omp')}${stays('opencode')}      Not installed: Claude Code\n\n${works('codex', 'omp')}${CONNECTED}${UNDO}`)
      expect(acme.seen.findLast(({ path }) => path === `/connect/${code}/claim`)?.body).toBe(`{"name":"MacBook-Pro","system":"${WINDOWS ? 'windows' : 'linux'}"}`)
      // Another one later, and the two stay.
      expect((await computer.run('connect', undefined, { more: '--yes opencode' })).text).toContain(works('codex', 'omp', 'opencode'))
      const { '.claude/settings.json': _, ...three } = FILES
      expect(computer.files()).toEqual(three)
      expect(await computer.run('connect', undefined, { more: '--yes vim' })).toEqual({ exit: 1, text: 'Unknown word: vim. The programs are: claude-code codex omp opencode\n' })
      expect(await computer.run('connect', undefined, { more: '--yes claude-code' })).toEqual({ exit: 1, text: 'Acme: key "Alice", connected already\n\nClaude Code is not installed here. Nothing was changed.\n' })
    })

    test('finds no programs', async () => {
      const code = acme.code('Alice'), computer = new Computer(acme, shell, { tools: [] })
      expect(await computer.run(`connect/${code}`, [])).toEqual({ exit: 1, text: 'Acme: key "Alice"\n\nFound none of these programs: Claude Code, Codex, omp and OpenCode. Nothing was changed. The line works for 8 more minutes.\n' })
      expect(acme.codes.has(code)).toBe(true)
    })

    test('that breaks off on the way does nothing', async () => {
      const computer = new Computer(acme, shell), code = acme.code('Alice')
      const whole = await (await fetch(`${acme.url}/connect/${code}${sh ? '' : '.ps1'}`)).text(), seen = acme.seen.filter(({ path }) => path.includes(code)).length
      // After every 23rd line, and in every place of the last one. Only a bare `main`, or a block that is closed, is a whole
      // call already.
      const ends = [...whole.matchAll(/\n/g)].map(({ index }) => index + 1), last = ends.at(-2)!
      const cuts = [...ends.filter((end, i) => i % 23 === 0 && end < last), ...Array.from({ length: whole.trimEnd().length - last }, (_, i) => last + i)].filter(cut => !/^(main ?|\}.*)$/m.test(whole.slice(last, cut)))
      cuts.forEach((cut, i) => computer.write(`cut/${i}`, whole.slice(0, cut)))
      await computer.type(sh ? `for f in ${computer.home}/cut/*; do sh -s -- --yes <"$f"; done`
        : `foreach ($f in Get-ChildItem '${computer.path('cut')}') { try { & ([scriptblock]::Create([IO.File]::ReadAllText($f.FullName))) --yes } catch { } }`)
      expect(Object.keys(computer.files()).filter(path => !path.startsWith('cut/'))).toEqual([])
      expect(computer.store()).toEqual([])
      expect(acme.seen.filter(({ path }) => path.includes(code)).length).toBe(seen)
    })

    test('can be left with Ctrl-C at any time', async () => {
      const code = acme.code('Alice'), computer = new Computer(acme, shell, { tools: ['codex'] })
      expect((await computer.run(`connect/${code}`, [CTRL_C])).exit).not.toBe(0)
      expect([computer.files(), computer.store(), computer.leftovers(), acme.codes.has(code)]).toEqual([{}, [], [], true])
      // While a program is being tried, the settings are already there. The terminal tells everybody in front of it, and one
      // that takes no notice is ended after a second.
      computer.install('codex', undefined, 'forever')
      const { text, exit } = await computer.run(`connect/${code}`, ['enter', [/\n {2}Codex {9}$/, CTRL_C]])
      expect(exit).not.toBe(0)
      expect(text.replace('^C', '')).toEndWith(`\n  Codex${SPACE.repeat(9)}\n\nStopped. The new settings stay. ${UNDO}`)
      expect([Object.keys(computer.files()), computer.store(), computer.leftovers()]).toEqual([['.codex/config.toml'], ['changes.json', 'key'], []])
    })
  })

  describe.concurrent('a program that does not work', () => {
    test('shows our refusal, and the others stay connected', async () => {
      const computer = new Computer(acme, shell), refuse = 'token_limited'
      const code = acme.code('Alice', { refuse, only: 'codex' })
      const { text, exit } = await computer.run(`connect/${code}`, ['enter'])
      expect(text.replace(/ixr_\w+/, 'ixr_ID')).toContain(`  Claude Code   works, N s
  Codex         refused: ${words(refuse)} HOST/#requests/ixr_ID?reason=token_limited
  omp           works, N s
  OpenCode      works, N s
${CONNECTED}`)
      expect(exit).toBe(0)
      // It is set up all the same, and the next run has it ticked.
      expect(acme.keys.get(computer.key)).toMatchObject({ tools: ['claude-code', 'omp', 'opencode'], setup: { codex: { on: true } } })
      expect(computer.files()).toEqual(FILES)
    })

    test('is told in the same words whichever it is, and all can be put back', async () => {
      const computer = new Computer(acme, shell), refuse = 'project_not_found'
      fill(computer, MINE)
      const { text, exit } = await computer.run(`connect/${acme.code('Alice', { refuse })}`, ['enter', 'y'])
      const said = `refused: ${words(refuse)} HOST/#requests/ixr_ID?reason=project_not_found`
      // omp gets no list of models from a gateway that refuses it, so it does not know the one it is asked for.
      expect(text.replace(/ixr_\w+/g, 'ixr_ID')).toEndWith(`
  Claude Code   ${said}
  Codex         ${said}
  omp           failed: Model not found: acme/${OPUS}
  OpenCode      ${said}

Nothing works yet. Put everything back? [Y/n] y
Everything is as it was.
`)
      expect(exit).toBe(1)
      expect([computer.files(), computer.key]).toEqual([MINE, ''])
      expect(acme.keys.values().some(key => key.refuse === refuse && !key.only)).toBe(false)
    })

    test('can stay as it is on request', async () => {
      const computer = new Computer(acme, shell, { tools: ['codex'] })
      const { text, exit } = await computer.run(`connect/${acme.code('Alice', { refuse: 'key_inactive' })}`, ['enter', 'n'])
      expect([exit, text.split('\n').at(-2)]).toEqual([1, 'Nothing works yet. Put everything back? [Y/n] n'])
      expect(Object.keys(computer.files())).toEqual(['.codex/config.toml'])
    })

    test('is explained by the gateway when the provider is to blame', async () => {
      const computer = new Computer(acme, shell, { tools: ['claude', 'codex'] })
      const { text } = await computer.run(`connect/${acme.code('Alice', { turnedAway: 'This API key has been revoked.' })}`, ['enter', 'n'])
      const why = 'failed: anthropic does not accept the key of the account it was asked with. It said: This API key has been revoked. HOST/#requests/ixr_'
      expect(text).toContain(`  Claude Code   ${why}`)
      expect(text).toContain(`  Codex         ${why}`)
    })

    test('answers without us, and is not taken for a working one', async () => {
      const computer = new Computer(acme, shell, { tools: ['claude', 'codex'] })
      computer.install('claude', undefined, 'alone')
      const { text } = await computer.run(`connect/${acme.code('Alice')}`, ['enter'])
      expect(text).toContain(`  Claude Code   answers, but not through Acme: its settings or your shell send it elsewhere\n${works('codex')}`)
      expect(acme.keys.get(computer.key)?.tools).toEqual(['codex'])
    })

    test('says nothing, and we say so with its exit code', async () => {
      const computer = new Computer(acme, shell, { tools: ['claude', 'codex'] })
      computer.install('codex', undefined, 'silent')
      const { text } = await computer.run(`connect/${acme.code('Alice')}`, ['enter'])
      expect(text).toContain(`${works('claude')}  Codex         failed: it said nothing, exit code 3\n`)
    })

    test('is heard in whatever letters it complains', async () => {
      const computer = new Computer(acme, shell, { tools: ['codex'] })
      computer.install('codex', undefined, 'foreign')
      const { text } = await computer.run(`connect/${acme.code('Alice')}`, ['enter', 'n'])
      expect(text).toContain(`\n  Codex         failed: error: ${'\ufffd'.repeat(4)}\n\nNothing works yet.`)
    })

    test('is heard to the end, whatever it has left running', async () => {
      const computer = new Computer(acme, shell, { tools: ['codex'] })
      computer.install('codex', undefined, 'leaves')
      expect((await computer.run(`connect/${acme.code('Alice')}`, ['enter'])).text).toContain(works('codex'))
    })

    test('is given three minutes', async () => {
      const computer = new Computer(acme, shell, { tools: ['codex'] })
      computer.install('codex', undefined, 'forever')
      const from = Date.now(), { text } = await quickly(computer, acme.code('Alice'), 1, ['enter', 'n'])
      expect(text).toContain('  Codex         no answer in 3 minutes\n')
      if (sh) expect(computer.read('minutes')).toBe('60\n60\n60\n')
      else expect(Date.now() - from).toBeGreaterThan(3000)
    })

    test('is ended after one when the gateway knows what is wrong', async () => {
      const computer = new Computer(acme, shell, { tools: ['claude'] })
      // Claude Code goes on asking for longer than that, and prints nothing.
      computer.install('claude', undefined, 'again')
      const { text } = await quickly(computer, acme.code('Alice', { turnedAway: 'This API key has been revoked.' }), 5, ['enter', 'n'])
      expect(text).toContain('  Claude Code   failed: anthropic does not accept the key of the account it was asked with. It said: This API key has been revoked. HOST/#requests/ixr_')
      if (sh) expect(computer.read('minutes')).toBe('60\n')
    })

    test('is not accused while the gateway is still writing its request down', async () => {
      const { text } = await new Computer(acme, shell, { tools: ['codex'] }).run(`connect/${acme.code('Alice', { behind: 2 })}`, ['enter'])
      expect(text).toContain(works('codex'))
    })
  })

  describe.concurrent('undo', () => {
    test('takes one program out and leaves the others', async () => {
      const computer = await connected(shell, MINE), { key } = computer
      expect((await computer.run('connect/undo', ['y'], { more: 'omp claude-code' })).text).toBe('Take Claude Code and omp off Acme? [Y/n] y\nDone. Claude Code uses your own sign-in again.\n')
      const now = { ...BOTH, '.claude/settings.json': MINE['.claude/settings.json'], '.omp/agent/models.yml': MINE['.omp/agent/models.yml'] }
      expect([computer.files(), computer.key]).toEqual([now, key])
      expect(acme.keys.get(key)).toMatchObject({ tools: ['codex', 'opencode'], setup: { omp: { on: false }, 'claude-code': { on: false }, codex: { on: true } } })
      expect((await computer.run('connect', ['q'])).text).toContain(`${QUESTION}> [ ] Claude Code 2.1.357   Stays as it is\n${row('codex')}${stays('omp')}${row('opencode')}`)
      expect(await computer.run('connect/undo', [], { more: 'omp' })).toEqual({ exit: 1, text: 'omp is not connected here. Nothing was changed.\n' })
      // With the last ones the key goes too.
      expect((await computer.run('connect/undo', undefined, { more: '--yes codex opencode' })).text).toBe('Done.\n')
      expect([computer.files(), computer.key, acme.keys.has(key)]).toEqual([MINE, '', false])
    })

    test('keeps everything a person has changed since', async () => {
      const computer = await connected(shell, MINE)
      computer.edit('.claude/settings.json', text => text.replace(`"${acme.url}"`, '"https://later.example.com"').replace('"n": 1.0', '"n": 2.0,\n\t"later": true'))
      // Codex adds its tables right after ours, and a person may pick another provider.
      computer.edit('.codex/config.toml', text => `${text.replace('model_provider = "acme"', 'model_provider = "later"')}\n[mcp_servers.demo]\ncommand = "demo"\n`)
      computer.edit('.config/opencode/opencode.json', text => text.replace('"providers":{"acme":{', '"providers":{"later":{"settings":{}},"acme":{'))
      computer.edit('.omp/agent/models.yml', text => text.replace('   groq:', '   # later\n   later:\n      apiKey: LATER\n   groq:'))
      await computer.run('connect/undo', ['y'])
      expect(computer.files()).toEqual({
        '.claude/settings.json': MINE['.claude/settings.json'].replace('https:\\/\\/old.example.com', 'https://later.example.com').replace('"n": 1.0', '"n": 2.0,\n\t"later": true'),
        '.codex/config.toml': `${MINE['.codex/config.toml'].replace('model_provider = "azure" # work\n', '').replace('# mine\n', 'model_provider = "later"\n# mine\n')}\n[mcp_servers.demo]\ncommand = "demo"\n`,
        '.config/opencode/opencode.json': MINE['.config/opencode/opencode.json'].replace(/\}\n$/, ',"providers":{"later":{"settings":{}}}}\n'),
        '.omp/agent/models.yml': MINE['.omp/agent/models.yml'].replace('   groq:', '   # later\n   later:\n      apiKey: LATER\n   groq:'),
      })
    })

    test('takes back each line that is still ours, whichever of them a person has changed', async () => {
      const file = '.codex/config.toml', chosen = { setup: { codex: { model: LLAMA, context: 131072 } } }
      const mine = MINE[file].replace('notes =', 'model_context_window = 9000\nnotes ='), was = { model_provider: 'model_provider = "azure" # work\n', model: 'model = "gpt-5.5"\n', model_context_window: 'model_context_window = 9000\n' }
      const ours = { model_provider: 'model_provider = "acme"\n', model: `model = "${LLAMA}"\n`, model_context_window: 'model_context_window = 131072\n' }
      const later = { model_provider: 'model_provider = "later"\n', model: 'model = "later"\n', model_context_window: 'model_context_window = 1\n' }
      const names = Object.keys(ours) as (keyof typeof ours)[]
      // One of them alone, the first two, and a remark over all three.
      for (const changed of [...names.map(name => [name]), names.slice(0, 2), []]) {
        const computer = await connected(shell, { [file]: mine }, { tools: ['codex'] }, 'Alice', chosen), note = changed.length ? '' : '# later\n'
        expect(computer.read(file)).toStartWith(`# intersection\n${names.map(name => ours[name]).join('')}`)
        computer.edit(file, text => changed.reduce((all, name) => all.replace(ours[name], later[name]), text.replace('# intersection\n', `# intersection\n${note}`)))
        await computer.run('connect/undo', ['y'])
        expect([changed, computer.files()]).toEqual([changed, { [file]: note + changed.map(name => later[name]).join('') + changed.reduce((all, name) => all.replace(was[name], ''), mine) }])
      }
    })

    test('gives back what a person had set to the very model that is chosen later', async () => {
      const file = '.codex/config.toml', ours = `model = "${GPT}"\nmodel_context_window = 131072\n`
      // Right below our lines, and with a remark between.
      for (const remark of ['', '# mine\n']) {
        const mine = `${remark}${ours}`, computer = await connected(shell, { [file]: mine }, { tools: ['codex'] })
        expect(computer.files()).toEqual({ [file]: `${codexTop()}${mine}\n${codexTable()}` })
        acme.keys.get(computer.key)!.setup = { codex: { model: GPT, context: 131072 } }
        await computer.run('connect', ['enter'])
        expect(computer.files()).toEqual({ [file]: `${codexTop('acme', ours)}${remark}${ours.replace(/^(?=.)/gm, '# intersection switched this off: ')}\n${codexTable()}` })
        await computer.run('connect/undo', ['y'])
        expect(computer.files()).toEqual({ [file]: mine })
      }
    })

    test('works when a program is not here any more', async () => {
      const computer = await connected(shell)
      for (const tool of TOOLS) computer.remove(tool)
      expect((await computer.run('connect/undo', ['y'])).exit).toBe(0)
      expect(computer.files()).toEqual({})
    })

    test('says what it cannot do, and finishes later', async () => {
      const nobody = new Computer(acme, shell)
      expect(await nobody.run('connect/undo', [])).toEqual({ exit: 1, text: 'This computer is not connected. Nothing was changed.\n' })
      const computer = await connected(shell, MINE), { key } = computer
      expect(await computer.run('connect/undo')).toEqual({ exit: 1, text: `Nothing was changed. To apply: ${lineOf(kind, 'HOST/connect/undo', '--yes')}\n` })
      computer.edit('.claude/settings.json', text => `// broken\n${text}`)
      expect(await computer.run('connect/undo', ['y'])).toEqual({ exit: 1, text: 'Disconnect MacBook-Pro from Acme? [Y/n] y\n~/.claude/settings.json cannot be read any more. Mend it and run this line again.\n' })
      computer.edit('.claude/settings.json', text => text.replace('// broken\n', ''))
      // Our own script still arrives, and then the gateway falls silent.
      const script = sh ? acme.script('connect', '') : acme.script('undo', '', kind)
      computer.edit(`${STORE}/changes.json`, text => text.replace(acme.url, 'http://127.0.0.1:18219'))
      const silent = await computer.play(script.replaceAll(acme.url, 'http://127.0.0.1:18219'), undefined, sh ? 'undo --yes' : '--yes')
      expect(silent).toEqual({ exit: 1, text: 'Your settings are back, but http://127.0.0.1:18219 does not answer, so the key of this computer still works. Run this line again later.\n' })
      computer.edit(`${STORE}/changes.json`, text => text.replace('http://127.0.0.1:18219', acme.url))
      expect(acme.keys.has(key)).toBe(true)
      expect(await computer.run('connect/undo', undefined, { more: '--yes' })).toEqual({ exit: 0, text: 'Done.\n' })
      const { line: _, ...files } = computer.files()
      expect([files, acme.keys.has(key), computer.key]).toEqual([MINE, false, ''])
    })
  })

  test('a file that cannot be written leaves everything as it was', async () => {
    const computer = new Computer(acme, shell)
    fill(computer, MINE)
    // Windows knows nothing like this for a folder.
    const [locked, off, on] = WINDOWS ? ['.omp/agent/models.yml', 0o444, 0o644] : ['.omp/agent', 0o555, 0o755]
    chmodSync(computer.path(locked), off)
    const { text, exit } = await computer.run(`connect/${acme.code('Alice locked out')}`, ['enter'])
    chmodSync(computer.path(locked), on)
    expect([exit, text.split('\n').at(-2)]).toEqual([1, 'Cannot write ~/.omp/agent/models.yml. Everything is as it was.'])
    expect([computer.files(), computer.key]).toEqual([MINE, ''])
    expect(acme.keys.values().some(({ name }) => name === 'Alice locked out')).toBe(false)
  })

  test('a program that we have never heard of needs one file', async () => {
    const scripts = folder(), settings = '.config/quill/settings.json', mine = '{\n  "theme": "dark"\n}\n'
    cpSync(`${import.meta.dir}/../../connect`, scripts, { recursive: true })
    cpSync(`${import.meta.dir}/quill.sh`, `${scripts}/programs/quill.sh`)
    const computer = new Computer(acme, shell, { tools: ['codex', 'quill'] }), key: Partial<Key> = { others: ['quill'], setup: { quill: { model: LLAMA } } }
    computer.write(settings, mine)
    const run = (code: string, ...answers: string[]) => computer.play(acme.script('connect', code, kind, scripts), answers)
    const { text } = await run(acme.code('Alice', key), 'enter')
    expect(text).toContain(`${row('codex')}  [x] Quill 1.4.2           Shows models from Acme as acme/…, starts with llama-4-coder\n`)
    expect(text).toContain(`${works('codex')}  Quill         works, N s\n`)
    expect(JSON.parse(computer.read(settings))).toEqual({ theme: 'dark', model: `acme/${LLAMA}`, providers: { acme: { url: `${acme.url}/v1`, keyFile: computer.path(`${STORE}/key`) } } })
    expect(acme.keys.get(computer.key)?.setup?.quill).toEqual({ on: true, how: 'own', model: LLAMA })
    // Off again, and Codex stays.
    await run('', '2', 'enter')
    expect(computer.read(settings)).toBe(mine)
    expect(computer.has('.codex/config.toml')).toBe(true)
  })

  test.skipIf(!WINDOWS)('the line works in the plain command prompt too', async () => {
    const computer = new Computer(acme, shell, { tools: ['codex'] })
    const { text, exit } = await computer.prompt(lineOf(kind, `${acme.url}/connect/${acme.code('Alice')}`, '--yes codex'))
    expect([exit, text]).toEqual([0, expect.stringContaining(`${works('codex')}${CONNECTED}${UNDO}`)])
    expect(await computer.prompt(lineOf(kind, `${acme.url}/connect/undo`))).toEqual({ exit: 1, text: `Nothing was changed. To apply: ${lineOf(kind, 'HOST/connect/undo', '--yes')}\n` })
  })

  test.skipIf(sh)('a program with functions and none for Windows cannot be chosen there', async () => {
    const scripts = folder()
    cpSync(`${import.meta.dir}/../../connect`, scripts, { recursive: true })
    rmSync(`${scripts}/programs/codex.ps1`)
    const computer = new Computer(acme, shell)
    const { text } = await computer.play(acme.script('connect', acme.code('Alice'), kind, scripts), ['2', 'enter'])
    expect(text).toContain(`${row('claude')}${row('codex', 'Cannot be set up on Windows yet', '-')}${row('omp')}${row('opencode')}\n${works('claude', 'omp', 'opencode')}`)
  })

  describe.concurrent('a repository', () => {
    const git = async (computer: Computer, remote = 'git@github.com:Acme/Support.git') => {
      mkdirSync(computer.path('work/sub'), { recursive: true })
      for (const words of [['init', '-q'], ['remote', 'add', 'origin', remote]]) await computer.start('git', words, computer.path('work'))
    }
    const mine = {
      'work/.claude/settings.json': '{\n  "env": { "ANTHROPIC_CUSTOM_HEADERS": "X-Team: core\\nX-Ix-Project: old", "A": "1" }\n}\n',
      'work/opencode.json': '{\n    "provider": {\n        "anthropic": { "options": {} }\n    }\n}\n',
    }
    const repository = (computer: Computer) => Object.fromEntries(Object.entries(computer.files()).filter(([path]) => path.startsWith('work/') && !path.startsWith('work/.git/')))
    const says = `Repository Acme/Support will count as project support
  Claude Code   .claude/settings.json
  Codex         recognised by the address of the repository, no file
  omp           takes the project from the file of Claude Code
`

    test('without settings gets its project', async () => {
      const computer = await connected(shell)
      await git(computer)
      const { text, exit } = await computer.run('connect/project/support', ['y'], { cwd: `${computer.home}/work/sub` })
      expect([exit, text]).toEqual([0, `${says}  OpenCode      opencode.json

Change 2 files? [Y/n/d for details] y
Done. Commit them, and everyone's work here counts as support.
`])
      const headers = { headers: { 'x-ix-project': 'support' } }
      expect(repository(computer)).toEqual({
        'work/.claude/settings.json': pretty({ env: { ANTHROPIC_CUSTOM_HEADERS: 'x-ix-project: support' } }),
        'work/opencode.json': pretty({ providers: { acme: headers, anthropic: headers, openai: headers } }),
      })
      if (!WINDOWS) expect(computer.mode('work/opencode.json')).toBe('644')
      expect(acme.projects.get('support')).toContain('github.com/Acme/Support')
      // omp reads the project from the file of Claude Code, in this repository and nowhere else.
      const from = acme.seen.length
      await computer.start('omp', ['-p', '--model', `acme/${OPUS}`, 'x'], computer.path('work/sub'))
      await computer.start('omp', ['-p', '--model', `acme/${GPT}`, 'x'])
      const asked = acme.seen.slice(from).filter(({ method, headers }) => method === 'POST' && headers.authorization?.includes(computer.key) && headers['user-agent'].startsWith('omp'))
      expect(asked.map(({ headers }) => headers['x-ix-project'] ?? 'none')).toEqual(['support', 'none'])
      expect((await computer.run('connect/project/support', [], { cwd: `${computer.home}/work` })).text).toEndWith('opencode.json\n\nDone. Work here counts as support.\n')
    })

    test('with settings keeps them', async () => {
      const computer = await connected(shell, mine, { tools: ['claude'] })
      await git(computer, 'https://alice:secret@github.com/Acme/Support')
      const { text } = await computer.run('connect/project/support', ['y'], { cwd: `${computer.home}/work` })
      expect(text).toStartWith('Repository Acme/Support will count as project support\n')
      const headers = (margin: string) => indented('"headers": {\n    "x-ix-project": "support"\n}', margin)
      expect(repository(computer)).toEqual({
        'work/.claude/settings.json': mine['work/.claude/settings.json'].replace('X-Ix-Project: old', 'x-ix-project: support'),
        'work/opencode.json': `{\n    "provider": {\n        "anthropic": { "options": {\n${headers('            ')}\n        } }\n    },\n    "providers": {\n        "acme": {\n${headers('            ')}\n        },\n        "openai": {\n${headers('            ')}\n        }\n    }\n}\n`,
      })
      expect(acme.seen.some(({ body }) => body.includes('secret@'))).toBe(false)
    })

    test('is not touched when somebody has changed it since the question', async () => {
      const computer = await connected(shell, mine), later = '{ "later": true }\n'
      await git(computer, 'https://github.com/Acme/Later')
      const { text, exit } = await computer.run('connect/project/support', [() => { computer.write('work/opencode.json', later); return 'y' }], { cwd: `${computer.home}/work` })
      expect([exit, text.split('\n').at(-2)?.replace(/^.*\/work\//, '')]).toEqual([1, 'opencode.json was changed in the meantime, so nothing was written. Run this line again.'])
      expect(repository(computer)).toEqual({ ...mine, 'work/opencode.json': later })
      expect(acme.projects.get('support')).not.toContain('github.com/Acme/Later')
    })

    test('is not touched when the gateway refuses', async () => {
      const computer = await connected(shell, mine)
      await git(computer)
      const run = (id: string, answers: string[]) => computer.run(`connect/project/${id}`, answers, { cwd: `${computer.home}/work` })
      expect((await run('suport', ['y'])).text).toEndWith('\nThere is no project "suport". Nothing was changed.\n')
      acme.keys.get(computer.key)!.project = 'support'
      expect((await run('support', ['y'])).text).toEndWith('\nKey Alice always counts as support. Nothing was changed.\n')
      expect(repository(computer)).toEqual(mine)
      expect((await computer.run('connect/project/support', [])).text).toBe('Run this line inside the repository.\n')
      await computer.start('git', ['remote', 'remove', 'origin'], computer.path('work'))
      expect((await run('support', [])).text).toBe('This repository has no remote "origin". Add it and run the line again.\n')
    })
  })
})

test.each<Kind>(['sh', 'ps1'])('no program is named in the core of the script for %s', kind => {
  const core = readFileSync(`${import.meta.dir}/../../connect/connect.${kind}`, 'utf8').split('\n').filter(line => !/^\s*#/.test(line)).join('\n')
  expect(core.match(/claude|codex|\bomp\b|opencode/gi)).toBeNull()
  expect(joined(kind)).toContain(kind === 'sh' ? "known='claude-code codex omp opencode'" : "$known = @('claude-code', 'codex', 'omp', 'opencode')")
})

test('the real settings of this computer are as they were', () => { expect(realSettings()).toEqual(before) })
