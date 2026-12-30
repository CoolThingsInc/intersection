// bun engine/build.ts              check everything and write the site to out/docs
//   --public                       write the site that has no installation behind it to out/docs-public
//   --release                      also refuse whatever a draft may lack: facts typed by hand, outputs not recorded, examples not run
//   --fill                         refresh the generated blocks inside docs/ and the list of pages that say the same in both languages
//   --same limits errors/busy      say that these pages mean the same although only one of them has changed
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { brotliCompress, constants } from 'node:zlib'
import { config, publicConfig, type Config } from '../config'
import { en, type Dictionary } from '../words/en'
import { ru } from '../words/ru'
import { calls } from './api'
import { check } from './check'
import { runExamples } from './examples'
import { loadFacts } from './facts'
import { loadPairs, pair } from './languages'
import { layout, type Frame } from './layout'
import { fill, home, markdownUrl, put, render, type Page, type Rendered, type Site } from './markdown'
import { fontFiles, stylesheet } from './styles'

const words: Dictionary = { en, ru }
const pack = promisify(brotliCompress)

export async function loadSite(config: Config, release = false): Promise<Site> {
  const problems = new Set<string>()
  const notes = new Set<string>()
  const site: Site = { config, words, facts: await loadFacts(config), pages: new Map(), problems, notes, gaps: release ? problems : notes, pictures: new Map() }
  const files = await Array.fromAsync(new Bun.Glob('**/*.md').scan(config.content))
  for (const file of files.sort()) {
    // How to write these pages, not one of them.
    if (file === 'AGENTS.md' || file === 'CLAUDE.md') continue
    const language = config.languages.find(language => file.startsWith(`${language}/`))
    if (!language) { problems.add(`${file}: pages live in ${config.languages.map(language => `docs/${language}/`).join(' and ')}`); continue }
    const source = await Bun.file(join(config.content, file)).text()
    const [front = '', matter = ''] = /^---\n([\s\S]*?)\n---\n/.exec(source) ?? []
    let meta = {} as Page['meta']
    try { meta = (Bun.YAML.parse(matter) ?? {}) as Page['meta'] } catch (error) { problems.add(`${file}:1: front matter: ${(error as Error).message}`) }
    for (const key of ['title', 'description'] as const) if (!meta[key]) problems.add(`${file}:1: no ${key}`)
    const path = file.slice(language.length + 1)
    const address = path.replace(/(^|\/)index\.md$|\.md$/, '')
    site.pages.set(file, { language, path, file, meta, url: (home(config, language) + (address && `/${address}`)) || '/', body: source.slice(front.length), offset: front.split('\n').length })
  }
  return site
}

