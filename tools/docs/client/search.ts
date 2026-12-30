import MiniSearch, { type Query, type SearchResult } from 'minisearch'
import { WORDS } from './say'
import { values } from './values'
import { findRefusal, forms, otherLayout, parts, roots, split, type Refusal } from './words'

declare const SEARCH: string
declare const PUBLIC: boolean
declare const PLACES: { requests: string }

type PageRecord = { url: string; title: string; description: string; fix?: string; code?: string; keywords?: string; sections: [id: string, heading: string, text: string][] }
type Section = { id: string; url: string; title: string; heading: string; text: string; code: string; keywords: string }
type Row = { href: string; title: string; code?: string; note: string | Node[] }

const dialog = document.createElement('dialog')
dialog.id = 'search'
dialog.setAttribute('aria-label', WORDS.find)
dialog.innerHTML = `
  <div class="search-field">
    <input type="search" placeholder="${WORDS.findHint}" role="combobox" aria-label="${WORDS.find}" aria-controls="found" aria-expanded="true" aria-autocomplete="list" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go">
    <button type="button" class="quiet">${WORDS.close}</button>
  </div>
  <div id="found" role="listbox" aria-label="${WORDS.found}"></div>
  <p class="search-state" role="status"></p>`
document.body.append(dialog)
const input = dialog.querySelector('input')!
const found = dialog.querySelector<HTMLElement>('#found')!
const state = dialog.querySelector<HTMLElement>('.search-state')!

