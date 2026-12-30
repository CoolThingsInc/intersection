// Runs programs so that they cannot touch anything of the person who runs the tests: an empty home, a clean environment
// and a sandbox without network, without the real home and without the keychain. On Linux that is room.ts.
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { room } from './room'

const REAL = homedir()

/** Settings and logins of the tools under test in the real home. */
const PRIVATE = ['.claude', '.claude.json', '.codex', '.omp', '.config/opencode', '.local/share/opencode', '.config/intersection']
/** Those of them that only change when somebody means it. The rest is written by every running session. */
const SETTINGS = ['.claude/settings.json', '.codex/config.toml', '.codex/auth.json', '.omp/agent/models.yml', '.omp/agent/config.yml', '.config/opencode', '.config/intersection']

const PROFILE = `(version 1)
(allow default)
(deny network*)
(allow network* (local ip "localhost:*") (remote ip "localhost:*"))
(allow network* (subpath "/private/tmp") (subpath "/private/var/folders"))
(deny file-write* (subpath "${REAL}"))
(deny file-read* ${PRIVATE.map(path => `(subpath "${REAL}/${path}")`).join(' ')})
(deny mach-lookup (global-name "com.apple.SecurityServer") (global-name "com.apple.securityd.xpc"))`

const lead = process.platform === 'linux' ? await room(PRIVATE)
  : process.platform === 'win32' ? new Error('Windows has none that needs no installation.')
  : (argv: string[]) => ['/usr/bin/sandbox-exec', '-p', PROFILE, ...argv]
/** Where no sandbox can be made, tests/connect does without: what it starts knows only the home that it is given. */
export const sandboxed = (argv: string[]) => lead instanceof Error ? argv : lead(argv)
/** Claude Code and the others know more, so they are not started without one. */
export function demandSandbox() {
  if (!(lead instanceof Error) || process.env.UNGUARDED) return
  throw new Error(`Nothing would keep the real programs from the network and from your own settings, because no sandbox can be made here: ${lead.message}
On a computer where there is nothing to lose, set UNGUARDED=1.`)
}

const made: string[] = []
/** An empty folder outside the real home. */
export function folder() {
  const path = realpathSync.native(mkdtempSync(join(tmpdir(), 'ix-')))
  made.push(path)
  return path
}
/** Takes them away. On Windows a folder stays for as long as a program is in it, and some need a moment to end. */
export function sweep() {
  for (const path of made.splice(0)) for (let tries = 0; ; tries++) {
    try { rmSync(path, { recursive: true, force: true }); break } catch (error) { if (tries === 50) throw error }
    Bun.sleepSync(100)
  }
}

/** Hashes of the real settings, to prove that a test run has not changed them. */
export function realSettings() {
  const found: Record<string, string> = {}
  const add = (path: string) => {
    const full = join(REAL, path)
    if (!existsSync(full)) found[path] = 'absent'
    else if (!statSync(full).isDirectory()) found[path] = new Bun.CryptoHasher('sha256').update(readFileSync(full)).digest('hex')
    else for (const name of readdirSync(full)) if (name !== 'node_modules') add(join(path, name))
  }
  SETTINGS.forEach(add)
  return found
}

/** The program itself, not a shim that looks for its settings in the home we take away. */
export function program(name: string) {
  const path = Bun.which(name)
  if (!path?.includes('/shims/')) return path && realpathSync(path)
  const { stdout, success } = Bun.spawnSync(['mise', 'which', name], { stderr: 'ignore' })
  if (success) return realpathSync(stdout.toString().trim())
  // mise names only what is switched on in this folder. What is installed can be tried all the same.
  const installs = join(dirname(path), '../installs')
  const found = readdirSync(installs).flatMap(tool => [join(installs, tool, 'latest', name), join(installs, tool, 'latest/bin', name)]).find(path => existsSync(path))
  return found ? realpathSync(found) : null
}

export type Ran = { exit: number | null; out: string; err: string }
export type Running = {
  cwd?: string
  env?: Record<string, string>
  /** Its standard input. */
  input?: string
  limit?: number
  /** Stopped as soon as it prints this. */
  until?: RegExp
  /** Ctrl-C is pressed when this has happened. */
  interrupt?: Promise<unknown>
}

/** Runs a program in the sandbox. */
export async function run(argv: string[], { home, cwd = home, env = {}, limit = 300_000, until, interrupt, input = '' }: Running & { home: string }): Promise<Ran> {
  // Detached means a group of its own, and all of it can be stopped: some of these programs start others.
  const child = Bun.spawn(sandboxed(argv), {
    cwd, detached: true, stdin: new Blob([input]), stdout: 'pipe', stderr: 'pipe',
    env: { HOME: home, TMPDIR: home, TERM: 'dumb', LANG: 'en_US.UTF-8', PATH: '/usr/bin:/bin:/usr/sbin:/sbin', ...env },
  })
  const stop = (signal: 'SIGTERM' | 'SIGINT' = 'SIGTERM') => { try { process.kill(-child.pid, signal) } catch {} }
  void interrupt?.then(() => stop('SIGINT'))
  const alarm = setTimeout(() => stop(), limit), printed = { out: '', err: '' }
  const read = async (from: ReadableStream<Uint8Array>, to: 'out' | 'err') => {
    const decoder = new TextDecoder()
    for await (const bytes of from) {
      printed[to] += decoder.decode(bytes, { stream: true })
      if (until?.test(plain(printed[to]))) stop()
    }
  }
  const [exit] = await Promise.all([child.exited, read(child.stdout, 'out'), read(child.stderr, 'err')])
  clearTimeout(alarm)
  return { exit: child.signalCode ? null : exit, ...printed }
}

/** Without colours, and with the quotes of a printed JSON as they were. */
export const plain = (text: string) => text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replaceAll('\\"', '"')