export async function build(config: Config, { release = false, examples = true, live = '' } = {}) {
  const started = performance.now()
  const site = await loadSite(config, release)
  const { facts, pages, problems, notes, gaps } = site
  const rendered = new Map<Page, Rendered>()
  for (const page of pages.values()) rendered.set(page, render(page, site))
  check(site, rendered, await loadPairs(config))

  await rm(config.out, { recursive: true, force: true })
  const writing: Promise<unknown>[] = []
  const write = (path: string, content: string | Uint8Array) => {
    const file = join(config.out, path)
    writing.push(Bun.write(file, content))
    // Ready for the wire: the program sends the .br file and never compresses anything itself. Public hosts do it on their own.
    if (!config.public && /\.(html|md|txt|js|css|json|svg)$/.test(path)) writing.push(pack(content, { params: { [constants.BROTLI_PARAM_QUALITY]: live ? 4 : 11 } }).then(packed => Bun.write(`${file}.br`, packed)))
  }
  /** Files under assets/ carry a hash of their content, so browsers may keep them forever. */
  const asset = (name: string, content: string | Uint8Array) => {
    const path = `assets/${name.replace(/(?=\.\w+$)/, `-${Bun.hash(content).toString(36)}`)}`
    write(path, content)
    return `${config.base}/${path}`
  }

  const fonts = Object.fromEntries(await Promise.all(Object.entries(fontFiles).map(async ([name, file]) => [name, asset(file.replace(/.*\//, ''), await Bun.file(file).bytes())])))
  const style = asset('style.css', await stylesheet(config, fonts, [...rendered.values()]))
  const early = asset('early.js', (await Bun.file(join(import.meta.dir, '../client/early.js')).text()).replace(/^\/\/.*\n/gm, '').trim())
  const icon = (await Bun.file(join(config.console, 'public/mark.svg')).text()).trim()
  write('icon.svg', icon)
  for (const [place, file] of site.pictures) write(place, await Bun.file(file).bytes())
  if (config.origin) write('social.png', await Bun.file(config.social).bytes())
  // On a page the mark follows the theme switch, and the page allows no styles of its own.
  const mark = icon.replace(/<style>.*?<\/style>/s, '').replace('<svg', '<svg aria-hidden="true"')

  const versions: Frame['versions'] = new Map([...pages.values()].map(page => [page, config.languages.flatMap(language => {
    const other = pages.get(`${language}/${page.path}`)
    return other ? { language, url: other.url, name: words[language].language } : []
  })]))
  for (const language of config.languages) {
    const start = home(config, language)
    const own = [...pages.values()].filter(page => page.language === language)
    const search = asset(`search-${language}.json`, JSON.stringify({
      same: words[language].same, empty: words[language].empty.split(' '),
      refusals: facts.reasons.map(({ code, text }) => ({ code, text: text.replace('{link}', '') })),
      pages: own.map(page => {
        const { title, description, keywords, fix } = page.meta
        const code = /^errors\/(?!index\.)(\w+)\.md$/.exec(page.path)?.[1]
        return { url: page.url, title, description, keywords, fix, code, sections: rendered.get(page)!.sections.map(({ id, heading, text }) => [id, heading, text.replace(/\s+/g, ' ').trim()]) }
      }),
    }))
    const client = await Bun.build({
      entrypoints: [join(import.meta.dir, '../client/main.ts')], minify: !live, splitting: true, target: 'browser',
      publicPath: `${config.base}/assets/`, naming: { entry: '[name]-[hash].[ext]', chunk: '[name]-[hash].[ext]' },
      define: Object.fromEntries(Object.entries({
        LANGUAGE: language, HOME: start, OTHERS: config.languages.filter(other => other !== language).map(other => home(config, other)),
        SAID: words[language].client, SEARCH: search, LIVE: live, PUBLIC: config.public,
        WRITTEN: config.written.address, PLACES: config.places, HEADERS: config.headers,
      }).map(([name, value]) => [name, JSON.stringify(value)])),
    })
    if (!client.success) throw new AggregateError(client.logs, 'the client did not build')
    for (const output of client.outputs) if (output.size) write(`assets/${output.path.replace(/^.*\//, '')}`, await output.text())
    const script = `${config.base}/assets/${client.outputs.find(output => output.kind === 'entry-point')!.path.replace(/^.*\//, '')}`

    const frame: Frame = {
      config, language, words: words[language], mark, versions, version: facts.version,
      assets: { style, early, script, fonts: language === 'en' ? [fonts.latin!] : [fonts.latin!, fonts.cyrillic!] },
      build: Bun.hash(style + script + early).toString(36),
      policy: `default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'`,
      menu: Object.entries(config.menu).map(([group, paths]) => ({ title: words[language].groups[group]!, pages: paths.flatMap(path => pages.get(`${language}/${path}.md`) ?? []) })),
    }
    for (const page of own) {
      write(`${page.url.slice(config.base.length)}/index.html`, layout(page, rendered.get(page)!, frame))
      write(markdownUrl(page, config).slice(config.base.length), rendered.get(page)!.markdown)
    }
    const { lost, lostHint } = words[language].page
    const nowhere: Page = { language, path: '404.md', file: '', url: `${start}/404`, meta: { title: lost, description: lostHint }, body: '', offset: 1 }
    write(`${start.slice(config.base.length)}/404.html`, layout(nowhere, { html: `<p>${lostHint}</p>`, markdown: '', headings: [], tabs: [], links: [], sections: [], examples: [] }, frame))

    const order = [...new Set([...frame.menu.flatMap(({ pages }) => pages), ...own])]
    const intro = `# ${config.name} ${facts.version}\n\n> ${pages.get(`${language}/index.md`)?.meta.description ?? ''}\n`
    const more = calls(facts.api).length ? `\n${put(words[language].blocks.openapi, { address: `${config.origin}${config.base}/openapi.json` })}\n` : ''
    const groups = [...frame.menu, { title: '', pages: own.filter(page => !frame.menu.some(({ pages }) => pages.includes(page))) }].map(({ title, pages }) =>
      `${title && `## ${title}\n\n`}${pages.map(page => `- [${page.meta.title}](${config.origin}${markdownUrl(page, config)}): ${page.meta.description}`).join('\n')}\n`)
    write(`${start.slice(config.base.length)}/llms.txt`, [intro + more, ...groups].join('\n'))
    write(`${start.slice(config.base.length)}/llms-full.txt`, `${intro}\n${order.map(page => rendered.get(page)!.markdown).join('\n---\n\n')}`)
  }
  if (calls(facts.api).length) write('openapi.json', JSON.stringify(facts.api))
  if (config.origin) {
    const urls = [...pages.values()].map(page => `<url><loc>${config.origin}${page.url}</loc>${versions.get(page)!.map(({ language, url }) => `<xhtml:link rel="alternate" hreflang="${language}" href="${config.origin}${url}"/>`).join('')}</url>`)
    write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join('\n')}\n</urlset>\n`)
    write('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${config.origin}${config.base}/sitemap.xml\n`)
  }

  await Promise.all(writing)

  // The samples are the same in every language, so one run is enough.
  const samples = [...rendered].filter(([page]) => page.language === config.languages[0]).flatMap(([, result]) => result.examples)
  const ran = examples && !problems.size ? await runExamples(samples, config, facts) : { passed: 0, skipped: [], problems: [] }
  for (const problem of ran.problems) problems.add(problem)
  for (const name of ran.skipped) gaps.add(`not checked: ${name}`)
  return { problems, notes, pages: pages.size, examples: ran.passed, seconds: (performance.now() - started) / 1000 }
}

if (import.meta.main) {
  const [, , mode, ...names] = process.argv
  if (mode === '--fill' || mode === '--same') {
    const site = await loadSite(config)
    for (const page of site.pages.values()) {
      const file = join(config.content, page.file)
      const source = await Bun.file(file).text()
      const fresh = source.slice(0, source.length - page.body.length) + fill(page, site)
      if (fresh !== source) { await Bun.write(file, fresh); console.log(page.file) }
    }
    const unknown = names.filter(name => !config.languages.every(language => site.pages.has(`${language}/${name}.md`)))
    if (unknown.length) site.problems.add(`no such page in both languages: ${unknown.join(', ')}`)
    else await pair(site, await loadPairs(config), mode === '--same' ? names : undefined)
    for (const problem of site.problems) console.error(`FAIL  ${problem}`)
    process.exit(site.problems.size ? 1 : 0)
  } else {
    const chosen = process.argv.includes('--public') ? publicConfig : config
    const { problems, notes, pages, examples, seconds } = await build(chosen, { release: process.argv.includes('--release') })
    for (const note of notes) console.log(`note  ${note}`)
    for (const problem of problems) console.error(`FAIL  ${problem}`)
    console.log(`${pages} pages, ${examples} examples checked, ${seconds.toFixed(1)} s${problems.size ? `, ${problems.size} problems` : `: ${chosen.out}`}`)
    process.exit(problems.size ? 1 : 0)
  }
}
