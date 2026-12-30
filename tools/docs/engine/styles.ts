import { join } from 'node:path'
import type { Config } from '../config'
import type { Rendered } from './markdown'

const onest = join(import.meta.dir, '../node_modules/@fontsource-variable/onest')
export const fontFiles = { latin: `${onest}/files/onest-latin-wght-normal.woff2`, cyrillic: `${onest}/files/onest-cyrillic-wght-normal.woff2`, license: `${onest}/LICENSE` }

export async function stylesheet(config: Config, fonts: Record<string, string>, pages: Rendered[]) {
  const all = await Bun.file(`${onest}/index.css`).text()
  const faces = ['latin', 'cyrillic'].map(name => {
    const [face] = new RegExp(`(?<=/\\* onest-${name}-wght-normal \\*/\\s*)@font-face \\{[^}]*\\}`).exec(all) ?? []
    if (!face) throw new Error(`the font package has no ${name} letters`)
    return face.replace(/url\([^)]*\) format\('[^']*'\)/, `url('${fonts[name]}') format('woff2')`)
  })
  // Pictures share one block of styles. It is taken out of them because the page forbids inline styles.
  const pictures = new Set<string>()
  for await (const file of new Bun.Glob('**/*.svg').scan(config.content))
    for (const [, css] of (await Bun.file(join(config.content, file)).text()).matchAll(/<style>([\s\S]*?)<\/style>/g)) pictures.add(css!)
  // The chosen tab is one attribute on <html>, so the right one is there from the first paint.
  const groups = new Map<string, Set<string>>()
  for (const { html } of pages)
    for (const [, group, list] of html.matchAll(/<div class="tabs" data-group="([\w-]+)"><div class="tab-list" role="tablist">(.*?)<\/div>/g))
      for (const [, id] of list!.matchAll(/data-tab="([^"]+)"/g)) groups.set(group!, (groups.get(group!) ?? new Set()).add(id!))
  const chosen = [...groups].flatMap(([group, ids]) => [...ids].map(id => `.js[data-${group}="${id}"] .tabs[data-group="${group}"]:has([data-tab="${id}"]) > .panel:not([data-tab="${id}"])`))
  const others = [...groups].map(([group, ids]) => `.js:not(${[...ids].map(id => `[data-${group}="${id}"]`).join()}) .tabs[data-group="${group}"] > .panel:not(.panel:nth-child(2))`)
  const missing = [...groups].flatMap(([group, ids]) => [...ids].map(id => `.js[data-${group}="${id}"] .tabs[data-group="${group}"]:not(:has([data-tab="${id}"])) > .panel:not(:nth-child(2))`))
  const tabs = [...chosen, ...others, ...missing].map(selector => `${selector} { display: none; }`).join('\n')

  // Tailwind reads @theme, a plain page needs the same names on :root.
  const tokens = (await Bun.file(join(config.console, 'src/styles/tokens.css')).text()).replace('@theme {', ':root {')
  // Only spaces go. A real minifier adds prefixes for old browsers, and those change which rule wins.
  return [...faces, tokens, ...pictures, await Bun.file(join(import.meta.dir, '../client/style.css')).text(), tabs].join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/ ?([{};,]) ?/g, '$1').replace(/: /g, ':')
}
