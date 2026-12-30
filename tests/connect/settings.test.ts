// The editors inside connect.sh and connect.ps1 on settings drawn at random. What they write has to parse as the old file plus ours, and
// undo has to bring back every byte, also after the way of setting a program up has changed. Judges are the parsers of Bun
// and versions of the same work that are slow and obvious. `SEED=7 CASES=5000 bun test tests/connect/settings.test.ts`
// draws others.
import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { joined } from './gateway'
import { folder, sweep } from '../clients/sandbox'
import { kindOf, RUNTIMES, SHELLS, WINDOWS } from './world'

setDefaultTimeout(600_000)
const CASES = Number(process.env.CASES ?? 40), SEED = Number(process.env.SEED ?? 1)
const SCRIPT = joined()
const heredoc = (word: string) => SCRIPT.split(`cat <<'${word}'\n`)[1].split(`\n${word}\n`)[0]
afterAll(sweep)

/** Numbers that look random and are the same on every run. */
class Draw {
  constructor(private state: number) {}
  below(n: number) {
    this.state = (this.state + 0x6d2b79f5) | 0
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) % n
  }
  pick<T>(from: readonly T[]) { return from[this.below(from.length)] }
  chance(percent: number) { return this.below(100) < percent }
  list<T>(most: number, make: () => T) { return Array.from({ length: this.below(most + 1) }, make) }
}
const draws = (salt: number, most = CASES) => Array.from({ length: most }, (_, i) => new Draw(SEED * 1_000_003 + salt * 7919 + i))

// ---------------------------------------------------------------------------------------------------------------- JSON

type Json = null | boolean | number | string | Json[] | { [name: string]: Json }
type Io = { exists(file: string): boolean; read(file: string): string; write(file: string, text: string): void }
type Set = { path: string; now?: string; entry?: Json; was: string | null; kept: number }
/** `pairs` and `others` are two ways to set the same program up. `theirs` is the connected file with a value of the person
    in the place of our last one, and `later` is what they have made of it since. */
type Case = { text: string; pairs: string[]; others: string[]; theirs: string; later: string }
type Step = { write: Record<string, string> } | { show: string } | { run: string[]; keep?: boolean }

