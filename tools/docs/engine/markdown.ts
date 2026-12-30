// One page: from Markdown that also reads well on GitHub to HTML for people and plain Markdown for machines.
import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, join, normalize } from 'node:path'
import MarkdownIt, { type Token } from 'markdown-it'
import type { Config, Language } from '../config'
import type { Dictionary } from '../words/en'
import { summary } from './api'
import { breakable, codeBlock, escape, located, readFence, type Fence } from './code'
import { blocks, type Facts, type Made } from './facts'

export type Page = {
  language: Language
  /** The same in every language, for example errors/key_expired.md */
  path: string
  /** Path inside docs/, for example ru/errors/key_expired.md */
  file: string
  url: string
  meta: { title: string; description: string; /** A shorter title for the menu. */ menu?: string; keywords?: string; /** What to do, on pages of refusals. */ fix?: string }
  body: string
  /** Line of the file on which the body starts, so that messages point at the right place. */
  offset: number
}
export type Heading = { level: number; id: string; text: string; lasting: boolean; line: number }
export type Example = Fence & { file: string; line: number; code: string }
export type Rendered = {
  html: string
  markdown: string
  headings: Heading[]
  /** Names of tabs. A link can lead to one: `install.md#compose`. */
  tabs: string[]
  links: { target: string; anchor?: string; line: number }[]
  sections: { id: string; heading: string; text: string }[]
  examples: Example[]
}
export type Site = {
  config: Config
  words: Dictionary
  facts: Facts
  /** By file: en/limits.md, ru/limits.md */
  pages: Map<string, Page>
  problems: Set<string>
  notes: Set<string>
  /** What a draft may lack and a release may not. */
  gaps: Set<string>
  /** Screenshots of these pages: where each goes on the site, and its file. */
  pictures: Map<string, string>
}
type Env = { site: Site; page: Page; lines: number[]; result: Rendered; count: number }

const comment = (name: string) => new RegExp(`^<!--\\s*${name}\\s*-->$`)
const GEN = comment('gen:(\\w+) ?(.*?)')
const GEN_END = comment('/gen')
const TABS = comment('tabs:([\\w-]+)')
const TABS_END = comment('/tabs')
const BLOCK = comment('block:(\\w+)')
const BLOCK_END = comment('/block')
/** What only makes sense next to an installation, or only without one. */
const ONLY = comment('only:(installation|public)')
const ONLY_END = comment('/only')
const CALL = comment('call:([\\w-]+)')
const CALL_END = comment('/call')

export const slug = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')

