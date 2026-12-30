// A computer made for one case: a home, the only programs that can be found, and a terminal or none. What is typed here
// is the line a person types, download included.
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join, sep } from 'node:path'
import { demandSandbox, folder, program, sandboxed } from '../clients/sandbox'
import type { Kind } from './gateway'
import { Screen } from './screen'

/** All that a script may lean on besides its shell, a JSON runtime for connect.sh, and git inside a repository. */
const UTILITIES: Record<Kind, string> = { sh: 'awk cat chmod cmp cp curl date dd diff dirname git grep head mkdir mktemp mv readlink rm rmdir sed sleep stty tail tr uname', ps1: 'cat chmod git sed uname' }
/** Those of the JSON runtimes that this machine has. */
export const RUNTIMES = Object.fromEntries(Object.entries({ node: program('node') ?? '', bun: process.execPath, osascript: '/usr/bin/osascript', python3: '/usr/bin/python3' }).filter(([, path]) => existsSync(path)))
export const WINDOWS = process.platform === 'win32'
/** What is called `sh` somewhere: on Debian, on macOS and most Linuxes, on Alpine. PowerShell 7 is there for quick rounds,
    the place for its script is Windows. */
const KINDS = WINDOWS ? ['powershell', 'pwsh'].map(name => ({ name, path: Bun.which(name) }))
  : [...['dash', 'bash', 'busybox'].map(name => ({ name, path: Bun.which(name, { PATH: '/usr/bin:/bin' }) })), { name: 'pwsh', path: program('pwsh') }]
/** Which of the two scripts a shell runs. */
export const kindOf = (shell: string): Kind => /(powershell|pwsh)(\.exe)?$/i.test(shell) ? 'ps1' : 'sh'
/** What a shell runs for an address, and the same with words behind it. */
export const inShell = (kind: Kind, url: string, words = '') => kind === 'sh' ? `curl -fsS ${url} | sh${words && ` -s -- ${words}`}`
  : words ? `& ([scriptblock]::Create((irm ${url}.ps1))) ${words}` : `irm ${url}.ps1 | iex`
/** The line a person is given. The one for Windows starts PowerShell itself, so any window there will do. */
export const lineOf = (kind: Kind, url: string, words = '') => kind === 'sh' ? inShell(kind, url, words) : `powershell -c "${inShell(kind, url, words)}"`
export const SHELLS = process.env.SHELLS?.split(',').map(name => Bun.which(name) ?? name) ?? KINDS.flatMap(({ path }) => path ?? [])
export const ABSENT = process.env.SHELLS ? [] : KINDS.flatMap(({ name, path }) => path ? [] : name)
/** The tools and what they answer to `--version`. */
const VERSIONS: Record<string, (version?: string) => string> = {
  claude: (version = '2.1.357') => `${version} (Claude Code)`, codex: (version = '0.165.0') => `codex-cli ${version}`, omp: (version = '19.7.1') => `omp/${version}`, opencode: (version = '2.6.7') => `opencode v${version}`,
  quill: (version = '1.4.2') => `Quill ${version}`,
}
export const TOOLS = ['claude', 'codex', 'omp', 'opencode']
/** What a program does instead of its work: it answers without asking anybody, never comes to an end, asks again and again
    without a word, ends without one, or complains in letters that are not UTF-8. Or it works, and leaves something running
    that has its outputs too. */
export type Acts = 'alone' | 'forever' | 'again' | 'silent' | 'foreign' | 'leaves'
export const STORE = '.config/intersection'
/** What these send. Every other answer is typed as it is, and at a question with Enter after it. */
const KEYS: Record<string, string> = { up: '\x1b[A', down: '\x1b[B', right: '\x1b[C', enter: '\r', space: ' ' }
/** Somebody closes the window. */
export const CLOSED = '<closed>'
export const CTRL_C = '\x03'
/** The end of the screen when the script waits for a line, and when it waits for a key. */
const LINE = /(\? \[[^\]\n]*\]|go on:) $/, KEY = WINDOWS ? /\nup\/down [^\n]*\n?$/ : /\nup\/down [^\n]*\n$/
/** What to type, and for something that is not a question also when: once the screen ends like this. A function does
    something before it is typed. */
export type Answer = string | [RegExp, string] | (() => string)
export type Typed = { text: string; exit: number }
type Options = {
  tools?: string[]; versions?: Record<string, string>; runtime?: string; system?: string; env?: Record<string, string>
  /** The width of the window. */
  columns?: number
  /** Where else programs are looked for. Only the real tools need it, and they need a sandbox. */
  path?: string
}