const ready = fetch(SEARCH).then(answer => answer.json()).then(async ({ pages, refusals, same, empty }: { pages: PageRecord[]; refusals: Refusal[]; same: string[][]; empty: string[] }) => {
  const index = new MiniSearch<Section>({
    fields: ['title', 'heading', 'code', 'keywords', 'text'], storeFields: ['url', 'title', 'heading', 'text', 'code'],
    tokenize: split, processTerm: forms,
    // The page itself comes before its sections when both match, and a call of the API after what is written for people.
    // Words of a question are already roots, see meaning().
    searchOptions: { tokenize: root => [root], processTerm: root => root, boost: { title: 5, code: 5, heading: 4, keywords: 3 }, boostDocument: (_, __, stored) => stored?.heading ? /^[A-Z]+ \/api\//.test(stored.heading as string) ? 0.5 : 1 : 1.5, fuzzy: term => term.length > 4 ? 0.2 : false },
  })
  // In small steps: the index is built while somebody reads, and a slow phone must not stutter.
  await index.addAllAsync(pages.flatMap(({ url, title, code = '', keywords = '', description, sections }) => sections.map(([id, heading, text], place) =>
    ({ id: `${url}#${id}`, url: id ? `${url}#${id}` : url, title, heading, code, keywords: place ? '' : `${keywords} ${description}`, text }))), { chunkSize: 5 })
  return { index, refusals, same: same.map(group => group.map(split)), empty: new Set(empty.flatMap(split)), byCode: new Map(pages.flatMap(page => page.code ? [[page.code, page] as const] : [])) }
})

export function open() {
  if (dialog.open) return
  dialog.showModal()
  input.select()
  show()
}

async function show() {
  const query = input.value.trim()
  if (!query) {
    const links = [...document.querySelectorAll<HTMLAnchorElement>('#menu li a')]
    return draw(links.map(link => ({ href: link.href, title: link.textContent!, note: '' })), '')
  }
  const { index, refusals, same, empty, byCode } = await ready.catch(() => { draw([], WORDS.failed); throw new Error('no search index') })
  if (query !== input.value.trim()) return
  const rows: Row[] = []

  const request = /ixr_\w+/.exec(query)?.[0]
  const page = byCode.get(findRefusal(query, refusals) ?? '')
  if (page) rows.push({ href: page.url, title: page.title, code: page.code, note: page.fix ?? page.description })
  const console = PUBLIC ? values().address : ''
  if (request && console !== undefined) rows.push({ href: console + PLACES.requests + request, title: WORDS.request.replace('{id}', request), note: WORDS.requestHint })
  // A recognised error needs no other answers.
  if (page && query.length > 40) return draw(rows, '')

  const find = (text: string) => {
    const words = split(text)
    const telling = words.filter(word => !empty.has(word))
    const strict = index.search(meaning(telling.length ? telling : words, 'AND', same))
    return strict.length ? strict : index.search(meaning(telling.length ? telling : words, 'OR', same))
  }
  let results = find(query)
  let hint = ''
  if (!results.length) {
    const meant = otherLayout(query)
    results = find(meant)
    if (results.length) hint = WORDS.meant.replace('{text}', () => meant)
  }
  const perPage = new Map<string, number>()
  for (const result of results) {
    const count = (perPage.get(result.title) ?? 0) + 1
    perPage.set(result.title, count)
    if (count > (result.code ? 1 : 3) || result.code && result.code === page?.code || rows.length > 7) continue
    rows.push({ href: result.url, title: result.heading ? `${result.title.split(':')[0]} › ${result.heading}` : result.title, code: result.code, note: excerpt(result) })
  }
  draw(rows, rows.length ? hint : WORDS.nothing.replace('{text}', () => query.slice(0, 60)))
}

/**
 * All words of the question, or any of them. Each word may stand in any of its forms, the last one may be unfinished.
 * What the reader calls a budget the pages call a limit, and some of such names take two words: rate limit.
 */
function meaning(words: string[], combineWith: 'AND' | 'OR', same: string[][][]): Query {
  const form = (word: string, prefix: boolean): Query => ({ combineWith: 'OR', prefix, queries: roots(word) })
  const whole = (word: string, prefix: boolean): Query => /[_.-]/.test(word) ? { combineWith: 'OR', queries: [word, { combineWith: 'AND', queries: parts(word).map(part => form(part, prefix)) }] } : form(word, prefix)
  const queries: Query[] = []
  for (let at = 0; at < words.length;) {
    const names = same.flatMap(group => group.filter(name => name.every((word, step) => words[at + step] && roots(words[at + step]!).some(root => roots(word).includes(root)))).map(name => ({ name, group })))
    const length = Math.max(1, ...names.map(({ name }) => name.length))
    const own = words.slice(at, at + length).map((word, step) => whole(word, at + step === words.length - 1))
    const others = names.filter(({ name }) => name.length === length).flatMap(({ name, group }) => group.filter(other => other !== name))
    // Another name for the thing counts for less than the word itself.
    queries.push({ combineWith: 'OR', queries: [{ combineWith: 'AND', queries: own }, ...others.map(name => ({ combineWith: 'AND' as const, boostTerm: () => 0.3, queries: name.map(word => form(word, false)) }))] })
    at += length
  }
  return { combineWith, queries }
}

/** A piece of the section around the first match, with the matched words marked. */
function excerpt({ text, terms }: SearchResult): Node[] {
  const words = [...(text as string).matchAll(/[\p{L}\p{N}$]+(?:[_.-]+[\p{L}\p{N}]+)*/gu)].filter(([word]) => split(word).flatMap(forms).some(form => terms.includes(form)))
  const start = words[0] ? Math.max(0, (text as string).lastIndexOf(' ', Math.max(0, words[0].index - 32))) : 0
  const nodes: Node[] = [new Text(start ? '… ' : '')]
  let at = start
  for (const { 0: word, index } of words) {
    if (index > start + 160) break
    const mark = document.createElement('mark')
    mark.textContent = word
    nodes.push(new Text((text as string).slice(at, index)), mark)
    at = index + word.length
  }
  nodes.push(new Text((text as string).slice(at, Math.max(at, start + 200))))
  return nodes
}

function draw(rows: Row[], text: string) {
  found.replaceChildren(...rows.map(({ href, title, code, note }, place) => {
    const row = document.createElement('a')
    Object.assign(row, { href, id: `found-${place}`, role: 'option', tabIndex: -1 })
    const name = document.createElement('b')
    name.textContent = title
    row.append(name)
    if (code) row.append(Object.assign(document.createElement('code'), { textContent: code }))
    const more = document.createElement('span')
    more.append(...typeof note === 'string' ? [note] : note)
    if (more.textContent) row.append(more)
    return row
  }))
  state.textContent = text
  found.scrollTop = 0
  choose(0)
}

function choose(place: number) {
  const rows = [...found.children] as HTMLElement[]
  const next = rows[(place + rows.length) % rows.length]
  for (const row of rows) row.ariaSelected = String(row === next)
  next?.scrollIntoView({ block: 'nearest' })
  input.setAttribute('aria-activedescendant', next?.id ?? '')
}

input.addEventListener('input', show)
input.addEventListener('keydown', event => {
  const rows = [...found.children] as HTMLElement[]
  const now = rows.findIndex(row => row.ariaSelected === 'true')
  if (event.key === 'ArrowDown') choose(now + 1)
  else if (event.key === 'ArrowUp') choose(now - 1)
  else if (event.key === 'Enter') rows[now]?.click()
  // Otherwise the first Escape only clears the field.
  else if (event.key === 'Escape') dialog.close()
  else return
  event.preventDefault()
})
found.addEventListener('pointermove', event => {
  const row = (event.target as Element).closest('a')
  if (row && row.ariaSelected !== 'true') choose([...found.children].indexOf(row))
})
dialog.addEventListener('click', event => {
  if (event.target === dialog || (event.target as Element).closest('a,button')) dialog.close()
})
