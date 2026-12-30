// The guides for agents and the pages about the inside are read before any code, so a wrong path or command there costs
// every time. Links lead to something, commands exist, each guide is short, and Claude Code finds what the others find.
import { existsSync, lstatSync, readFileSync, readlinkSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { expect, test } from 'bun:test'

const root = join(import.meta.dirname, '../..')
const listed = Bun.spawnSync(['git', 'ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root }).stdout.toString().split('\n')
const files = listed.filter(file => file && existsSync(join(root, file)))
const guides = files.filter(file => basename(file) === 'AGENTS.md')
const skills = files.filter(file => /^\.agents\/skills\/[^/]+\/SKILL\.md$/.test(file))
const internals = files.filter(file => /^internals\/[^/]+\.md$/.test(file))
const all = [...guides, ...skills, ...internals, 'ARCHITECTURE.md', 'CONTRIBUTING.md', 'SECURITY.md']
const text = (file: string) => readFileSync(join(root, file), 'utf8')
const tasks = new Set(Object.keys((Bun.TOML.parse(text('mise.toml')) as { tasks: object }).tasks))
/** The name GitHub gives to a heading. */
const anchor = (heading: string) => heading.trim().toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replaceAll(' ', '-')

test('there are guides and instructions at all', () => {
  expect(guides.length).toBeGreaterThan(5)
  expect(skills.length).toBeGreaterThan(3)
})

test.each(all)('%s: links lead somewhere', file => {
  const dead: string[] = []
  for (const [, target = ''] of text(file).matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^https?:/.test(target)) continue
    const [path = '', name] = decodeURI(target).split('#'), at = path ? join(dirname(join(root, file)), path) : join(root, file)
    if (!existsSync(at)) { dead.push(target); continue }
    if (name && !readFileSync(at, 'utf8').split('\n').some(line => /^#+ /.test(line) && anchor(line.replace(/^#+ /, '')) === name)) dead.push(target)
  }
  expect(dead).toEqual([])
})

test.each(all)('%s: commands and files exist', file => {
  const wrong: string[] = []
  for (const [, task = ''] of text(file).matchAll(/mise run ([a-z][a-z:-]*)/g)) if (!tasks.has(task)) wrong.push(`mise run ${task}`)
  for (const [, path = ''] of text(file).matchAll(/bun test ((?:\.\/[\w./-]+ ?)+)/g)) for (const one of path.trim().split(' ')) if (!existsSync(join(root, one))) wrong.push(one)
  // A path is named from the root or from the folder of the guide. Capitals stand for something to fill in.
  for (const [, path = ''] of text(file).matchAll(/`((?:\.?[\w-]+\/)+[\w.-]*)`/g)) {
    if (/[A-Z]{3,}/.test(path.replace(/README|AGENTS|SKILL|CLAUDE/g, '')) || /^(out|application)\//.test(path)) continue
    if (![root, dirname(join(root, file)), join(root, 'ix')].some(from => existsSync(join(from, path)))) wrong.push(path)
  }
  expect(wrong).toEqual([])
})

test('a guide is short enough to be read every time', () => {
  for (const file of guides) expect([file, text(file).split('\n').length <= 110]).toEqual([file, true])
  for (const file of skills) expect([file, text(file).split('\n').length <= 60]).toEqual([file, true])
})

test('Claude Code gets the same guides and instructions', () => {
  for (const file of guides) expect([file, text(join(dirname(file), 'CLAUDE.md')).trim()]).toEqual([file, '@AGENTS.md'])
  for (const file of skills) {
    const name = basename(dirname(file)), link = join(root, '.claude/skills', name)
    expect([name, lstatSync(link).isSymbolicLink() && readlinkSync(link)]).toEqual([name, `../../.agents/skills/${name}`])
    const [, head = ''] = /^---\n([\s\S]*?)\n---\n/.exec(text(file)) ?? []
    const { name: called, description = '' } = Bun.YAML.parse(head) as { name: string; description?: string }
    expect([called, description.length > 40]).toEqual([name, true])
  }
})

test('the first guide names every other one and every instruction', () => {
  for (const file of [...guides.filter(file => file !== 'AGENTS.md'), ...skills]) expect([file, text('AGENTS.md').includes(`(${file})`)]).toEqual([file, true])
})