const main: (args: string[], io: Io) => string = new Function(`${heredoc('JS')}\nreturn main`)()
const NAMES = ['env', 'provider', 'providers', 'anthropic', 'openai', 'settings', 'options', 'headers', 'baseURL', 'apiKey', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_CUSTOM_HEADERS', 'x', 'ключ', 'a \\"b\\"', '\\u0065nv']
const STRINGS = ['""', '"x"', '"{"', '"}, {"', '"a\\\\"', '"\\"env\\": {"', '"\\u00e9 é 🙂"', '"line\\nX-Team: core\\nx-ix-project: old"', '"https:\\/\\/old.example.com"', '"sk-old"', '"# intersection"']
const ENTRY = '{"name":"Acme é","settings":{"baseURL":"https://gw.example.com/v1"},"models":{"a/b.c":{},"d":{"n":[1,"x"]}}}'
const PAIRS = [
  ['env.ANTHROPIC_BASE_URL=https://gw.example.com', 'env.ANTHROPIC_AUTH_TOKEN=@key'],
  ['env.ANTHROPIC_BASE_URL=https://gw.example.com', 'x=gpt-5.5', 'env.ANTHROPIC_AUTH_TOKEN=@key', 'env.ANTHROPIC_CUSTOM_HEADERS=1'],
  ['providers.x:=entry', 'x=x/a/b.c'],
  ['providers.anthropic.settings.baseURL=https://gw.example.com/v1', 'providers.anthropic.settings.apiKey={file:~/key}', 'provider.openai.options.baseURL=https://gw.example.com/v1'],
  ['provider.openai.options.baseURL=https://gw.example.com/v1', 'providers.anthropic.settings.apiKey={file:~/key}'],
  ['env.ANTHROPIC_CUSTOM_HEADERS+=x-ix-project: support'],
  ['providers.anthropic.headers.x-ix-project=support', 'provider.openai.options.headers.x-ix-project=support'],
]

/** A JSON text in one of three hands: on one line, laid out, or with spaces wherever they may stand. */
function document(draw: Draw) {
  const hand = draw.below(3), indent = draw.pick(['  ', '    ', '\t']), end = draw.chance(20) ? '\r\n' : '\n', colon = draw.pick([':', ': ', ' : '])
  const space = (depth: number) => hand === 0 ? '' : hand === 1 ? end + indent.repeat(depth) : draw.pick(['', ' ', '\n', '\t', '\r\n  ', '   '])
  const value = (depth: number): string => {
    const kind = draw.below(depth > 4 ? 2 : 6)
    if (kind === 0) return draw.pick(STRINGS)
    if (kind === 1) return draw.pick(['0', '1.0', '-2.50e+3', 'true', 'false', 'null'])
    const [open, close] = kind === 2 ? '[]' : '{}', parts = draw.list(4, () => (kind === 2 ? '' : `"${draw.pick(NAMES)}"${colon}`) + value(depth + 1))
    if (!parts.length) return draw.pick([open + close, open + space(depth) + close])
    return open + parts.map(part => space(depth + 1) + part).join(hand === 0 ? draw.pick([',', ', ']) : ',') + space(depth) + close
  }
  let text = ''
  do text = value(0); while (text[0] !== '{')
  return draw.pick(['', '\n', '  ']) + text + draw.pick(['', '\n', '\r\n\n'])
}

const object = (value: Json | undefined): value is { [name: string]: Json } => typeof value === 'object' && value !== null && !Array.isArray(value)
const at = (top: Json, steps: string[]) => steps.reduce<Json | undefined>((o, name) => object(o) ? o[name] : undefined, top)

/** The slow and obvious edit: parse, assign. Undefined when something on the way is no object. */
function assigned(text: string, pairs: string[], key: string) {
  const top: Json = JSON.parse(text)
  for (const pair of pairs) {
    const [, path, kind, now] = /^([^=+:]+)([+:]?)=([^]*)$/.exec(pair)!, steps = path.split('.')
    let last: Json = top
    for (const name of steps.slice(0, -1)) {
      if (!object(last)) return
      last = last[name] ??= name in last ? null : {}
    }
    if (!object(last)) return
    const old = last[steps.at(-1)!]
    if (kind === '+' && typeof (old ?? '') !== 'string') return
    const others = kind === '+' ? String(old ?? '').split('\n').filter(line => line.trim() && !/^\s*x-ix-project\s*:/i.test(line)) : []
    last[steps.at(-1)!] = kind === ':' ? JSON.parse(ENTRY) as Json : [...others, now === '@key' ? key : now].join('\n')
  }
  return top
}

/** The slow and obvious undo, on parsed values. */
function restored(text: string, set: Set[], key: string) {
  const top: Json = JSON.parse(text)
  for (const { path, now, entry, was, kept } of set.toReversed()) {
    const steps = path.split('.'), there = at(top, steps)
    if (entry ? !object(there) : there !== (now === '@key' ? key : now)) continue
    for (let n = steps.length; n > kept; n--) {
      const holder = at(top, steps.slice(0, n - 1)), name = steps[n - 1]
      if (!object(holder)) break
      if (n === steps.length && was !== null) { holder[name] = JSON.parse(was); break }
      if (n < steps.length && Object.keys(holder[name] as object).length) break
      delete holder[name]
    }
  }
  return top
}

/** What a person might do to the file later: anything. */
function changed(draw: Draw, text: string) {
  const top: Json = JSON.parse(text), objects: { [name: string]: Json }[] = []
  const walk = (value: Json) => { if (typeof value === 'object' && value) { if (object(value)) objects.push(value); Object.values(value).forEach(walk) } }
  walk(top)
  for (let n = draw.below(3); n >= 0; n--) {
    const one = draw.pick(objects), name = draw.pick([...Object.keys(one), ...NAMES.slice(0, 13)])
    if (draw.chance(40)) delete one[name]
    else one[name] = draw.pick<Json>(['later', 7, { later: true }, {}, null])
  }
  return JSON.stringify(top, null, draw.pick([0, 2, '\t']))
}

/** What happens to one file. A step that is run or shown gives one text, and `keep` makes it the new text of the file. */
function steps({ text, pairs, others, theirs, later }: Case): Step[] {
  const edit = (key: string, old: string, pairs: string[]): Step => ({ run: ['edit', 'record', 'tool', 'file', 'file', key, old, ...pairs], keep: true })
  const undo = (key: string): Step => ({ run: ['undo', 'record', 'file', 'file', key] })
  return [
    { write: { file: text, first: 'sk-ix-first\n', second: 'sk-ix-second\n', entry: ENTRY } },
    edit('first', 'absent', pairs), undo('first'),
    edit('second', 'first', pairs), undo('second'),
    edit('second', 'second', others), undo('second'),
    edit('second', 'second', pairs), { write: { file: theirs } }, edit('second', 'second', pairs.slice(0, -1)), { show: 'record' },
    { write: { file: later } }, undo('second'), edit('second', 'second', pairs), { show: 'record' },
  ]
}
function played(one: Case) {
  const files: Record<string, string> = {}, out: string[] = []
  const io: Io = { exists: file => file in files, read: file => files[file], write: (file, text) => { files[file] = text } }
  for (const step of steps(one)) {
    if ('write' in step) Object.assign(files, step.write)
    else if ('show' in step) out.push(files[step.show] ?? '')
    else try {
      out.push(main(step.run, io))
      if (step.keep) files.file = out.at(-1)!
    } catch { out.push('refused') }
  }
  return out
}

// These cost nothing beside the ones that start a shell.
const cases: Case[] = draws(1, CASES * 10).map(draw => {
  const text = document(draw), pairs = draw.pick(PAIRS), others = draw.pick(PAIRS), connected = assigned(text, pairs, 'sk-ix-second')
  const theirs = connected && assigned(JSON.stringify(connected), [`${pairs.at(-1)!.split(/[+:]?=/)[0]}=mine`], '')
  return { text, pairs, others, theirs: theirs ? JSON.stringify(theirs) : text, later: changed(draw, connected ? JSON.stringify(connected) : text) }
})

test('JSON: our values are added, nothing else moves, and undo brings back every byte', () => {
  let edited = 0
  for (const one of cases) {
    const { text, pairs, others, theirs, later } = one
    const [first, back, second, backAgain, other, backFromOther, again, untouched, record, mended] = played(one)
    const wanted = assigned(text, pairs, 'sk-ix-first'), otherwise = assigned(text, others, 'sk-ix-second')
    expect([back, backAgain, backFromOther]).toEqual([text, text, text])
    if (wanted) {
      edited++
      const same = first.replaceAll('sk-ix-first', 'sk-ix-second')
      // A value of the person in the place of ours is theirs: when we do not want ours any more, there is nothing to do.
      expect([JSON.parse(first), second, again, untouched]).toEqual([wanted, same, same, theirs])
    } else expect(first).toBe('refused')
    if (otherwise) expect(JSON.parse(other)).toEqual(otherwise)
    else expect(other).toBe('refused')
    const { files } = JSON.parse(record || '{"files":{}}') as { files: { file?: { set: Set[] } } }
    expect(JSON.parse(mended)).toEqual(restored(later, files.file?.set ?? [], 'sk-ix-second'))
  }
  // Most draws have to reach the point.
  expect(edited).toBeGreaterThan(cases.length / 2)
})

test.skipIf(!RUNTIMES.python3)('JSON: the Python version answers the same to a letter', async () => {
  const driver = `${heredoc('PY').replace(/\nsys\.stdout\.buffer.*$/, '')}
def play(steps):
    out = []
    if os.path.exists("record"): os.remove("record")
    for step in steps:
        if "write" in step:
            for name, text in step["write"].items(): write(name, text)
        elif "show" in step: out.append(read(step["show"]) if os.path.exists(step["show"]) else "")
        else:
            try: out.append(main(*step["run"]))
            except Exception:
                out.append("refused")
                continue
            if step.get("keep"): write("file", out[-1])
    return out
sys.stdout.buffer.write(json.dumps([play(steps) for steps in json.load(sys.stdin)]).encode())`
  const child = Bun.spawn([RUNTIMES.python3!, '-c', driver], { cwd: folder(), stdin: new Blob([JSON.stringify(cases.map(steps))]), stdout: 'pipe', stderr: 'pipe', env: { PATH: '/usr/bin:/bin', HOME: folder() } })
  const [out, err] = [await new Response(child.stdout).text(), await new Response(child.stderr).text()]
  expect(err).toBe('')
  const theirs: string[][] = JSON.parse(out)
  cases.forEach((one, i) => expect(theirs[i]).toEqual(played(one)))
})

/** Runs commands after the functions of connect.ps1, in the block that they stand in, and gives what they print. */
function powershell(shell: string, root: string, commands: string) {
  const text = joined('ps1').replace(/main @args\n\} @args\n$/, () => `${commands}\n}\n`)
  // Windows PowerShell takes a file without this mark for one in the language of the computer.
  writeFileSync(join(root, 'functions.ps1'), `\ufeff${text}`)
  const env = WINDOWS ? { SystemRoot: process.env.SystemRoot!, USERPROFILE: root, TEMP: root } : { HOME: root, TMPDIR: root }
  const { exitCode, stderr, stdout } = Bun.spawnSync([shell, '-NoLogo', '-NoProfile', ...WINDOWS ? ['-ExecutionPolicy', 'Bypass'] : [], '-File', join(root, 'functions.ps1')], { cwd: root, env })
  expect([stderr.toString(), stdout.toString(), exitCode]).toEqual(['', '', 0])
}
const POWERSHELLS = SHELLS.filter(shell => kindOf(shell) === 'ps1')

