// What the program says about itself, and the blocks that pages build from it.
import { existsSync, readFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import type { Config, Language } from '../config'
import { apiFull, apiTable, calls, fieldTable, sentence, type Api, type Schema } from './api'
import { put, type Site } from './markdown'

export type Reason = { code: string; group: string; by: string; /** 0 when there is no answer of its own. */ http: number; /** Empty when the words are not ours. */ text: string }
/** `about` is English, as the program prints it. */
type Named = { name: string; about: string }
type Shown = Record<string, string>
export type Facts = {
  version: string
  reasons: Reason[]
  commands: Named[]
  settings: (Named & { default: string })[]
  metrics: (Named & { labels: string[] })[]
  api: Api
  presets: { id: string; name: string; formats: string[]; billing: string }[]
  setup?: Schema & { $defs: Record<string, Schema> }
  /** What Claude Code, Codex and the SDKs show for each status, recorded by running them. */
  clients: { claude_code: Shown; codex: Shown; sdk: Record<string, [anthropic: string, openai: string]> }
  /** Recorded output of our commands by name. */
  output: Map<string, string>
  /** Questions the program could not answer yet. */
  silent: string[]
  /** Russian for what the program prints in English. */
  translated: Record<string, string>
}

export async function loadFacts({ program, presets, setup, facts, dictionary }: Config): Promise<Facts> {
  const silent: string[] = []
  const ask = (command: string) => {
    // Without our variables, so that it prints defaults and not the settings of this computer.
    const run = existsSync(program) ? Bun.spawnSync([program, command], { env: {} }) : undefined
    const text = run?.exitCode === 0 ? run.stdout.toString().trim() : ''
    if (text && text !== '[]' && text !== '{}') return text
    silent.push(`ix ${command}`)
  }
  const [version, reasons, settings, metrics, api, help] = ['version', 'reasons', 'config', 'metrics', 'api', '--help'].map(ask)
  const output = new Map<string, string>()
  for (const file of new Bun.Glob('output/*.txt').scanSync(facts)) output.set(basename(file, '.txt'), (await Bun.file(join(facts, file)).text()).trimEnd())
  return {
    version: version ? JSON.parse(version).version : 'dev',
    reasons: (JSON.parse(reasons ?? '[]') as Reason[]).map(reason => ({ ...reason, text: reason.text.replace(/https?:\S+\?reason=\w+/, '{link}') })),
    settings: JSON.parse(settings ?? '[]'),
    metrics: JSON.parse(metrics ?? '[]'),
    api: JSON.parse(api ?? '{"paths":{}}'),
    commands: [...(help ?? '').matchAll(/^ {2}(\w+) {2,}(\S.*)$/gm)].map(([, name, about]) => ({ name: `ix ${name}`, about: about! })),
    presets: existsSync(presets) ? await Bun.file(presets).json() : [],
    setup: existsSync(setup) ? await Bun.file(setup).json() : undefined,
    clients: await Bun.file(join(facts, 'clients.json')).json(),
    translated: await Bun.file(dictionary).json(),
    output, silent,
  }
}

/** The status of an answer that is not ours. The program learns it only when the answer comes. */
const answered: Record<string, string[]> = { provider_rejected: ['4xx'], provider_auth: ['401', '403'], provider_limit: ['429'], provider_failed: ['5xx'] }
const formats: Record<string, string> = { messages: 'Messages', responses: 'Responses', chat: 'Chat Completions', embeddings: 'Embeddings', images: 'Images', gemini: 'Gemini' }

/**
 * Two programs hide our words behind some statuses, so the gateway gives them others.
 * Here is what each of them shows, as facts/clients.json has recorded it.
 */
export function shown({ by }: Reason, status: string, { claude_code, codex }: Facts['clients']) {
  const ours = by === 'gateway'
  return {
    claude_code: claude_code[ours && status === '404' ? '403' : status],
    codex: codex[ours && Number(status) < 500 && !['426', '429'].includes(status) ? 'refused' : status],
  }
}

/** What the program says, in the language of the page. */
export function say(phrase: string, language: Language, { facts, gaps }: Site) {
  if (language === 'en' || !phrase) return phrase
  const translated = facts.translated[phrase]
  if (!translated) gaps.add(`words/program.${language}.json: no "${phrase}"`)
  return translated ?? phrase
}

/** A block as it stands in the file, for those who read it on GitHub, and as the site shows it. */
export type Made = { text: string; full: string }
/**
 * `<!-- gen:name argument -->` in a page calls one of these. They return Markdown, so people and machines read the same.
 * Nothing means that the program has not said it yet: the page keeps what it has, and a release is refused.
 */
export const blocks: Record<string, (argument: string, site: Site, language: Language) => string | Made | undefined> = {
  status(code, site, language) {
    if (!site.facts.reasons.length) return
    const { by, statuses } = describe(code, site)
    const words = site.words[language].blocks
    return [`\`${code}\``, statuses.length && `HTTP ${statuses.join(` ${words.or} `)}`, words.by[by]].filter(Boolean).join(' · ')
  },
  look(code, site, language) {
    if (!site.facts.reasons.length) return
    const { statuses, ...reason } = describe(code, site)
    const { text } = reason
    const { sdk } = site.facts.clients
    const words = site.words[language].blocks
    // Of several possible statuses the sample shows the first and plainest: 4xx is 400.
    const status = statuses[0]?.replaceAll('x', '0') ?? 'stream'
    const sample = (template: string | undefined) => {
      if (!template) throw new Error(`facts/clients.json has no sample for ${status}`)
      const own = text
        ? { text: text.replace('{link}', `${site.config.written.address}${site.config.places.requests}ixr_01JFX4?reason=${code}`), code, id: 'ixr_01JFX4' }
        : { text: words.providerText, code: words.providerCode, id: words.providerRequest }
      return '```text\n' + put(template, own) + '\n```'
    }
    const { claude_code, codex } = shown(reason, status, site.facts.clients)
    const parts = ['<!-- tabs:client -->', '**Claude Code**', sample(claude_code), '**Codex**', sample(codex)]
    if (sdk[status]) {
      const [anthropic, openai] = sdk[status]
      parts.push('**SDK**', put(words.sdk, { anthropic, openai }) + (text ? ` ${put(words.sdkReason, { code, header: site.config.headers.reason })}` : ''))
    }
    return [...parts, '<!-- /tabs -->'].join('\n\n')
  },
  reasons(group, { facts, pages, words }, language) {
    if (!facts.reasons.length) return
    const groups = new Set(facts.reasons.map(reason => reason.group))
    if (!groups.has(group)) throw new Error(`no group "${group}", there are ${[...groups].join(', ')}`)
    return table(words[language].blocks.reasons, facts.reasons.filter(reason => reason.group === group).map(({ code }) => {
      const { title = '', fix = '' } = pages.get(`${language}/errors/${code}.md`)?.meta ?? {}
      return [`[\`${code}\`](${code}.md)`, title, fix]
    }))
  },
  billing: (_, { words }, language) => table(words[language].blocks.billing, words[language].blocks.billingRows),
  formats(_, { facts, gaps, words }, language) {
    if (!facts.presets.length) gaps.add('config/presets.json: no list of providers yet')
    const { presets, payment } = words[language].blocks
    return listed(presets, facts.presets.map(preset => [preset.name, preset.formats.map(format => formats[format] ?? format).join(', '), payment[preset.billing] ?? preset.billing]))
  },
  commands: (_, site, language) => listed(site.words[language].blocks.commands, site.facts.commands.map(({ name, about }) => [`\`${name}\``, say(about, language, site)])),
  settings: (_, site, language) => listed(site.words[language].blocks.settings, site.facts.settings.map(({ name, default: value, about }) =>
    [`\`${name}\``, String(value) ? `\`${value}\`` : '', say(about, language, site)])),
  metrics: (_, site, language) => listed(site.words[language].blocks.metrics, site.facts.metrics.map(({ name, labels, about }) =>
    [`\`${name}\``, labels.map(label => `\`${label}\``).join(', '), say(about, language, site)])),
  api: (_, site, language) => calls(site.facts.api).length ? { text: apiTable(site, language), full: apiFull(site, language) } : undefined,
  setup(_, site, language) {
    const { setup } = site.facts
    if (!setup) throw new Error('there is no config/apply.schema.json')
    return Object.entries(setup.properties!).filter(([name]) => !name.startsWith('$')).map(([name, section]) => {
      // Most sections are lists. `only` and `items` are the same in all of them, and the page explains them once.
      const { only, items, ...own } = section.properties ?? setup.$defs[section.$ref!.split('/').at(-1)!]!.properties!
      return [`### \`${name}\` {#${name.replace('_', '-')}}`, sentence(say(section.description ?? '', language, site)), fieldTable(items?.items ?? { properties: own }, { schemas: setup.$defs }, site, language)].filter(Boolean).join('\n\n')
    }).join('\n\n')
  },
  /** `gen:file deploy/proxy/nginx.conf /etc/nginx/conf.d/intersection.conf`: the file, and the name to show if it has another one there. */
  file(argument, { config }) {
    const [path = '', title = basename(path)] = argument.split(' ')
    const file = join(config.root, path)
    if (!path || !existsSync(file)) throw new Error(`there is no file "${path}"`)
    const language = { '.yaml': 'yaml', '.conf': 'nginx', '.json': 'json', '.toml': 'toml', '.sh': 'sh' }[extname(path)] ?? 'text'
    // The comment on top speaks to whoever opens the file. The page says that in its own words.
    const text = readFileSync(file, 'utf8').replace(/^(?:#.*\n|\n)+/, '').trimEnd()
    return `\`\`\`${language} title="${title}"\n${text}\n\`\`\``
  },
  output(name, { facts, gaps }) {
    const text = facts.output.get(name)
    if (!text) gaps.add(`facts/output/${name}.txt: this output is not recorded yet`)
    return text && '```text\n' + text + '\n```'
  },
}

function describe(code: string, { facts }: Site) {
  const reason = facts.reasons.find(reason => reason.code === code)
  if (!reason) throw new Error(`the program has no code "${code}"`)
  return { ...reason, statuses: answered[code] ?? (reason.http ? [String(reason.http)] : []) }
}

export const table = (titles: string[], rows: string[][]) => [titles, titles.map(() => '---'), ...rows].map(cells => `| ${cells.map(cell => cell.replaceAll('|', '\\|')).join(' | ')} |`).join('\n')
/** Nothing to list means that the program has printed nothing, and that is reported once for the whole site. */
const listed = (titles: string[], rows: string[][]) => rows.length ? table(titles, rows) : undefined
