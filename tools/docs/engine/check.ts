// What must hold before the site is published.
import { checkLanguages, type Pairs } from './languages'
import { calls } from './api'
import type { Page, Rendered, Site } from './markdown'

const META = ['title', 'description', 'menu', 'keywords', 'fix']

export function check(site: Site, rendered: Map<Page, Rendered>, pairs: Pairs) {
  const { config, facts, pages, problems, gaps, words } = site
  const codes = new Set(facts.reasons.map(({ code }) => code))
  const called = new Set(calls(facts.api).map(({ operationId }) => operationId))
  const linked = new Set([...rendered].flatMap(([page, { links }]) => links.filter(({ target }) => target !== page.file).map(({ target }) => target)))
  const menu = new Set(Object.values(config.menu).flat())

  for (const [page, { links }] of rendered) {
    for (const { target, anchor, line } of links) {
      if (!anchor) continue
      const { headings, tabs } = rendered.get(pages.get(target)!)!
      if (tabs.includes(anchor)) continue
      const heading = headings.find(({ id }) => id === anchor)
      if (!heading) problems.add(`${page.file}:${line}: no anchor #${anchor} in ${target}`)
      else if (!heading.lasting && !called.has(anchor)) problems.add(`${page.file}:${line}: #${anchor} comes from the heading text and will change with it, add {#name} in ${target}:${heading.line}`)
    }
    const code = /^errors\/(\w+)\.md$/.exec(page.path)?.[1]
    if (code && code !== 'index' && codes.size && !codes.has(code)) problems.add(`${page.file}: the program has no such code`)
    if (code && code !== 'index' && !page.meta.fix) problems.add(`${page.file}:1: no fix`)
    if (!menu.has(page.path.replace(/\.md$/, '')) && !linked.has(page.file)) problems.add(`${page.file}: nobody can find this page, add it to the menu in config.ts or link to it`)
    for (const key of Object.keys(page.meta)) if (!META.includes(key)) problems.add(`${page.file}:1: "${key}" is not read, there are ${META.join(', ')}`)

    let fenced = false
    for (const [index, line] of page.body.split('\n').entries()) {
      if (line.startsWith('```')) fenced = !fenced
      if (fenced) continue
      for (const [word] of line.replace(/`[^`]*`/g, '').matchAll(words[page.language].banned)) problems.add(`${page.file}:${index + page.offset}: "${word.trim()}" is on the stop list`)
    }
  }
  for (const language of config.languages) {
    for (const code of codes) if (!pages.has(`${language}/errors/${code}.md`)) problems.add(`${language}/errors/${code}.md: no page for this code`)
    for (const path of menu) if (!pages.has(`${language}/${path}.md`)) problems.add(`config.ts: the menu has ${path}, and there is no ${language}/${path}.md`)
  }
  checkLanguages(site, pairs)
  for (const command of facts.silent) gaps.add(`${command} printed nothing, so the site was not compared with the program`)
}