test.each(POWERSHELLS)('JSON: %s answers the same to a letter', shell => {
  // It takes a hundred times as long as the others.
  const root = folder(), few = cases.slice(0, CASES)
  writeFileSync(join(root, 'file'), '')
  // One case on a line: Windows PowerShell reads no JSON beyond two megabytes at once.
  writeFileSync(join(root, 'cases'), few.map(one => `${JSON.stringify(steps(one))}\n`).join(''))
  powershell(shell, root, `
$out = foreach ($line in [IO.File]::ReadLines("$PWD/cases")) {
  $files = @{}
  $record = dictionary
  $key = { param($name) if ($files.ContainsKey($name)) { $files[$name].Trim() } else { '' } }
  $steps = from_json $line
  to_json @(foreach ($step in $steps) {
    if ($step.Contains('write')) { foreach ($name in names $step['write']) { $files[$name] = $step['write'][$name] }; continue }
    if ($step.Contains('show')) { if ($record.Count) { to_json (dictionary files $record) } else { '' }; continue }
    $words = @($step['run'])
    try {
      $text = if ($words[0] -ceq 'undo') { undo_json $record "$PWD/file" $files['file'] (& $key $words[4]) }
      else { edit_json $record tool "$PWD/file" $files['file'] (& $key $words[5]) (& $key $words[6]) @(foreach ($pair in $words[7..99]) { $pair.Replace(':=entry', ":=$($files['entry'])") }) }
      if ($step['keep']) { $files['file'] = $text }
      $text
    } catch { 'refused' }
  })
}
[IO.File]::WriteAllLines("$PWD/out", [string[]]$out, $utf8)`)
  const theirs = readFileSync(join(root, 'out'), 'utf8').trimEnd().split('\n').map(line => JSON.parse(line) as string[])
  const name = JSON.stringify(`${root}/file`)
  few.forEach((one, i) => expect(theirs[i].map(text => text.replaceAll(name, '"file"'))).toEqual(played(one)))
})

