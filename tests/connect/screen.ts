/** What stands in a window, up to the cursor, with all that has gone out of it at the top. The shells write as it comes, and
    Windows sends the changes of its own picture of the window instead, with the cursor put here and there. */
export class Screen {
  /** A sign in each place. A wide one has nothing in its second place. */
  private readonly lines: string[][] = [[]]
  /** The lines that were too long for the window and go on in the next one. */
  private readonly broken = new Set<number>()
  private row = 0
  private column = 0
  /** The line that is the first in the window. */
  private top = 0
  /** A sequence that has not come to its end yet. */
  private rest = ''

  constructor(private readonly rows: number, private readonly columns: number) {}

  /** Where the cursor is, counted from one, as a terminal tells it. */
  get place() { return `${this.row - this.top + 1};${Math.min(this.column + 1, this.columns)}` }
  /** The text as it was written: a line that the window has broken is one line. */
  toString() {
    const shown = [...this.lines.slice(0, this.row), this.filled()]
    return shown.map((line, row) => line.join('') + (row === this.row || this.broken.has(row) ? '' : '\n')).join('')
  }

  feed(text: string) {
    text = this.rest + text
    this.rest = /\x1b(\[[\d;?]*|\][^\x07\x1b]*|[()])?$/.exec(text)?.[0] ?? ''
    // A sequence for the terminal, one that names the window, a sign that moves the cursor, or words.
    for (const [piece, numbers = '', order] of text.slice(0, text.length - this.rest.length).matchAll(/\x1b\[([\d;?]*)([@-~])|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][^]|\x1b[^[\]]|[\r\n\b]|[^\x1b\r\n\b]+/g)) {
      const [first = 0, second = 0] = numbers.split(';').map(Number)
      if (order) this.obey(order, first, second)
      else if (piece === '\r') this.column = 0
      else if (piece === '\n') { this.go(this.row + 1); this.column = 0 }
      else if (piece === '\b') this.column = Math.max(0, this.column - 1)
      else if (piece[0] !== '\x1b') for (const sign of piece) this.write(sign)
    }
  }

  private obey(order: string, first: number, second: number) {
    const count = Math.max(1, first)
    if (order === 'A') this.go(Math.max(this.top, this.row - count))
    else if (order === 'B') this.go(Math.min(this.top + this.rows - 1, this.row + count))
    else if (order === 'C') this.column += count
    else if (order === 'D') this.column = Math.max(0, this.column - count)
    else if (order === 'G') this.column = count - 1
    else if (order === 'H') { this.go(this.top + count - 1); this.column = Math.max(1, second) - 1 }
    else if (order === 'J' && first === 2) this.clear(this.top)
    else if (order === 'J') { this.clear(this.row, this.column); this.clear(this.row + 1) }
    else if (order === 'K') this.clear(this.row, first === 2 ? 0 : this.column, this.row + 1)
    else if (order === 'X') this.filled().splice(this.column, count, ...' '.repeat(count))
  }
  /** Takes away what stands from this place on, up to the line `end`. */
  private clear(row: number, column = 0, end = this.lines.length) {
    for (; row < end; row++) {
      this.lines[row].length = Math.min(this.lines[row].length, column)
      this.broken.delete(row)
    }
  }
  private write(sign: string) {
    const wide = sign >= '\u3000'
    if (this.column + (wide ? 2 : 1) > this.columns) {
      this.broken.add(this.row)
      this.go(this.row + 1)
      this.column = 0
    }
    const signs = wide ? [sign, ''] : [sign]
    this.filled().splice(this.column, signs.length, ...signs)
    this.column += signs.length
  }
  /** The line of the cursor, with something in every place before it. */
  private filled() {
    const line = this.lines[this.row]
    while (line.length < this.column) line.push(' ')
    return line
  }
  private go(row: number) {
    this.row = row
    this.top = Math.max(this.top, row - this.rows + 1)
    while (this.lines.length <= row) this.lines.push([])
  }
}
