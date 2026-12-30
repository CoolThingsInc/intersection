// Two sets of the real programs, the same on every computer: the newest, and an old one that many still have. They are
// fetched once, checked and kept in ~/.cache/intersection/programs. `SET=old bun test tests/clients` takes the second,
// `SET=installed` whatever this computer has.
import { chmodSync, existsSync, mkdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { folder, program, run } from './sandbox'

const SETS: Record<string, Record<string, string>> = {
  new: { claude: '2.1.358', codex: '0.180.0', omp: '19.8.14', opencode: '2.6.7' },
  // OpenCode 2.6 was the first to ask our list what a model can do.
  old: { claude: '2.1.300', codex: '0.162.1', omp: '18.11.1', opencode: '2.5.1' },
}
const SET = process.env.SET ?? 'new'

const mac = process.platform === 'darwin', windows = process.platform === 'win32', exe = windows ? '.exe' : ''
/** The same computer in the words of npm, of Rust and of those who publish on GitHub. */
const at = `${process.platform}-${process.arch}`, onGithub = at.replace('win32', 'windows')
const rust = `${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}-${mac ? 'apple-darwin' : windows ? 'pc-windows-msvc' : 'unknown-linux-musl'}`
type Archive = { url: string; hash: string }

async function json<T>(url: string, token?: string) {
  const answer = await fetch(url, { headers: token ? { authorization: `Bearer ${token}` } : {} })
  if (!answer.ok) throw new Error(`${url}: ${answer.status}`)
  return await answer.json() as T
}
async function npm(name: string, version: string): Promise<Archive> {
  const { dist } = await json<{ dist: { tarball: string; integrity: string } }>(`https://registry.npmjs.org/${name.replace('/', '%2f')}/${version}`)
  return { url: dist.tarball, hash: dist.integrity.replace('-', ':') }
}
async function github(repository: string, version: string, asset: string): Promise<Archive> {
  const { assets } = await json<{ assets: { name: string; digest: string; browser_download_url: string }[] }>(
    // Whoever asks without a name shares sixty questions an hour with all others at the same address. On GitHub that is many.
    `https://api.github.com/repos/${repository}/releases/tags/v${version}`, process.env.GITHUB_TOKEN)
  const { digest, browser_download_url } = assets.find(({ name }) => name === asset)!
  return { url: browser_download_url, hash: digest }
}
/** Where the makers keep a version, and which file in it is the program. */
const SOURCES: Record<string, { file: string; ask: (version: string) => Promise<Archive> }> = {
  claude: { file: `package/claude${exe}`, ask: version => npm(`@anthropic-ai/claude-code-${at}`, version) },
  codex: { file: `package/vendor/${rust}/bin/codex${exe}`, ask: version => npm('@openai/codex', `${version}-${at}`) },
  omp: { file: `omp${exe}`, ask: version => github('can1357/oh-my-pi', version, `omp-${onGithub}${exe}`) },
  opencode: { file: `opencode${exe}`, ask: version => github('anomalyco/opencode', version, `opencode-${onGithub}.${mac || windows ? 'zip' : 'tar.gz'}`) },
}

/** The file of a program, which is fetched when it is not here yet. */
async function kept(name: string, version: string) {
  const { file, ask } = SOURCES[name], folder = join(homedir(), '.cache/intersection/programs', `${name}-${version}`)
  if (existsSync(join(folder, file))) return join(folder, file)
  console.error(`Fetching ${name} ${version}`)
  const { url, hash } = await ask(version), bytes = new Uint8Array(await (await fetch(url)).arrayBuffer()), [kind, wanted] = hash.split(':')
  const found = new Bun.CryptoHasher(kind as 'sha256' | 'sha512').update(bytes).digest(kind === 'sha512' ? 'base64' : 'hex')
  if (found !== wanted) throw new Error(`${url} is not what its maker has published: ${found}`)
  const half = `${folder}.half`, archive = join(half, 'archive')
  rmSync(half, { recursive: true, force: true })
  mkdirSync(join(half, dirname(file)), { recursive: true })
  if (/\.(tgz|tar\.gz|zip)$/.test(url)) {
    writeFileSync(archive, bytes)
    // The one that comes with Git for Windows takes `C:` for another computer.
    const { success, stderr } = Bun.spawnSync([windows ? join(process.env.SystemRoot!, 'System32/tar.exe') : 'tar', '-xf', archive, '-C', half])
    if (!success) throw new Error(stderr.toString())
    rmSync(archive)
  } else writeFileSync(join(half, file), bytes)
  chmodSync(join(half, file), 0o755)
  renameSync(half, folder)
  return join(folder, file)
}

/** The programs of the chosen set, by the name that a person types. */
export const BINARIES: Record<string, string> = {}
await Promise.all(Object.keys(SOURCES).map(async name => {
  const path = SET === 'installed' ? program(name) : await kept(name, SETS[SET][name])
  if (!path) throw new Error(`${name} is not installed`)
  BINARIES[name] = realpathSync(path)
}))
/** omp before version 19 does without much that the later ones know: see where this is asked. */
const { out } = await run([BINARIES.omp, '--version'], { home: folder() })
export const OLD_OMP = Number(/\d+/.exec(out)![0]) < 19