/** The machine is shared, so only a few scripts run at the same time. The one for Windows belongs to nobody else. */
export const LANES = WINDOWS ? 6 : 4
let free = LANES
/** No script needs so many milliseconds. */
const LIMIT = 90_000
const queue: (() => void)[] = []
async function turn<T>(work: () => Promise<T>) {
  if (free > 0) free--
  else await new Promise<void>(go => queue.push(go))
  try { return await work() } finally { const next = queue.shift(); next ? next() : free++ }
}

/** What Windows has to find to run anything at all. The rest of our own surroundings stays out. */
const SYSTEM = ['SystemRoot', 'SystemDrive', 'windir', 'ComSpec', 'PATHEXT', 'ProgramFiles', 'ProgramData', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE']

export class Computer {
  private readonly root = folder()
  readonly home = join(this.root, 'home')
  private readonly bin = join(this.root, 'bin')
  readonly kind: Kind

  /** By this name bash keeps to the rules, and busybox knows what it has to be. */
  private readonly sh = join(this.bin, 'sh')
  private readonly env: Record<string, string>
  private readonly columns: number
  /** Somebody who presses this so many milliseconds after the first word, whatever is on the screen, and nothing later. */
  leaves?: { by: string; after: number }
  /** When the last line printed its first word. */
  began = 0

  constructor(readonly gateway: { url: string }, private readonly shell: string, { tools = TOOLS, versions = {}, runtime = 'bun', system = 'Darwin', env, columns = 300, path }: Options = {}) {
    if (path) demandSandbox()
    this.columns = columns
    this.kind = kindOf(shell)
    for (const path of [this.home, this.bin, join(this.root, 'tmp')]) mkdirSync(path)
    const paths = [this.bin, ...path ? [path] : []], tmp = join(this.root, 'tmp')
    if (WINDOWS) {
      const { SystemRoot = 'C:\\Windows' } = process.env, git = dirname(Bun.which('git')!)
      // Without them PowerShell puts its cache into the folder where it is.
      for (const name of ['Roaming', 'Local']) mkdirSync(join(this.home, 'AppData', name), { recursive: true })
      this.env = {
        ...Object.fromEntries(SYSTEM.flatMap(name => process.env[name] ? [[name, process.env[name]]] : [])),
        // The last two are a home as well, for git for one, and Bun would add those of the person who runs the tests.
        USERPROFILE: this.home, HOMEDRIVE: this.home.slice(0, 2), HOMEPATH: this.home.slice(2), APPDATA: join(this.home, 'AppData/Roaming'), LOCALAPPDATA: join(this.home, 'AppData/Local'), TEMP: tmp, TMP: tmp, COMPUTERNAME: 'MacBook-Pro',
        PATH: [...paths, git, join(SystemRoot, 'System32'), SystemRoot, join(SystemRoot, 'System32/WindowsPowerShell/v1.0')].join(delimiter),
        // The real one asks Windows for the home, and gets that of the person who runs the tests.
        ...path && { CODEX_HOME: join(this.home, '.codex') }, ...env,
      }
    } else {
      this.env = { HOME: this.home, PATH: paths.join(delimiter), TMPDIR: tmp, LANG: 'en_US.UTF-8', TERM: 'xterm-256color', POWERSHELL_TELEMETRY_OPTOUT: '1', POWERSHELL_UPDATECHECK: 'Off', ...env }
      for (const name of UTILITIES[this.kind].split(' ')) symlinkSync(Bun.which(name, { PATH: '/usr/bin:/bin' })!, join(this.bin, name))
      if (this.kind === 'sh') {
        symlinkSync(shell, this.sh)
        symlinkSync(RUNTIMES[runtime], join(this.bin, runtime))
        // Arguments are visible to everybody on a computer, so they are kept here to look for keys in them.
        this.program('curl', `printf '%s\\n' "$*" >>${this.root}/curl.log\nexec /usr/bin/curl "$@"`)
      }
      this.program('uname', `case $1 in -n) echo MacBook-Pro.local ;; *) echo ${system} ;; esac`)
    }
    for (const tool of tools) this.install(tool, versions[tool])
  }

  install(tool: string, version?: string, acts?: Acts) {
    const said = VERSIONS[tool](version), env: Record<string, string> = { VERSION: /[\d.]+\d/.exec(said)![0], BUN_RUNTIME_TRANSPILER_CACHE_PATH: '0', ...acts && { ACTS: acts } }
    const script = join(import.meta.dir, 'tool.ts')
    // The way npm puts a program on Windows.
    if (WINDOWS) writeFileSync(join(this.bin, `${tool}.cmd`), ['@echo off', `if "%~1"=="--version" echo ${said}& exit /b 0`, ...Object.entries(env).map(([name, value]) => `set "${name}=${value}"`), `"${process.execPath}" "${script}" ${tool} %*`].join('\r\n') + '\r\n')
    else this.program(tool, `[ "$1" != --version ] || { echo '${said}'; exit; }\n${Object.entries(env).map(([name, value]) => `${name}=${value}`).join(' ')} exec ${process.execPath} ${script} ${tool} "$@"`)
  }
  program(name: string, text: string) {
    rmSync(join(this.bin, name), { force: true })
    writeFileSync(join(this.bin, name), `#!/bin/sh\n${text}\n`, { mode: 0o755 })
  }
  remove(name: string) { rmSync(join(this.bin, WINDOWS ? `${name}.cmd` : name)) }

  path(path: string) { return join(this.home, path) }
  write(path: string, text: string, mode = 0o644) {
    mkdirSync(dirname(this.path(path)), { recursive: true })
    writeFileSync(this.path(path), text)
    chmodSync(this.path(path), mode)
  }
  read(path: string) { return readFileSync(this.path(path), 'utf8') }
  edit(path: string, change: (text: string) => string) { this.write(path, change(this.read(path)), lstatSync(this.path(path)).mode & 0o777) }
  mode(path: string) { return (lstatSync(this.path(path)).mode & 0o777).toString(8) }
  /** Who may do what with a file, in the words of Windows. */
  rights(path: string) {
    const said = Bun.spawnSync(['icacls', this.path(path)]).stdout.toString()
    return said.replace(this.path(path), '').split('\n').map(line => line.trim()).filter(line => /:\(/.test(line))
  }
  has(path: string) { return existsSync(this.path(path)) }
  get key() { return this.has(`${STORE}/key`) ? this.read(`${STORE}/key`).trim() : '' }

  /**
   * Every settings file with its whole text. The address, the home and the key get short names. Our own folder is left
   * out, and so are the caches of the JSON runtimes.
   */
  files() {
    const all = Object.entries(this.under('')).filter(([path]) => !path.startsWith(STORE) && !/^(Library\/Caches|AppData|\.bun\/install\/cache|\.(local\/share|cache|config)\/powershell)\//.test(path))
    return Object.fromEntries(all.map(([path, text]) => [path, this.short(text)]))
  }
  /** What is in our own folder, without the texts. */
  store() { return Object.keys(this.under(STORE)).map(path => tidy(path.slice(STORE.length + 1))) }
  /** Copies made before a change, by the name of the file. */
  copies() { return Object.fromEntries(Object.entries(this.under(`${STORE}/backup`)).map(([path, text]) => [path.split('/').slice(4).join('/'), this.short(text)])) }
  /** What the scripts have left among the temporary files. */
  leftovers() { return readdirSync(join(this.root, 'tmp')) }
  /** The arguments curl was started with. */
  arguments() { return this.kind === 'sh' ? readFileSync(join(this.root, 'curl.log'), 'utf8') : '' }

  /** The address, the home and the key by short names, and paths written one way on every system. */
  private short(text: string) {
    let named = text.replaceAll(this.gateway.url, 'HOST')
    for (const home of [this.home, this.home.replaceAll('\\', '\\\\'), this.home.replaceAll('\\', '/')]) named = named.replaceAll(home, '/HOME')
    if (WINDOWS) named = named.replace(/(\/HOME|~)((?:\\{1,2}[\w.-]+)+)/g, (_, start: string, rest: string) => start + rest.replace(/\\+/g, '/'))
    return this.key ? named.replaceAll(this.key, 'KEY') : named
  }
  private under(from: string): Record<string, string> {
    if (!existsSync(this.path(from))) return {}
    return Object.assign({}, ...readdirSync(this.path(from)).sort().map(name => {
      const path = from ? `${from}/${name}` : name, kind = lstatSync(this.path(path))
      if (kind.isSymbolicLink()) return { [path]: `-> ${readlinkSync(this.path(path)).replaceAll(sep, '/')}` }
      return kind.isDirectory() ? this.under(path) : { [path]: this.read(path) }
    }))
  }

  /** The line a person is given: `connect/CODE`, `connect`, `connect/undo`, `connect/project/ID`. */
  run(address: string, answers?: Answer[], { more = '', cwd = this.home } = {}) {
    return this.fetch(`${this.gateway.url}/${address}`, answers, more, cwd)
  }
  /** The same from any gateway. */
  fetch(url: string, answers?: Answer[], more = '', cwd = this.home) { return this.type(inShell(this.kind, url, more), answers, cwd) }
  /** The same with a text that no gateway of ours serves. */
  play(text: string, answers?: Answer[], more = '') {
    this.write('line', text)
    if (this.kind === 'sh') return this.type(`sh ${more && `-s -- ${more} `}<${this.home}/line`, answers)
    return this.type(`& ([scriptblock]::Create([IO.File]::ReadAllText('${this.path('line')}'))) ${more}`, answers)
  }

  /** Types a line. With `answers` there is a terminal, and one of them is typed whenever the script waits. */
  type(line: string, answers?: Answer[], cwd = this.home): Promise<Typed> {
    const { env, columns, leaves } = this
    const command = this.kind === 'sh' ? [this.sh, '-c'] : [this.shell, '-NoLogo', '-NoProfile', ...WINDOWS ? ['-ExecutionPolicy', 'Bypass'] : [], '-Command']
    // With a fresh profile Windows PowerShell looks through all modules of the computer before its first command, unless it is
    // told where that is. Some surroundings have SIGPIPE switched off, and there a shell says so when it prints to nobody.
    const whole = this.kind === 'sh' ? `trap '' PIPE; ${line}` : `[Console]::OutputEncoding = [Text.Encoding]::UTF8; Import-Module Microsoft.PowerShell.Management, Microsoft.PowerShell.Utility; ${line}; exit $LASTEXITCODE`
    return turn(async () => {
      if (!answers) {
        // Detached means a session of its own, and that one has no terminal.
        const child = Bun.spawn(sandboxed([...command, this.kind === 'sh' ? `{ ${whole}; } 2>&1` : whole]), { cwd, env, detached: !WINDOWS, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' })
        const [text, complaints] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()])
        return { text: tidy(this.short((text + complaints).replaceAll('\r\n', '\n'))), exit: await child.exited }
      }
      const left = [...answers], decoder = new TextDecoder()
      const rows = 50, screen = new Screen(rows, columns)
      let fresh = '', answered = '', last = Date.now(), listed = 0, note = '', given: string | undefined, soon: Timer | undefined, gone = false
      const press = (terminal: Bun.Terminal, key: string) => { key === CLOSED ? terminal.close() : terminal.write(key) }
      const end = () => {
        note += `<still runs: ${running(child.pid)}>`
        try { WINDOWS ? child.kill() : process.kill(-child.pid, 'SIGKILL') } catch {}
      }
      let clock = setTimeout(end, LIMIT)
      this.began = 0
      const look = (terminal: Bun.Terminal, quiet = false) => {
        if (gone) return
        const seen = screen.toString(), [first] = left
        if (Array.isArray(first)) {
          if (first[0].test(seen)) { left.shift(); terminal.write(first[1]) }
          return
        }
        const waits = KEY.test(seen) ? '' : LINE.test(seen) ? '\n' : undefined, lists = seen.split('\nup/down ').length
        // An answer goes to a new question: to another screen, or to the list drawn once more. On a slow computer it takes a
        // while until a typed line shows up, and silence there means nothing.
        if (waits === undefined || seen.trimEnd() === answered && (waits || !quiet && !fresh.includes('up/down '))) return
        // Windows can still be showing what the keys before have done. Behind these two comes a new list, or none.
        if (WINDOWS && !waits && (given === 'enter' || given === 'd' ? lists <= listed : !left.length && !quiet)) return
        listed = lists
        const next = left.shift() as Exclude<Answer, [RegExp, string]> | undefined, answer = given = typeof next === 'function' ? next() : next
        if (answer === undefined) note = '<nobody answers>'
        gone = answer === CLOSED
        fresh = ''
        answered = seen.trimEnd()
        last = Date.now()
        press(terminal, answer === undefined ? CTRL_C : gone ? CLOSED : waits ? answer + (WINDOWS ? '\r' : waits) : KEYS[answer] ?? answer)
      }
      // Outside of Windows the terminal itself shows a key that comes while PowerShell does not read.
      const silent = this.kind === 'sh' || WINDOWS ? [] : ['/bin/sh', '-c', '/usr/bin/env -i /usr/bin/stty -echo; exec "$0" "$@"']
      const child = Bun.spawn(sandboxed([...silent, ...command, whole]), {
        cwd, env,
        terminal: {
          cols: columns, rows,
          data: (terminal, bytes) => {
            const text = decoder.decode(bytes, { stream: true })
            screen.feed(text)
            // A shell that is still starting itself sets its terminal up without a word.
            if (!this.began && screen.toString().trim()) {
              this.began = performance.now()
              if (leaves) {
                clearTimeout(clock)
                clock = setTimeout(() => {
                  gone = true
                  press(terminal, leaves.by)
                  clock = setTimeout(end, 60_000)
                }, leaves.after)
              }
            }
            // PowerShell asks where the cursor is, and every terminal answers that.
            if (text.includes('\x1b[6n')) terminal.write(`\x1b[${screen.place}R`)
            fresh += text
            last = Date.now()
            if (!WINDOWS) return look(terminal)
            // One change of the screen comes in several pieces there.
            clearTimeout(soon)
            soon = setTimeout(look, 60, terminal)
          },
        },
      })
      // Windows says nothing about a list that has been drawn again and looks the same.
      const watch = WINDOWS ? setInterval(() => { if (given && Date.now() - last > (left.length ? 500 : 10_000)) look(child.terminal!, true) }, 100) : undefined
      const exit = await child.exited
      clearTimeout(clock)
      clearInterval(watch)
      // A window takes the line with it, and what it has started ends a little later. Otherwise the line is the last to end.
      const until = performance.now() + (leaves?.by === CLOSED ? 60_000 : 100)
      while (leaves && runs(child.pid) && performance.now() < until) await Bun.sleep(20)
      if (leaves && runs(child.pid)) end()
      // The last picture of the window comes after the end of the one who has drawn it.
      while (WINDOWS && Date.now() - last < 300) await Bun.sleep(50)
      if (left.length && !gone) note += `<never asked, so not typed: ${left.join(', ')}>`
      // Windows does not say whether a line ends with spaces, and draws some of its own.
      const text = WINDOWS ? screen.toString().replace(/ +$/gm, '') : screen.toString()
      return { text: tidy(this.short(text)) + note, exit }
    })
  }

  /** Types a line into the plain command prompt of Windows. */
  async prompt(line: string) {
    const child = Bun.spawn(['cmd', '/d', '/s', '/c', `"${line}"`], { cwd: this.home, env: this.env, windowsVerbatimArguments: true, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' })
    const [text, complaints] = await Promise.all([new Response(child.stdout).bytes(), new Response(child.stderr).text()])
    // It speaks the old language of the console, in which every letter of ours is one byte.
    return { text: tidy(this.short((new TextDecoder('latin1').decode(text) + complaints).replaceAll('\r\n', '\n'))), exit: await child.exited }
  }
  /** Starts a program the way a person does, and gives what it prints. */
  async start(name: string, words: string[], cwd = this.home) {
    const command = WINDOWS ? ['cmd', '/d', '/c', name, ...words, '2>&1'] : ['/bin/sh', '-c', '"$0" "$@" 2>&1', name, ...words]
    const child = Bun.spawn(sandboxed(command), { cwd, env: this.env, stdin: 'ignore', stdout: 'pipe', stderr: 'ignore' })
    return this.short((await new Response(child.stdout).text()).replaceAll('\r\n', '\n'))
  }
}

/** Whether anything that belongs to a line still runs, and what. Windows has no groups that could be asked. */
const runs = (group: number) => { try { return process.kill(-group, 0) } catch { return false } }
function running(group: number) {
  if (WINDOWS) return 'the line'
  const { stdout } = Bun.spawnSync(['ps', '-A', '-o', 'pgid=', '-o', 'pid=', '-o', 'stat=', '-o', 'args='])
  return stdout.toString().split('\n').map(line => line.trim()).filter(line => line.startsWith(`${group} `)).join('; ')
}

/** A text the way a window shows it: the one of Windows keeps no tabs, only the spaces that they have become. */
export const shown = (text: string) => !WINDOWS ? text : text.replace(/^.*\t.*$/gm, line => [...line].reduce((all, letter) => letter === '\t' ? all.padEnd((Math.floor(all.length / 8) + 1) * 8) : all + letter, ''))

/** Times and dates change from run to run. */
const tidy = (text: string) => text.replace(/\d+\.\d s$/gm, 'N s').replace(/\d{4}-\d\d-\d\d-\d{4}(-\d+)?/g, 'DATE')