/** Russian typesetting: a short word, a dash, a number and its unit never part at the end of a line. */
const typeset = (text: string, language: Language) => language !== 'ru' ? text : text
  .replace(/(?<=(?:^|[\s(«])[а-яё]{1,2}) (?=\S|$)/giu, '\u00a0')
  .replace(/ (?=—)/g, '\u00a0')
  .replace(/(?<=\d) (?=\d{3}(?!\d)|[а-яё%$])/giu, '\u00a0')

/** What the program says now, or `old` while it says nothing. A block that cannot be built says why in `problems`. */
function generate(name: string, argument: string, old: string, place: string, site: Site, { language }: Page): Made {
  try {
    if (!blocks[name]) throw new Error(`no block "${name}"`)
    const made = blocks[name](argument, site, language) ?? old
    return typeof made === 'string' ? { text: made, full: made } : made
  } catch (error) {
    site.problems.add(`${place}: ${(error as Error).message}`)
    return { text: old, full: old }
  }
}

/** The text of a page with fresh generated blocks, each between markers that the site needs for styling. */
function expand(page: Page, site: Site) {
  const source = page.body.split('\n')
  const text: string[] = []
  const lines: number[] = []
  const add = (part: string, origin: number) => { for (const line of part.split('\n')) { text.push(line); lines.push(origin + page.offset) } }
  for (let at = 0; at < source.length; at++) {
    const [, only] = ONLY.exec(source[at]!) ?? []
    if (only && !source.slice(at).some(line => ONLY_END.test(line))) site.problems.add(`${page.file}:${at + page.offset}: no <!-- /only -->`)
    if (only && (only === 'public') !== site.config.public) while (++at < source.length && !ONLY_END.test(source[at]!));
    if (only || ONLY_END.test(source[at] ?? '')) continue
    const [, name, argument = ''] = GEN.exec(source[at]!) ?? []
    if (!name) { add(source[at]!, at); continue }
    const place = `${page.file}:${at + page.offset}`
    const end = source.findIndex((line, index) => index > at && GEN_END.test(line))
    if (end < 0) { site.problems.add(`${place}: no <!-- /gen -->`); continue }
    const old = source.slice(at + 1, end).join('\n').trim()
    const fresh = generate(name, argument, old, place, site, page)
    if (fresh.text !== old) site.problems.add(`${place}: generated text is stale, run "mise run docs:fill"`)
    if (fresh.full) add(`<!-- block:${name} -->\n\n${fresh.full}\n\n<!-- /block -->`, at)
    at = end
  }
  return { text: text.join('\n'), lines }
}

/** The source with its generated blocks refreshed, for those who read it on GitHub. */
export const fill = (page: Page, site: Site) => page.body.replace(/^(<!-- gen:(\w+) ?(.*?) -->)\n([\s\S]*?)^<!-- \/gen -->$/gm, (_, open, name, argument, old) => {
  const { text } = generate(name, argument, old.trim(), page.file, site, page)
  return `${open}\n\n${text && `${text}\n\n`}<!-- /gen -->`
})

export function render(page: Page, site: Site): Rendered {
  const { text, lines } = expand(page, site)
  const result: Rendered = { html: '', markdown: '', headings: [], tabs: [], links: [], sections: [{ id: '', heading: '', text: '' }], examples: [] }
  result.html = md.render(text, { site, page, lines, result, count: 0 } satisfies Env)
  result.markdown = forMachines(text, page, site)
  return result
}

const md = new MarkdownIt({ html: true })
md.core.ruler.push('page', state => {
  const env = state.env as Env
  const { page, site, result } = env
  const problem = (token: Token, text: string) => site.problems.add(`${page.file}:${lineOf(token, env)}: ${text}`)

  for (const [index, token] of state.tokens.entries()) {
    const section = result.sections.at(-1)!
    // In a search result the cells of a table and the items of a list stand in one line.
    const say = (text: string) => { if (text) section.text += (/[^\s.!?:…]\s*$/.test(section.text) ? ' · ' : ' ') + text }
    if (token.type === 'table_open') table(state.tokens.slice(index, state.tokens.findIndex((other, end) => end > index && other.type === 'table_close')))
    if (token.type === 'heading_open') {
      const inline = state.tokens[index + 1]!
      const last = inline.children!.at(-1)!
      const id = /\s*\{#([\w-]+)\}\s*$/.exec(last.content)
      if (id) last.content = last.content.slice(0, id.index)
      const heading = { level: Number(token.tag[1]), text: plain(inline), id: id?.[1] ?? slug(plain(inline)), lasting: !!id, line: lineOf(token, env) }
      if (heading.level === 1) {
        if (heading.text !== page.meta.title) problem(token, `the heading differs from the title "${page.meta.title}"`)
      } else {
        if (result.headings.some(other => other.id === heading.id)) problem(token, `the anchor #${heading.id} is taken`)
        result.headings.push(heading)
        result.sections.push({ id: heading.id, heading: heading.text, text: '' })
      }
      token.attrSet('id', heading.id)
      // The heading of a call is what the reader presses to open it.
      const [, call] = CALL.exec(state.tokens[index - 1]?.content.trim() ?? '') ?? []
      if (call) {
        token.hidden = state.tokens[index + 2]!.hidden = true
        inline.children = []
      }
    } else if (token.type === 'inline' && state.tokens[index - 1]?.type !== 'heading_open') {
      say(plain(token))
    } else if (token.type === 'fence') {
      try {
        const fence = readFence(token.info)
        say(worthFinding(fence, token.content))
        parse(fence.language, token.content)
        if (fence.test) result.examples.push({ ...fence, file: page.file, line: lineOf(token, env), code: token.content })
      } catch (error) { problem(token, `broken example: ${(error as Error).message}`) }
    } else if (token.type === 'html_block' && ![TABS, TABS_END, BLOCK, BLOCK_END, CALL, CALL_END].some(known => known.test(token.content.trim()))) {
      if (!token.content.trim().startsWith('<!--')) problem(token, 'HTML does not belong in a page')
      token.hidden = true
    }
    if (token.type === 'inline') prepare(token, env, text => problem(token, text))
    // An image on its own line is a figure, and a figure cannot live inside <p>.
    if (token.type === 'paragraph_open' && state.tokens[index + 1]?.children?.length === 1 && state.tokens[index + 1]!.children![0]!.type === 'image')
      token.hidden = state.tokens[index + 2]!.hidden = true
  }

  // The first heading is drawn by the layout, next to the page buttons.
  const title = state.tokens.findIndex(token => token.type === 'heading_open' && token.tag === 'h1')
  if (title >= 0) state.tokens.splice(title, 3)
  state.tokens = groupTabs(state.tokens, state.Token, problem)
})

/** What the search keeps of a sample. A request repeats what the page says around it, and of an answer count the names and what they mean. */
function worthFinding({ language, send }: Fence, code: string) {
  if (send) return ''
  if (language !== 'jsonc') return code
  return [...code.matchAll(/^ *(?:"([^"]+)": )?.*?(?: \/\/ (.*))?$/gm)].map(([, name, note]) => [name, note].filter(Boolean).join(': ')).filter(Boolean).join(' · ')
}

/** Columns of numbers go to the right. On a phone a wide table turns into a list, and every cell then needs the name of its column. */
function table(tokens: Token[]) {
  const cells: { cell: Token; text: string; column: number }[] = []
  let column = 0
  for (const [index, cell] of tokens.entries()) {
    if (cell.type === 'tr_open') column = 0
    if (cell.type !== 'th_open' && cell.type !== 'td_open') continue
    cell.attrs = []
    // A corner without a title is not a title.
    if (cell.type === 'th_open' && !plain(tokens[index + 1]!)) cell.tag = tokens[index + 2]!.tag = 'td'
    cells.push({ cell, text: plain(tokens[index + 1]!), column: column++ })
  }
  const titles = cells.filter(({ cell }) => cell.type === 'th_open').map(({ text }) => text)
  for (const { cell, column } of cells) {
    const values = cells.filter(other => other.column === column && other.cell.type === 'td_open').map(({ text }) => text)
    // Numbers in the first column are names: a status, a port.
    if (column && values.some(Boolean) && values.every(text => /^[<$]?[\d\s.,]*%?$/.test(text))) cell.attrSet('class', 'number')
    if (titles.length > 2 && column && cell.type === 'td_open') cell.attrSet('data-label', titles[column]!)
  }
  // A name and its number should not stand at opposite ends of the page.
  // Next to three columns of text a name of several words would shrink into a tower.
  const named = cells.some(({ cell, text, column }) => cell.type === 'td_open' && !column && /\S \S.{12}/.test(text))
  tokens[0]!.meta = titles.length > 2 ? `stack${named ? ' named' : ''}` : cells.some(({ cell }) => cell.attrGet('class')) ? 'narrow' : ''
}

/** Links, pictures and typesetting inside one paragraph. */
function prepare(token: Token, env: Env, problem: (text: string) => void) {
  const { page, site, result } = env
  for (const child of token.children ?? []) {
    if (child.type === 'text') child.content = typeset(child.content, page.language)
    if (child.type === 'html_inline' && !child.content.startsWith('<!--')) problem('HTML does not belong in a page')
    if (child.type === 'image') for (const src of variants(child.attrGet('src')!)) if (!existsSync(join(site.config.content, dirname(page.file), src))) problem(`no picture ${src}`)
    if (child.type !== 'link_open') continue
    const href = child.attrGet('href')!
    const { written, screens } = site.config
    if (href.startsWith(`${written.address}/`)) {
      const place = href.slice(written.address.length)
      if (!place.startsWith('/#') || !screens.includes(place.slice(2))) problem(`the console has no screen ${place}`)
      // A public site learns the address from the reader, and until then there is nothing to open.
      child.attrs = [[site.config.public ? 'data-place' : 'href', place]]
      continue
    }
    if (/^[a-z]+:/.test(href)) continue
    const [path, anchor] = decodeURI(href).split('#') as [string, string?]
    const target = path ? normalize(join(dirname(page.file), path)) : page.file
    const found = site.pages.get(target)
    if (!found) { problem(`dead link ${href}`); continue }
    child.attrSet('href', (path ? found.url : '') + (anchor ? `#${anchor}` : ''))
    result.links.push({ target, anchor, line: lineOf(token, env) })
  }
}

/** Between <!-- tabs:group --> and <!-- /tabs --> a paragraph of only bold text starts a tab. */
function groupTabs(tokens: Token[], TokenClass: new (type: string, tag: string, nesting: 0) => Token, problem: (token: Token, text: string) => void) {
  const out: Token[] = []
  for (let at = 0; at < tokens.length; at++) {
    const token = tokens[at]!
    const group = token.type === 'html_block' && TABS.exec(token.content.trim())
    if (!group) { out.push(token); continue }
    const end = tokens.findIndex((other, index) => index > at && other.type === 'html_block' && TABS_END.test(other.content.trim()))
    if (end < 0) { problem(token, 'no <!-- /tabs -->'); continue }
    const panels: { id: string; label: string; tokens: Token[] }[] = []
    for (let inner = at + 1; inner < end; inner++) {
      const children = tokens[inner]!.type === 'paragraph_open' ? tokens[inner + 1]!.children!.filter(child => child.type !== 'text' || child.content) : []
      if (children.length === 3 && children[0]!.type === 'strong_open' && children[2]!.type === 'strong_close') {
        panels.push({ id: slug(children[1]!.content), label: children[1]!.content, tokens: [] })
        inner += 2
      } else if (panels.length) panels.at(-1)!.tokens.push(tokens[inner]!)
      else { problem(token, 'tabs must start with a line of bold text'); break }
    }
    const tabs = new TokenClass('tabs', '', 0)
    tabs.meta = { group: group[1], panels }
    out.push(tabs)
    at = end
  }
  return out
}

md.renderer.rules.tabs = (tokens, index, options, env: Env, self) => {
  const { group, panels } = tokens[index]!.meta as { group: string; panels: { id: string; label: string; tokens: Token[] }[] }
  const { headings, tabs } = env.result
  const key = `t${++env.count}`
  // The address leads to the words inside: a button would get the focus and a frame around it.
  const name = (id: string, label: string) => {
    // A heading or an earlier tab may have the name already.
    if (tabs.includes(id) || headings.some(heading => heading.id === id)) return label
    tabs.push(id)
    return `<span id="${id}">${label}</span>`
  }
  const list = panels.map(({ id, label }) => `<button type="button" role="tab" id="${key}-${id}" aria-controls="${key}-${id}-panel" data-tab="${id}">${name(id, escape(label))}</button>`)
  const body = panels.map(({ id, label, tokens }) => `<div class="panel" role="tabpanel" id="${key}-${id}-panel" aria-labelledby="${key}-${id}" data-tab="${id}"><p class="panel-label"><strong>${escape(label)}</strong></p>\n${self.render(tokens, options, env)}</div>`)
  return `<div class="tabs" data-group="${group}"><div class="tab-list" role="tablist">${list.join('')}</div>${body.join('')}</div>\n`
}
md.renderer.rules.fence = (tokens, index, _, env: Env) => {
  try { return codeBlock(tokens[index]!.content.replace(/\n$/, ''), readFence(tokens[index]!.info), env.site, env.page.language) } catch { return '' }
}
/** A short name stays whole, a long path breaks where a person would break it. */
md.renderer.rules.code_inline = (tokens, index, _, env: Env) => {
  const { content } = tokens[index]!
  // The address goes in before the places to break, they would cut it.
  const [start, ...rest] = content.split(env.site.config.written.address)
  const html = [start!, ...rest].map(part => breakable(escape(part))).join(env.site.config.written.address)
  return `<code${content.length > 24 ? ' class="long"' : ''}>${located(content.length > 24 ? html : escape(content), env.site.config)}</code>`
}
md.renderer.rules.html_block = (tokens, index, _, env: Env) => {
  const text = tokens[index]!.content.trim()
  const [, block] = BLOCK.exec(text) ?? []
  const [, call] = CALL.exec(text) ?? []
  if (call) return `<details class="call" id="${call}">${summary(call, env.site, env.page.language)}<div class="call-body">\n`
  return block ? `<div class="block-${block}">\n` : BLOCK_END.test(text) ? '</div>\n' : CALL_END.test(text) ? '</div></details>\n' : ''
}
md.renderer.rules.html_inline = () => ''
md.renderer.rules.table_open = (tokens, index) => `<div class="table ${tokens[index]!.meta}"><table>\n`
md.renderer.rules.table_close = () => '</table></div>\n'
// The title and the content of a cell stand side by side on a phone, so the content is one piece.
md.renderer.rules.td_open = (tokens, index, _, __, self) => `<td${self.renderAttrs(tokens[index]!)}>${tokens[index]!.attrGet('data-label') ? '<div>' : ''}`
md.renderer.rules.td_close = (tokens, index) => `${tokens[index - 2]!.attrGet('data-label') ? '</div>' : ''}</td>\n`
md.renderer.rules.heading_open = (tokens, index, _, __, self) => tokens[index]!.hidden ? '' : `<${tokens[index]!.tag}${self.renderAttrs(tokens[index]!)}>`
md.renderer.rules.heading_close = (tokens, index, _, env: Env) => {
  if (tokens[index]!.hidden) return ''
  const id = tokens[index - 2]!.attrGet('id')
  return `<a class="anchor" href="#${id}" aria-label="${env.site.words[env.page.language].page.anchor}">#</a></${tokens[index]!.tag}>\n`
}
md.renderer.rules.blockquote_open = (tokens, index) => {
  const first = tokens[index + 2]
  const alert = /^\[!(NOTE|WARNING)\]\s*/.exec(first?.content ?? '')
  if (alert) {
    first!.children![0]!.content = first!.children![0]!.content.replace(/^\[!\w+\]\s*/, '')
    if (first!.children![1]?.type === 'softbreak') first!.children!.splice(1, 1)
  }
  return `<blockquote class="${alert ? alert[1]!.toLowerCase() : 'quote'}">\n`
}
md.renderer.rules.image = (tokens, index, _, env: Env) => {
  const { page, site } = env
  const file = join(site.config.content, dirname(page.file), tokens[index]!.attrGet('src')!)
  if (!existsSync(file)) return ''
  if (!file.endsWith('.svg')) return screenshot(file, tokens[index]!.content, site)
  // Inline, so that the picture follows the theme switch. Its styles go to the common stylesheet.
  const svg = readFileSync(file, 'utf8')
    .replace(/<style>[\s\S]*?<\/style>\s*/, '')
    .replace(/<title[\s\S]*?<\/title>\s*/, '')
    .replace(/aria-labelledby="[^"]*"/, `aria-label="${escape(tokens[index]!.content)}"`)
  return `<figure class="diagram">${svg.trim()}</figure>\n`
}

/** A drawing takes the colours of the page. A screenshot has a second file for the dark theme beside it. */
const variants = (src: string) => src.endsWith('.svg') ? [src] : [src, src.replace(/(?=\.\w+$)/, '-dark')]

/** Both themes, of which the stylesheet shows one, and the browser loads only that. A press opens it in its full size. */
function screenshot(file: string, text: string, { config, pictures }: Site) {
  const both = variants(file).map((path, dark) => {
    const content = readFileSync(path)
    // As `mise run screens` writes them: WebP with an extended header, which holds the size.
    if (content.toString('latin1', 8, 16) !== 'WEBPVP8X') throw new Error(`${path} is not from "mise run screens"`)
    const width = content.readUIntLE(24, 3) + 1, height = content.readUIntLE(27, 3) + 1
    const place = `assets/${basename(path, '.webp')}-${Bun.hash(content).toString(36)}.webp`
    pictures.set(place, path)
    // Two pixels of the file for one of the page.
    return `<a class="${dark ? 'dark' : 'light'}" href="${config.base}/${place}"><img src="${config.base}/${place}" alt="${escape(text)}" width="${Math.round(width / 2)}" height="${Math.round(height / 2)}" loading="lazy"></a>`
  })
  return `<figure class="screen">${both.join('')}</figure>\n`
}

/** The same page as Markdown without site markup: links lead to other .md addresses, pictures are told in words. */
function forMachines(text: string, page: Page, site: Site) {
  const { picture, machine } = site.words[page.language].blocks
  let code = false
  const lines = text.split('\n').flatMap(line => {
    if (/^\s*```/.test(line)) {
      code = !code
      return [line.replace(/ (?:test|expect)(?:="[^"]*")?| send\b/g, '')]
    }
    if (code) return [line]
    if (/^\s*<!--.*-->\s*$/.test(line)) return []
    return [line
      .replace(/^(#+ .*?)\s*\{#[\w-]+\}\s*$/, '$1')
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, (_, text) => `*${put(picture, { text })}*`)
      .replace(/\]\((?![a-z]+:)([^)#\s]*)(#[^)\s]*)?\)/g, (_, path, anchor = '') => {
        const target = site.pages.get(path ? normalize(join(dirname(page.file), path)) : page.file)
        return target ? `](${markdownUrl(target, site.config)}${anchor})` : `](${path}${anchor})`
      })]
  })
  const { address } = site.config.written
  const note = !site.config.public && text.includes(address) ? `> ${put(machine, { address })}\n` : ''
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim().replace(/^(# .*)\n/, `$1\n\n> ${page.meta.description}\n${note}`) + '\n'
}

/** Where a language starts: /docs, /docs/ru. */
export const home = ({ base, languages }: Config, language: Language) => base + (language === languages[0] ? '' : `/${language}`)
export const markdownUrl = (page: Page, config: Config) => `${home(config, page.language)}/${page.path.replace(/(?<=.)\/index\.md$/, '.md')}`

/** Fills the places of a phrase: {status}, {time}. */
export const put = (phrase: string, values: Record<string, string | number>) => phrase.replace(/\{(\w+)\}/g, (whole, name) => String(values[name] ?? whole))

const lineOf = (token: Token, env: Env) => env.lines[token.map?.[0] ?? 0] ?? env.page.offset
const plain = (token: Token): string => (token.children ?? []).map(child => child.type === 'image' ? child.content : child.type.endsWith('break') ? ' ' : child.content).join('')

function parse(language: string, code: string) {
  if (language === 'json') JSON.parse(code)
  if (language === 'toml') Bun.TOML.parse(code)
  if (language === 'yaml') Bun.YAML.parse(code)
}