// ------------------------------------------------------------------------------------------------------- TOML and YAML

const URL = 'http://127.0.0.1:18225'
/** What happens to each case: the way and the name are chosen, a file of the case is connected or taken back and the new
    text put beside it, and the lines that we have written are kept for a later round. */
type Move = { choose: { how?: string; as?: string } } | { connect: [string, string] } | { undo: [string, string] } | { keep: string } | { recall: string }

/** Runs functions of a script on every folder of `root`, without its last line, the call. */
function play(shell: string, root: string, program: string, moves: Move[]) {
  if (kindOf(shell) === 'ps1') return playWindows(shell, root, program, moves)
  writeFileSync(join(root, 'functions.sh'), SCRIPT.replace(/main "\$@"\n$/, ''))
  mkdirSync(join(root, 'tmp', program), { recursive: true })
  writeFileSync(join(root, 'tmp/access'), Object.entries(SAID).map(([name, value]) => `programs.${program}.${name}=${[value].flat().join(' ')}\n`).join(''))
  const commands = moves.map(move => {
    if ('choose' in move) return Object.entries(move.choose).map(pair => pair.join('=')).join(' ')
    if ('connect' in move) return `[ ! -f "$case/${move.connect[0]}" ] || connect_file "$case" ${move.connect.join(' ')}`
    if ('undo' in move) return `[ ! -f "$case/${move.undo[0]}" ] || undo_file "$case" ${move.undo.join(' ')}`
    return 'keep' in move ? `cp "$work/wrote" "$case/${move.keep}"` : `cp "$case/${move.recall}" "$work/wrote"`
  })
  const text = `. ./functions.sh
host=${URL} here=Acme code='' store=$PWD/store tmp=$PWD/tmp
use ${program}
: >"$work/files"
connect_file() { # CASE FROM TO
  rm -f "$work"/[0-9]* "$work/skip"
  cp "$1/$2" "$target"
  if compose; then
    cp "$work/1.new" "$1/$3" 2>/dev/null || cp "$target" "$1/$3"
    cp "$work/1.wrote" "$work/wrote"
  else
    cp "$work/skip" "$1/$3.skipped"
  fi
}
undo_file() { cp "$1/$2" "$target" && take_out "$target" >"$1/$3"; }
for case in "$PWD"/cases/*; do
  CODEX_HOME=$case
  say "$case" >"$work/folder"
  : >"$work/wrote"
  target=$(settings)
  ${commands.join('\n  ')}
done`
  const { exitCode, stderr } = Bun.spawnSync([shell, '-c', text], { argv0: 'sh', cwd: root, env: { PATH: '/usr/bin:/bin', HOME: root, LANG: 'en_US.UTF-8' } })
  expect([stderr.toString(), exitCode]).toEqual(['', 0])
}
const SAID = { url: `${URL}/v1`, messages_url: URL, providers: ['anthropic', 'openai'] }

