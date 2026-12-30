// Two languages, one documentation: the same pages, the same parts, and no change that reaches only one of them.
import { join } from 'node:path'
import type { Config } from '../config'
import type { Page, Site } from './markdown'

/** A fingerprint of the page in each language, in the order of `config.languages`. */
type Pair = string[]
/**
 * docs/languages.txt: what both texts of a page looked like when somebody last said that they mean the same.
 * Git keeps the lines of both sides when branches meet (.gitattributes), so a page may have several.
 */
export type Pairs = Map<string, Pair[]>

const store = (config: Config) => join(config.content, 'languages.txt')
export async function loadPairs(config: Config) {
  const pairs: Pairs = new Map()
  const file = Bun.file(store(config))
  for (const line of await file.exists() ? (await file.text()).split('\n') : []) {
    const [path = '', ...pair] = line.split(' ')
    if (path.endsWith('.md')) pairs.set(path, [...pairs.get(path) ?? [], pair])
  }
  return pairs
}

const GENERATED = /^(<!-- gen:.* -->)\n[\s\S]*?^<!-- \/gen -->$/gm
/** What a translator has to look at. Generated text, search words and short titles for the menu are not part of it. */
const print = ({ meta: { title, description, fix }, body }: Page) =>
  new Bun.CryptoHasher('sha256').update(JSON.stringify([title, description, fix, body.replace(GENERATED, '$1')])).digest('hex').slice(0, 12)

function both({ config, pages }: Site) {
  const paths = [...new Set([...pages.values()].map(({ path }) => path))].sort()
  return paths.map(path => [path, config.languages.map(language => pages.get(`${language}/${path}`))] as const)
}

/** Which of the texts nobody has compared with the other one yet. */
function unknown(now: Pair, known: Pair[] = []) {
  if (known.some(pair => pair.every((print, index) => print === now[index]))) return []
  const changed = now.flatMap((print, index) => known.some(pair => pair[index] === print) ? [] : [index])
  // Each text is known, but not next to the other one: two branches have met here.
  return changed.length ? changed : now.map((_, index) => index)
}

/** Says of every page that somebody has to translate, and of every page whose parts differ. */
export function checkLanguages(site: Site, pairs: Pairs) {
  const { config: { languages }, problems } = site
  const unpaired: string[] = []
  for (const [path, texts] of both(site)) {
    const missing = languages.filter((_, index) => !texts[index])
    if (missing.length) { problems.add(`${missing[0]}/${path}: no such page, ${texts.find(Boolean)!.file} exists`); continue }
    const pages = texts as Page[]
    const changed = unknown(pages.map(print), pairs.get(path))
    if (changed.length === pages.length) unpaired.push(path)
    else for (const index of changed) {
      const page = pages[index]!
      const other = pages.find(other => other !== page)!
      problems.add(`${other.file}: ${page.file} has changed and this page has not. Translate the change, or say that there is nothing to translate: mise run docs:same ${path.replace(/\.md$/, '')}`)
    }
    const [first, ...rest] = pages.map(page => ({ page, parts: skeleton(page) }))
    for (const { page, parts } of rest) {
      const at = Array.from({ length: Math.max(parts.length, first!.parts.length) }, (_, index) => index).find(index => parts[index]?.text !== first!.parts[index]?.text)
      if (at === undefined) continue
      const [here, there] = [parts[at], first!.parts[at]]
      problems.add(`${page.file}:${here?.line ?? page.offset}: ${there ? `${first!.page.file}:${there.line} has ${there.text} here` : `${first!.page.file} has nothing here`}, this page has ${here?.text ?? 'nothing'}`)
    }
  }
  unpaired.push(...[...pairs.keys()].filter(path => !languages.some(language => site.pages.has(`${language}/${path}`))))
  if (unpaired.length) problems.add(`languages.txt is out of date, run "mise run docs:fill". New, gone or changed in both languages: ${unpaired.join(', ')}`)
}

/** Headings, generated blocks, tabs, pictures and samples in the order of the page. Words are free, code is not, except for its comments and questions. */
function skeleton({ body, offset }: Page) {
  const parts: { line: number; text: string }[] = []
  const lines = body.replace(GENERATED, whole => whole.replace(/\n[\s\S]*/, inner => inner.replace(/[^\n]+/g, ''))).split('\n')
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at]!
    const add = (text: string) => parts.push({ line: at + offset, text })
    const fence = /^\s*```(.+)$/.exec(line)
    if (fence) {
      const start = at
      while (++at < lines.length && !/^\s*```\s*$/.test(lines[at]!));
      const code = lines.slice(start + 1, at).join('\n').replace(/("content":\s*)"(?:[^"\\]|\\.)*"/g, '$1"…"').replace(/(^|\s)(?:#|\/\/) .*$/gm, '').replace(/\s+/g, ' ').trim()
      parts.push({ line: start + offset, text: `\`\`\`${fence[1]!.trim()} ${code.length > 60 ? `${code.slice(0, 40)}… (${Bun.hash(code).toString(36)})` : code}` })
      continue
    }
    const heading = /^(#{2,})\s.*?(\{#[\w-]+\})?\s*$/.exec(line)
    if (heading) add([heading[1], heading[2]].filter(Boolean).join(' '))
    else if (/^<!--/.test(line)) add(line.trim())
    for (const [, picture] of line.matchAll(/!\[[^\]]*\]\(([^)]*)\)/g)) add(`the picture ${picture}`)
  }
  return parts
}

/** Writes down that the texts of these pages mean the same. Without names: of all pages where both have changed. */
export async function pair(site: Site, pairs: Pairs, named?: string[]) {
  const lines: string[] = []
  for (const [path, texts] of both(site)) {
    if (texts.some(text => !text)) continue
    const now = texts.map(text => print(text!))
    const known = pairs.get(path) ?? []
    const changed = unknown(now, known).length
    const equal = !changed || (named ? named.includes(path.replace(/\.md$/, '')) : changed === now.length)
    for (const pair of equal ? [now] : known) lines.push([path, ...pair].join(' '))
  }
  const text = `# Pages that say the same in both languages. Written by "mise run docs:fill" and "mise run docs:same".\n${lines.join('\n')}\n`
  const file = Bun.file(store(site.config))
  if (!await file.exists() || await file.text() !== text) await file.write(text)
}
