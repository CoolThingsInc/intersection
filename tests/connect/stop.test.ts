// Ctrl-C, or the window closed, at a moment drawn at random: in the middle of a question to a program, of a key, of
// writing. Once has to be enough. The terminal is as it was, nothing runs on, nothing is left behind, and the settings are
// the old ones or the new ones. `CASES=1000 bun test tests/connect/stop.test.ts` tries more moments.
import { afterAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { Gateway } from './gateway'
import { sweep } from '../clients/sandbox'
import { CLOSED, Computer, CTRL_C, inShell, kindOf, LANES, SHELLS, WINDOWS } from './world'

setDefaultTimeout(3_600_000)
/** A run takes several seconds on Windows, and a minute there costs money. */
const CASES = Number(process.env.CASES ?? (WINDOWS ? 6 : 12))
const acme = new Gateway(18224)
afterAll(() => { acme.stop(); sweep() })

const OLD = { '.claude/settings.json': '{\n  "model": "opus"\n}\n', '.codex/config.toml': 'model = "gpt-5.5"\n', '.omp/agent/config.yml': 'theme: dark\n' }
const files = (computer: Computer) => JSON.stringify(computer.files())
/** Whether the terminal is as it was, and how the line has ended. `pendin` is set by the system itself whenever a terminal
    goes back to lines, until the next key. PowerShell takes care of its terminal by itself. */
const watched = (line: string) => `modes() { stty -a | sed "s/-*pendin//"; }; before=$(modes); trap : INT; ${line}; exit=$?
trap '' INT; [ "$before" = "$(modes)" ] && echo "same terminal, exit $exit"`

for (const shell of SHELLS) describe(`leaving in ${shell}`, () => {
  const kind = kindOf(shell), stopped = kind === 'sh' ? 130 : 1
  // On Linux PowerShell has lost one that came within a millisecond of a question. Its script is for Windows.
  const least = kind === 'ps1' && !WINDOWS ? 5 : 0

  /** Types a line on a new computer every time and leaves, any time after its first word. `check` looks at what only this
      line can get wrong. */
  async function leave(ready: () => Promise<Computer>, line: () => string, answers: string[], check: (computer: Computer, changed: boolean) => Promise<boolean>) {
    const run = async (leaves?: Computer['leaves']) => {
      const computer = await ready(), had = files(computer)
      computer.leaves = leaves
      const typed = await computer.type(kind === 'sh' ? watched(line()) : line(), answers), took = performance.now() - computer.began
      computer.leaves = undefined
      // One that comes at the very end shows up behind it.
      const exit = kind === 'ps1' ? typed.exit : Number(/same terminal, exit (\d+)\n(\^C)?$/.exec(typed.text)?.[1] ?? NaN)
      return { computer, text: typed.text, had, has: files(computer), took, exit }
    }
    // As many as there will be at the same time, because that is how long it takes then.
    const whole = await Promise.all(Array.from({ length: LANES }, () => run())), [{ has: done, had: before }] = whole
    expect(whole.map(({ exit, has }) => [exit, has !== before])).toEqual(whole.map(() => [0, true]))
    const took = Math.max(...whole.map(({ took }) => took))
    let count = 0
    const wrong = await Promise.all(Array.from({ length: CASES }, async (_, i) => {
      const leaves = { by: kind === 'ps1' || i % 4 ? CTRL_C : CLOSED, after: least + (i + Math.random()) / CASES * took }
      const { computer, text, had, has, exit } = await run(leaves), left = { store: computer.store(), leftovers: computer.leftovers() }
      if (exit === stopped) count++
      const ended = !text.includes('<still runs') && (leaves.by === CLOSED || !Number.isNaN(exit)), tidy = [had, done].includes(has) && !left.leftovers.length
      return ended && tidy && await check(computer, has !== had) ? [] : [{ ...leaves, text, has, ...left }]
    }))
    expect(wrong.flat()).toEqual([])
    // Somebody has really left while the script was running.
    expect(count).toBeGreaterThan(0)
  }

  const fresh = async () => {
    const computer = new Computer(acme, shell)
    for (const [path, text] of Object.entries(OLD)) computer.write(path, text)
    return computer
  }
  const connected = async () => {
    const computer = await fresh()
    await computer.run(`connect/${acme.code('Alice')}`, undefined, { more: '--yes' })
    return computer
  }

  // Its first word is ours, so this begins with the download.
  test('while it connects', () => leave(fresh, () => `echo begins; ${inShell(kind, `${acme.url}/connect/${acme.code('Alice')}`)}`, ['space', 'down', 'right', 'up', 'space', 'd', 'enter'],
    async (computer, changed) => changed ? computer.key !== '' : !computer.store().length))

  // This begins with the question. Before that, bash overlooks a Ctrl-C that comes just when `undo.sh` has its download.
  test('while it undoes, and the next time it gets to the end', () => leave(connected, () => inShell(kind, `${acme.url}/connect/undo`), ['y'], async computer => {
    await computer.run('connect/undo', undefined, { more: '--yes' })
    return files(computer) === JSON.stringify(OLD) && !computer.key
  }))
})