function playWindows(shell: string, root: string, program: string, moves: Move[]) {
  const commands = moves.map(move => {
    if ('choose' in move) return Object.entries(move.choose).map(([name, value]) => name === 'as' ? `$run.as = '${value}'` : `$how = '${value}'`).join('; ')
    if ('connect' in move) return `if ([IO.File]::Exists("$case/${move.connect[0]}")) { connect_file ${move.connect.map(name => `"$case/${name}"`).join(' ')} }`
    if ('undo' in move) return `if ([IO.File]::Exists("$case/${move.undo[0]}")) { [IO.File]::Copy("$case/${move.undo[0]}", $target, $true); [IO.File]::WriteAllText("$case/${move.undo[1]}", (take_out $target)) }`
    return 'keep' in move ? `[IO.File]::WriteAllLines("$case/${move.keep}", [string[]]$work.wrote, $utf8)` : `$work.wrote = [IO.File]::ReadAllLines("$case/${move.recall}")`
  })
  powershell(shell, root, `
$run.windows = [IO.Path]::DirectorySeparatorChar -eq '\\'
$run.home = "$PWD"; $run.host = '${URL}'; $run.here = 'Acme'; $run.key_file = native "$PWD/store/key"
$run.access = from_json '${JSON.stringify({ programs: { [program]: SAID } })}'
$state['${program}'] = @{ files = dictionary; record = dictionary }
. use '${program}'
# omp changes this one itself, and it is not here.
function roles { }
function connect_file($from, $to) {
  $work.slots = @()
  $work.skip = ''
  [IO.File]::Copy($from, $target, $true)
  compose
  if ($work.skip) { [IO.File]::WriteAllText("$to.skipped", $work.skip); return }
  [IO.File]::WriteAllText($to, $work.slots[0].text)
  $work.wrote = $work.slots[0].wrote
}
foreach ($case in [IO.Directory]::GetDirectories("$PWD/cases")) {
  $env:CODEX_HOME = $work.folder = $case
  $work.wrote = @()
  $target = settings
  ${commands.join('\n  ')}
}`)
}
type Files = Record<string, string>
const load = (root: string): Files[] => readdirSync(join(root, 'cases')).sort().map(name =>
  Object.fromEntries(readdirSync(join(root, 'cases', name)).map(file => [file, readFileSync(join(root, 'cases', name, file), 'utf8')])))
const save = (root: string, name: string, texts: string[]) => texts.forEach((text, i) => {
  const path = join(root, 'cases', String(i).padStart(6, '0'))
  mkdirSync(path, { recursive: true })
  writeFileSync(join(path, name), text)
})

/** A text to which somebody has added a line. */
const ended = (text: string) => text && !text.endsWith('\n') ? `${text}\n` : text
type Way = { how?: string; as?: string }
/** Connects every text in the `first` way, connects again, undoes; then in the `second` way, and undoes that. At the end
    it undoes the first way once more after a change that `later` makes. */
