// Code samples: colours, the reader's own values, copy and send buttons.
import { createHighlighterCore } from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'
import bash from 'shiki/langs/shellscript.mjs'
import http from 'shiki/langs/http.mjs'
import json from 'shiki/langs/json.mjs'
import python from 'shiki/langs/python.mjs'
import nginx from 'shiki/langs/nginx.mjs'
import toml from 'shiki/langs/toml.mjs'
import typescript from 'shiki/langs/typescript.mjs'
import yaml from 'shiki/langs/yaml.mjs'
import type { Config, Language } from '../config'
import { icon } from './icons'
import type { Site } from './markdown'

// Few colours on purpose: what the reader can change must stand out from what is only highlighted.
const colours: Record<string, string> = { '#000001': 'c', '#000002': 's', '#000003': 'k' }
const scopes: Record<string, string[]> = {
  '#000001': ['comment', 'punctuation.definition.comment'],
  '#000002': ['string', 'constant.numeric', 'constant.language'],
  '#000003': ['keyword.control', 'storage', 'keyword.operator.new', 'entity.name.command', 'entity.name.section', 'entity.name.tag.http', 'keyword.directive', 'storage.type.directive'],
  '#000000': ['support.type.property-name', 'entity.name.tag.yaml', 'constant.other.option', 'string.unquoted.argument'],
}
const highlighter = await createHighlighterCore({
  themes: [{ name: 'ink', type: 'light', fg: '#000000', bg: '#ffffff', settings: Object.entries(scopes).map(([foreground, scope]) => ({ scope, settings: { foreground } })) }],
  langs: [bash, http, json, nginx, python, toml, typescript, yaml],
  engine: createJavaScriptRegexEngine(),
})

