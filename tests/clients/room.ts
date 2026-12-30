// What sandbox-exec does on macOS, namespaces do on Linux. A room is made of them once, and every program is led into it.
// The network in there has no other computer, the real home can only be read, and the settings and logins in it are not
// there, nor are the keyring, the desktop and Docker, which are all reached through /run. That takes no rights, and no
// tools but those that every Linux has: util-linux and `ip`.
//
// 127.0.0.1 is another one in there, so whoever calls a server of ours is passed on through a socket in a folder.
// `bun room.ts FOLDER` is the inner end of that.
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { connect, createServer, type ListenOptions, type NetConnectOpts } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

/** From 18220 to 18229: every server of tests/connect and tests/clients is on one of these. */
const PORTS = Array.from({ length: 10 }, (_, i) => 18_220 + i)
const HOST = '127.0.0.1', READY = 'ready\n', PATH = '/usr/bin:/bin:/usr/sbin:/sbin'

/** Passes on whatever comes, both ways, and how each side ends. */
async function pass(at: ListenOptions, to: NetConnectOpts) {
  const server = createServer({ allowHalfOpen: true }, near => {
    const far = connect({ allowHalfOpen: true, ...to })
    for (const [from, into] of [[near, far], [far, near]]) {
      from.setNoDelay(true)
      from.on('error', () => into.destroy())
      from.pipe(into)
    }
  })
  server.listen(at).unref()
  await once(server, 'listening')
}

/** In the room, as its root. Whatever is mounted inside the home has to be told by itself that it is only read. */
const SET_UP = `set -eu
home=$1 bun=$2 door=$3 folder=$4
shift 4
ip link set lo up
mount --rbind "$home" "$home"
for at in $(findmnt -rnRo TARGET "$home"); do mount -o remount,bind,ro "$at"; done
for path; do
  if [ -d "$home/$path" ]; then mount -t tmpfs none "$home/$path"
  elif [ -e "$home/$path" ]; then mount --bind /dev/null "$home/$path"; fi
done
mount -t tmpfs none /run
exec "$bun" "$door" "$folder"`

/** Makes a room that has nothing of `hidden` in the home, for as long as this process lives. The answer leads a program into
    it, or says why there is none. */
export async function room(hidden: string[]): Promise<((argv: string[]) => string[]) | Error> {
  const tool = (name: string) => Bun.which(name, { PATH }) ?? name
  const folder = mkdtempSync(join(tmpdir(), 'ix-room-'))
  for (const port of PORTS) await pass({ path: join(folder, String(port)) }, { host: HOST, port })
  const child = Bun.spawn([
    tool('unshare'), '--user', '--map-root-user', '--mount', '--net', '--', '/bin/sh', '-c', SET_UP, 'sh', homedir(), process.execPath, import.meta.path, folder, ...hidden,
  ], { env: { PATH }, stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' })
  child.unref()
  const { value } = await child.stdout.getReader().read()
  if (new TextDecoder().decode(value) !== READY) {
    rmSync(folder, { recursive: true })
    return new Error((await new Response(child.stderr).text()).trim())
  }
  // Each of these becomes the next, so signals and the terminal are those of the program. The first one arrives as the
  // root of the room and in its topmost folder.
  const enter = [
    tool('nsenter'), '--target', child.pid, '--user', '--mount', '--net', '--preserve-credentials', '--',
    tool('unshare'), '--user', `--map-user=${process.getuid!()}`, `--map-group=${process.getgid!()}`, '--',
  ].join(' ')
  return argv => ['/bin/sh', '-c', `exec ${enter} /bin/sh -c 'cd "$0" && exec "$@"' "$PWD" "$@"`, 'sh', ...argv]
}

if (import.meta.main) {
  const [folder] = process.argv.slice(2)
  for (const port of PORTS) await pass({ host: HOST, port }, { path: join(folder, String(port)) })
  process.stdout.write(READY)
  // Whoever has made the room holds this open until he ends, however that happens.
  for await (const _ of process.stdin);
  rmSync(folder, { recursive: true })
  process.exit()
}