function through(shell: string, program: string, [first, second]: [Way, Way], texts: string[], later: (connected: string, i: number) => string) {
  const root = folder()
  save(root, 'before', ['', ...texts])
  play(shell, root, program, [
    { choose: first }, { connect: ['before', 'connected'] }, { keep: 'wrote' }, { connect: ['connected', 'again'] }, { undo: ['connected', 'undone'] },
    { choose: second }, { connect: ['connected', 'switched'] }, { undo: ['switched', 'back'] },
  ])
  save(root, 'later', load(root).map(({ connected = '' }, i) => later(connected, i)))
  play(shell, root, program, [{ recall: 'wrote' }, { undo: ['later', 'mended'] }])
  const [empty, ...rest] = load(root)
  return { empty, rest }
}
/** One shell for each script is enough here: what a shell makes of a script is found out by connect.test.ts. */
const EACH = [...new Map(SHELLS.map(shell => [WINDOWS ? shell : kindOf(shell), shell])).values()]

test.each(EACH)('TOML in %s: the file means the same plus our provider, and undo brings back every byte', shell => {
  const key = expect.stringMatching(/[\\/]store[\\/]key$/)
  const ours = { name: 'Acme', base_url: `${URL}/v1`, wire_api: 'responses', auth: WINDOWS ? { command: 'cmd', args: ['/d', '/c', 'type', key] } : { command: 'cat', args: [key] } }
  const texts = draws(2).map(draw => {
    const line = (n: number) => draw.pick([
      `key_${n} = ${draw.pick(['1', '"x"', '"# not a comment"', 'true', '["a", "b"]', '[\n  "[x]", # one\n  "y",\n]', '{ a = 1 }'])}`,
      `text_${n} = """\n[model_providers.acme]\nmodel_provider = "text"\n# intersection\n"""`,
      `raw_${n} = '''\n[x]\n'''`, `# comment ${n}`, `# model_provider = "off"`, '', '  ', `indented_${n} = 1`.padStart(20),
    ])
    let n = 0
    const top = draw.list(6, () => line(n++))
    if (draw.chance(50)) top.splice(draw.below(top.length + 1), 0, draw.pick(['model_provider = "azure"', 'model_provider="azure" # mine', '  model_provider  =  "azure"', '"model_provider" = "azure"']))
    const tables = draw.list(4, () => [draw.pick([`[table_${n++}]`, `[projects."/w ${n++}"]`, `  [ spaced_${n++} ]`, `[[list_${n++}]]`, `[model_providers.other_${n++}]`]), ...draw.list(4, () => line(n++))])
    return [...top, ...tables.flat()].join('\n') + draw.pick(['', '\n', '\n\n', '\n\n\n'])
  })
  const ADDED = '\n[later]\nx = 1\n', CHOSEN = 'model_provider = "later"\n'
  const { empty, rest } = through(shell, 'codex', [{ how: 'default', as: 'acme' }, { as: 'team' }], texts, (connected, i) => i % 3 === 0 ? connected + ADDED : i % 3 === 1 ? connected.replace('model_provider = "acme"\n', CHOSEN) : `${ADDED.slice(1).replace('[later]\n', '')}${connected}`)
  expect([empty.undone, empty.back]).toEqual(['', ''])
  rest.forEach(({ before, connected, again, undone, switched, back, mended }, i) => {
    const { model_providers = {}, ...old } = Bun.TOML.parse(before) as { model_providers?: object }
    expect(Bun.TOML.parse(connected)).toEqual({ ...old, model_provider: 'acme', model_providers: { ...model_providers, acme: ours } })
    expect(Bun.TOML.parse(switched)).toEqual({ ...old, model_provider: 'team', model_providers: { ...model_providers, team: ours } })
    expect(again).toBe(connected)
    expect([undone, back]).toEqual([before, before])
    // Case 0 is the empty file, so the numbers are one off.
    const kind = (i + 1) % 3
    if (kind === 0) expect(mended).toBe(before + ADDED)
    else if (kind === 1) expect(mended).toBe(CHOSEN + before.split('\n').filter((_, n, all) => !chosenAt(all, n)).join('\n'))
    else expect(mended).toBe(`x = 1\n${before}`)
  })
})
/** Whether line `n` chooses a provider: before the first table and outside of a text in """ or '''. */
function chosenAt(lines: string[], n: number) {
  if (!/^\s*"?model_provider"?\s*=/.test(lines[n])) return false
  const top = lines.slice(0, n).join('\n').replace(/("""|''')[^]*?\1/g, '')
  return !/"""|'''/.test(top) && !/^\s*\[.*\]\s*(#.*)?$/m.test(top)
}

test.each(EACH)('YAML in %s: the file means the same plus our providers, and undo brings back every byte', shell => {
  type Providers = Record<string, { baseUrl: string }>
  const texts = draws(3).map(draw => {
    const step = draw.pick([2, 3, 4]), pad = ' '.repeat(step)
    let n = 0
    const child = () => draw.pick([
      `${pad}other_${n++}:\n${pad.repeat(2)}baseUrl: https://x.example.com # c\n${pad.repeat(2)}apiKey: "a: b"`, `${pad}flow_${n++}: { apiKey: X }`, `${pad}# comment ${n++}`, '', `${pad}"quoted ${n++}": 1`,
      `${pad}deep_${n++}:\n${pad.repeat(2)}acme:\n${pad.repeat(3)}x: 1\n${pad.repeat(2)}openai: 1`, `${pad}text_${n++}: |\n${pad.repeat(2)}providers:\n${pad.repeat(2)}  acme: 1`,
      ...(draw.chance(10) ? [`${pad}openai:\n${pad.repeat(2)}baseUrl: https://mine.example.com`, `${pad}'anthropic': {}`, `${pad}acme: {}`, `${pad}"acme":\n${pad.repeat(2)}x: 1`] : []),
    ])
    const other = () => draw.pick([`top_${n++}: 1`, `top_${n++}:\n  acme: 1`, `top_${n++}:\n- a\n- b`, `# comment ${n++}`, '', `block_${n++}: |\n  providers:\n    x: 1`])
    const providers = draw.chance(75) ? [draw.pick(['providers:', 'providers: # mine', 'providers:   ', ...(draw.chance(10) ? ['providers: {}', '"providers":', 'providers: { a: 1 }'] : [])])] : []
    const under = providers[0]?.startsWith('providers:') && !providers[0].includes('{') ? [`${pad}first:\n${pad.repeat(2)}x: 1`, ...draw.list(3, child)].slice(draw.chance(15) ? 1 : 0) : []
    return [...(draw.chance(10) ? ['---'] : []), ...draw.list(3, other), ...providers, ...under, ...draw.list(3, other)].join('\n') + draw.pick(['', '\n', '\n\n'])
  })
  const { empty, rest } = through(shell, 'omp', [{ how: 'own', as: 'acme' }, { how: 'instead' }], texts, connected => /^providers:.*$/m.test(connected) ? `${ended(connected)}later: 1\n` : connected)
  expect([empty.undone, empty.back]).toEqual(['', ''])
  let edited = 0
  for (const files of rest) {
    const { before, connected, again, undone, switched, back, mended } = files
    const { providers: theirs, ...others } = (Bun.YAML.parse(before) ?? {}) as { providers?: Providers }
    const mine = theirs ?? {}, foreign = /^(providers: *\{|"providers")/m.test(before), read = (text: string) => Bun.YAML.parse(text) as { providers: Providers }
    // Refusing is right for these, and only for these.
    expect('connected.skipped' in files).toBe(foreign || 'acme' in mine)
    if (!connected) continue
    edited++
    const { acme, ...rest } = read(connected).providers
    expect(acme.baseUrl).toBe(`${URL}/v1`)
    expect({ ...read(connected), providers: rest }).toEqual({ ...others, providers: mine })
    expect(again).toBe(connected)
    expect(undone).toBe(before)
    expect(mended).toBe(`${ended(before)}later: 1\n`)
    expect('switched.skipped' in files).toBe('anthropic' in mine || 'openai' in mine)
    if (!switched) continue
    const { anthropic, openai, ...left } = read(switched).providers
    expect([anthropic.baseUrl, openai.baseUrl]).toEqual([URL, `${URL}/v1`])
    expect({ ...read(switched), providers: left }).toEqual({ ...others, providers: mine })
    expect(back).toBe(before)
  }
  expect(edited).toBeGreaterThan(CASES / 2)
})
