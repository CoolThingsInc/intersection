// Stands between a program and the gateway, passes every byte on at once and keeps a copy, so that what the program has
// sent can be compared with what the provider got.
import { connect, createServer, type Socket } from 'node:net'

/** `at`: when its last byte came. */
export type Message = { at: number; first: string; headers: [name: string, value: string][]; body: Buffer }
export type Piece = { at: number; bytes: Buffer }
export type Talk = { asked: Piece[]; answered: Piece[]; /** When the program closed it. */ left?: number }

export class Wire {
  readonly talks: Talk[] = []
  /** A request with this word in its head is announced as so many bytes long, whatever follows. */
  readonly announced = new Map<string, number>()
  private readonly open = new Set<Socket>()
  private readonly server = createServer(near => {
    const far = connect(this.to, '127.0.0.1'), talk: Talk = { asked: [], answered: [] }
    this.talks.push(talk)
    for (const [from, into, kept] of [[near, far, talk.asked], [far, near, talk.answered]] as const) {
      this.open.add(from)
      from.setNoDelay(true)
      from.on('data', data => {
        // Text only comes from a socket that has been given an encoding.
        const bytes = data as Buffer
        kept.push({ at: performance.now(), bytes })
        into.write(from === near ? this.told(bytes) : bytes)
      })
      from.on('close', () => { if (from === near) talk.left ??= performance.now(); this.open.delete(from); into.destroy() })
      from.on('error', () => into.destroy())
    }
  })

  constructor(readonly port: number, readonly to: number) { this.server.listen(port, '127.0.0.1') }
  get url() { return `http://127.0.0.1:${this.port}` }
  stop() { for (const socket of this.open) socket.destroy(); this.server.close() }
  private told(bytes: Buffer) {
    for (const [word, length] of this.announced) if (bytes.includes(word)) return Buffer.from(bytes.toString('latin1').replace(/(?<=^content-length: )\d+/im, String(length)), 'latin1')
    return bytes
  }
  /** Everything the programs have asked, in the order of their connections. */
  get asked() { return this.talks.flatMap(({ asked }) => read(asked)) }
}

/** The whole HTTP messages in these pieces, chunked bodies put together. What has not arrived in full is left out. */
export function read(pieces: Piece[]): Message[] {
  const bytes = Buffer.concat(pieces.map(({ bytes }) => bytes)), all: Message[] = []
  let total = 0
  const ends = pieces.map(({ at, bytes }) => ({ at, end: total += bytes.length }))
  for (let at = 0; at < bytes.length;) {
    const end = bytes.indexOf('\r\n\r\n', at)
    if (end < 0) break
    const [first, ...lines] = bytes.toString('latin1', at, end).split('\r\n')
    const headers = lines.map((line): [string, string] => { const colon = line.indexOf(':'); return [line.slice(0, colon), line.slice(colon + 1).trim()] })
    const value = (name: string) => headers.find(([key]) => key.toLowerCase() === name)?.[1]
    const length = value('content-length'), from = end + 4
    const read = value('transfer-encoding') === 'chunked' ? chunks(bytes, from) : { body: bytes.subarray(from, from + Number(length ?? 0)), end: from + Number(length ?? 0) }
    if (!read || read.end > bytes.length) break
    at = read.end
    all.push({ at: ends.find(({ end }) => end >= at)!.at, first, headers, body: read.body })
  }
  return all
}

function chunks(bytes: Buffer, from: number): { body: Buffer; end: number } | undefined {
  const parts: Buffer[] = []
  for (let at = from; ;) {
    const line = bytes.indexOf('\r\n', at)
    if (line < 0) return
    const size = parseInt(bytes.toString('latin1', at, line), 16)
    if (size === 0) return { body: Buffer.concat(parts), end: line + 4 }
    parts.push(bytes.subarray(line + 2, line + 2 + size))
    at = line + 4 + size
    if (at > bytes.length) return
  }
}