export const escape = (text: string) => text.replace(/[&<>"]/g, sign => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[sign]!)

/** Lets a long path, name or list break where a person would break it, and never inside a number like 10.0.0.0/8 or a value of a query. */
export const breakable = (html: string) => html
  .replace(/,(?=\w)|[/_.](?=[a-z_{])/gi, '$&<wbr>')
  .replace(/(\?|&amp;)([\w.-]+=[^&\s"<]+)/g, '<wbr>$1<span class="whole">$2</span>')

/** Marks the written address outside the samples, so that every installation shows its own. */
export function located(html: string, { written: { address } }: Config) {
  const { host } = new URL(address)
  return html.split(address).map(part => part.replaceAll(host, `<span data-value="host">${host}</span>`))
    .reduce((before, after) => `${before}<span data-value="${/_(?:<wbr>)?URL[=:] ?"?$/.test(before) ? 'public' : 'address'}">${address}</span>${after}`)
}

type Range = { start: number; end: number; name: string; /** Filled in by the site, not by the reader. */ fixed: boolean }

/** Finds the reader's values in an ordinary example, so that authors mark nothing and GitHub shows working text. */
function findValues(code: string, { config }: Site, message: boolean): Range[] {
  const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const address = literal(config.written.address)
  const host = literal(new URL(config.written.address).host)
  const patterns: [string, string][] = [
    ['address', `(?<!IX_PUBLIC_URL[=:] ?"?)${address}`],
    // The address an installation is going to have, not the one it has now.
    ['public', `(?<=IX_PUBLIC_URL[=:] ?"?)${address}`],
    ['host', `(?<![\\w.-]|://)${host}(?![\\w-])`],
    ['key', literal(config.written.secret)],
    ['project', `(?<=${literal(config.headers.project)}["']?\\s*[:=]\\s*["']?|/connect/project/)[\\w-]+`],
  ]
  if (message) patterns.push(['message', '(?<="content":\\s*")(?:[^"\\\\]|\\\\.)*(?=")'])
  return patterns
    .flatMap(([name, source]) => [...code.matchAll(new RegExp(source, 'g'))].map(({ index: start, 0: { length } }) => ({ start, end: start + length, name, fixed: ['address', 'public', 'host'].includes(name) && !config.public })))
    .sort((a, b) => a.start - b.start)
}

export type Fence = { language: string; title?: string; test?: string | true; expect?: string; send: boolean }

/** Reads the words after the language: ```json title="~/.claude/settings.json" test="claude -p ping" expect="pong" */
export function readFence(info: string): Fence {
  const [language = '', ...rest] = info.trim().split(/\s+/)
  const words = Object.fromEntries([...rest.join(' ').matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map(([, name, value]) => [name!, value ?? true]))
  const unknown = Object.keys(words).find(word => !['title', 'test', 'expect', 'send'].includes(word))
  if (unknown) throw new Error(`unknown word "${unknown}" after \`\`\`${language}`)
  return { language, title: text(words.title), test: words.test, expect: text(words.expect), send: words.send === true }
}
const text = (value: string | true | undefined) => typeof value === 'string' ? value : undefined

export function codeBlock(code: string, fence: Fence, site: Site, language: Language) {
  const words = site.words[language].page
  const plain = !fence.language || fence.language === 'text'
  // Output of a program: nothing to colour, to fill in or to copy, and long lines wrap as in a terminal.
  if (plain && !fence.title) return `<div class="code wrap"><pre><code>${located(escape(code), site.config)}</code></pre></div>\n`
  const copy = `<button class="copy" type="button" data-copy aria-label="${words.copy}">${icon('copy')}${icon('check')}</button>`
  const send = fence.send && !site.config.public
  // A request to a model goes out with a key, and a call of the management API under the reader's own sign-in.
  const call = send && !code.includes(site.config.written.secret)
  const shell = fence.language === 'sh'
  const answer = fence.language === 'jsonc'
  const body = `<pre><code>${answer ? explained(code, site) : plain ? located(escape(code), site.config) : paint(code, fence.language, findValues(code, site, fence.send), fence.send || shell ? breakable : text => text, shell)}</code></pre>`
  // A command flows around the button, so only its first lines are shorter.
  const head = fence.title ? `<div class="code-head"><span>${escape(fence.title)}</span>${copy}</div>${body}` : shell ? copy + body : body + copy
  const run = send ? `<div class="run"${call ? ' hidden' : ''}><button class="button primary" type="button" data-send>${words.send}</button><p class="run-state" role="status"></p><div class="run-answer" hidden></div></div>` : ''
  return `<div class="code${fence.send ? ' request' : shell ? ' shell' : answer ? ' explained' : ''}"${call ? ' data-call' : ''}>${head}${run}</div>\n`
}

/** An example answer: what a field means stands beside it, and on a phone under it. */
function explained(code: string, site: Site) {
  const lines = code.split('\n').map(line => /^(( *).*?)(?: \/\/ (.*))?$/.exec(line)!)
  const plain = lines.map(([, text]) => text).join('\n')
  const painted = paint(plain, 'json', findValues(plain, site, false), text => text).split('\n')
  return lines.map(([, , { length: indent } = '', note], at) => {
    const words = note && `<small>${located(escape(note), site.config).replace(/`([^`]+)`/g, '<code>$1</code>')}</small>`
    // A text and the comma after it go to the next line together.
    const text = painted[at]!.replace(/<span class="s">[^<]*<\/span>,?$/, '<span class="piece">$&</span>')
    return `<span class="row" data-in="${indent / 2}"><span>${text}</span>${words ?? ''}</span>`
  }).join('\n')
}

/** The same sample stands on the page of every language, and colouring is the slowest part of the build. */
const coloured = new Map<string, ReturnType<typeof highlighter.codeToTokensBase>>()
function colour(code: string, language: string) {
  const key = `${language}\n${code}`
  // No time limit: by default a busy computer leaves a line half coloured, and two builds of one source differ.
  if (!coloured.has(key)) coloured.set(key, highlighter.codeToTokensBase(code, { lang: language, theme: 'ink', tokenizeTimeLimit: 0 }))
  return coloured.get(key)!
}

/** What stays together when a command wraps: a word, or an option with its value while both are short. */
const PIECE = /^(?:--?[\w-]+ [^\s\\|<>&;-]\S*(?!\S)(?<=^.{0,32})|\S+)/
function paint(code: string, language: string, ranges: Range[], finish: (html: string) => string, words = false) {
  let html = ''
  let open: Range | undefined
  let word = false
  let wordEnd = 0
  let run = { kind: '', text: '' }
  const flush = () => {
    const text = finish(escape(run.text))
    if (text) html += run.kind ? `<span class="${run.kind}">${text}</span>` : text
    run = { kind: '', text: '' }
  }
  const put = (part: string, kind: string) => {
    if (kind !== run.kind) flush()
    run = { kind, text: run.text + part }
  }
  const endWord = () => { if (word) { flush(); html += '</span>'; word = false } }
  for (const [index, line] of colour(code, language).entries()) {
    endWord()
    if (index) put('\n', '')
    for (const token of line) {
      const kind = colours[token.color ?? ''] ?? ''
      let at = token.offset
      const end = at + token.content.length
      while (at < end) {
        const range = ranges.find(range => at < range.end && end > range.start)
        const inside = range !== undefined && at >= range.start
        if (words && at >= wordEnd) {
          endWord()
          const [piece = ''] = PIECE.exec(code.slice(at)) ?? []
          wordEnd = at + piece.length
          // Letters alone never break.
          if (/\W/.test(piece)) { flush(); html += '<span class="word">'; word = true }
        }
        const limit = !words ? end : at < wordEnd ? wordEnd : at + /^\s+/.exec(code.slice(at))![0].length
        const stop = Math.min(end, limit, range ? (inside ? range.end : range.start) : end)
        if (inside && open !== range) { flush(); html += `<span${range.fixed ? '' : ' class="value"'} data-value="${range.name}">`; open = range }
        put(code.slice(at, stop), inside || !token.content.trim() ? '' : kind)
        at = stop
        if (open && at === open.end) { flush(); html += '</span>'; open = undefined }
      }
    }
  }
  endWord()
  flush()
  return html
}
