// connect.sh and connect.ps1 have to say the same and know the same. What they do is compared by the other tests here, but
// PowerShell is not on every computer. This one only reads the two, so it finds everywhere that somebody has changed one of
// them and forgotten the other.
import { expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import type { Kind } from './gateway'

const FOLDER = `${import.meta.dir}/../../connect`
const read = (path: string) => readFileSync(`${FOLDER}/${path}`, 'utf8')

/** Said by one of them only, with the reason. */
const ALONE: Record<Kind, string[]> = {
  sh: [
    // Which script is for this system, and what this one needs besides itself.
    'On Windows run this: powershell -c "irm', 'This works on macOS, Linux and Windows. Elsewhere set the programs up by hand:', 'This needs one of node, bun or python3 to edit JSON. Nothing was changed.',
    // An argument of curl.
    'content-type: application/json',
  ],
  ps1: [
    // A program without functions for Windows, and signs that a batch file would take for commands.
    'Cannot be set up on Windows yet', 'cannot be passed on to',
    // Mistakes of ours in a program's file. A person never sees them.
    'not an object', 'not a pair:', 'not a text', 'not JSON',
  ],
}

/** Where a piece in brackets ends, quotes inside of it left out. */
function closing(text: string, at: number, close: string) {
  const open = text[at]
  for (let deep = 0; at < text.length; at++) {
    if (text[at] === '\\' || text[at] === '`') at++
    else if (text[at] === "'") at = text.indexOf("'", at + 1)
    else if (text[at] === '"') at = quoted(text, at).end
    else if (text[at] === open) deep++
    else if (text[at] === close && --deep === 0) return at
  }
  throw new Error('nothing closes this')
}
/** The text in double quotes at this place, with a gap for everything that is filled in, and the code in those gaps. */
function quoted(text: string, start: number): { end: number; said: string; inside: string[] } {
  const inside: string[] = []
  let said = '', at = start + 1
  while (text[at] !== '"') {
    if (text[at] === '\n' || text.startsWith('`n', at)) { said += '\0'; at += text[at] === '`' ? 2 : 1 }
    else if (text[at] === '\\' || text[at] === '`') { said += text[at + 1]; at += 2 }
    else if (text[at] === '$' && '({'.includes(text[at + 1])) {
      const end = closing(text, at + 1, text[at + 1] === '(' ? ')' : '}'), code = text.slice(at + 2, end)
      // `${model:+, starts with $model}` is a text as well.
      inside.push(text[at + 1] === '{' ? code.replace(/^\w+(?::[-+](.*))?.*$/s, (_, words = '') => `"${words}"`) : code)
      said += '\0'
      at = end + 1
    } else if (text[at] === '$' && /[A-Za-z0-9_]/.test(text[at + 1])) { said += '\0'; at += /^\$\w+/.exec(text.slice(at, at + 40))![0].length }
    else said += text[at++]
  }
  return { end: at, said, inside }
}
/** Every sentence in a script, cut where something is filled in. */
function sentences(kind: Kind, text: string): string[] {
  const found: string[] = []
  // The programs for awk, node and Python inside of connect.sh speak to nobody.
  if (kind === 'sh') text = text.replace(/<<'(JS|PY)'\n[^]*?\n\1\n/g, '\n')
  for (let at = 0; at < text.length; at++) {
    if (text[at] === '#' && /[\s;(]/.test(text[at - 1] ?? '\n')) at = text.indexOf('\n', at)
    else if (kind === 'sh' && text[at] === '\\' || text[at] === '`') at++
    else if (text[at] === "'") {
      let end = text.indexOf("'", at + 1)
      while (kind === 'ps1' && text[end + 1] === "'") end = text.indexOf("'", end + 2)
      const said = text.slice(at + 1, end)
      // What `printf` fills in is a gap too.
      found.push(...text.startsWith('printf ', at - 7) ? said.split(/%-?\d*s|\\n/) : [said])
      at = end
    } else if (text[at] === '"') {
      const { end, said, inside } = quoted(text, at)
      found.push(...said.split('\0'), ...inside.flatMap(code => sentences(kind, code)))
      at = end
    }
  }
  // Two words are a sentence. What has a line end or signs of a program in it is code.
  return found.map(said => said.replace(/ (curl -fsS|irm) ?$/, '').trim()).filter(said => /[A-Za-z]{2,}[,.:;]? [a-zA-Z]{2,}/.test(said) && !/[\n{}=|<>\\*^]| -\w/.test(said))
}
/** The names of the functions that a file has at the beginning of a line. */
const functions = (kind: Kind, text: string) => [...text.matchAll(kind === 'sh' ? /^([a-z_]+)\(\) \{/gm : /^function ([a-z_]+)/gm)].map(([, name]) => name)

const once = (all: string[]) => [...new Set(all)].sort()
const programs = readdirSync(`${FOLDER}/programs`).filter(name => name.endsWith('.sh')).map(name => name.slice(0, -3))

test('both scripts say the same', () => {
  const said = (kind: Kind) => once(sentences(kind, read(`connect.${kind}`))).filter(sentence => !ALONE[kind].some(alone => sentence.startsWith(alone)))
  expect(said('ps1')).toEqual(said('sh'))
  // The search itself has to find them.
  expect(said('sh').length).toBeGreaterThan(50)
})

test.each(programs)('%s has the same functions for both, and they say the same', program => {
  const sh = read(`programs/${program}.sh`), own = `programs/${program}.ps1`
  // Its words stand in one place, and connect.ps1 reads them there.
  const ps1 = existsSync(`${FOLDER}/${own}`) ? read(own) : '', code = sh.replace(/^[a-z_]+='[^']*'$/gm, '')
  expect(once(functions('ps1', ps1))).toEqual(once(functions('sh', sh)))
  expect(once(sentences('ps1', ps1))).toEqual(once(sentences('sh', code)))
})

test('the words of a program can be read by both', () => {
  for (const program of programs) {
    const text = read(`programs/${program}.sh`), begun = [...text.matchAll(/^([a-z_]+)='/gm)].map(([, name]) => name)
    // A quote inside of a word ends it too early in one of them, and a word that begins with nothing is not a word there.
    const whole = [...text.matchAll(/^([a-z_]+)='[^']*'$/gm)].map(([, name]) => name)
    expect([program, whole]).toEqual([program, begun])
    // PowerShell takes these for quotes.
    expect([program, /^[a-z_]+='[^']*[‘’‚‛]/m.test(text)]).toEqual([program, false])
  }
})
