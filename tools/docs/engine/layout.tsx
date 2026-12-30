// The frame around a page. React runs only here, at build time: the browser gets plain HTML.
import { renderToStaticMarkup } from 'react-dom/server'
import type { Config, Language } from '../config'
import type { Words } from '../words/en'
import { icon, type Icon } from './icons'
import { home, markdownUrl, type Page, type Rendered } from './markdown'

export type Frame = {
  config: Config
  language: Language
  words: Words
  version: string
  /** Changes with every release, so that a page kept in memory does not meet files of another one. */
  build: string
  policy: string
  mark: string
  /** `early` runs before the first paint, so the page waits for it. */
  assets: { style: string; early: string; script: string; fonts: string[] }
  menu: { title: string; pages: Page[] }[]
  /** The same page in every language, this one included. */
  versions: Map<Page, { language: Language; url: string; name: string }[]>
}

const Shape = ({ name }: { name: Icon }) => <i dangerouslySetInnerHTML={{ __html: icon(name) }} />
const short = ({ meta }: Page) => meta.menu ?? meta.title

export function layout(page: Page, rendered: Rendered, frame: Frame) {
  const { config, assets, language, menu, words: { page: words } } = frame
  const start = home(config, language)
  const order = menu.flatMap(({ pages }) => pages)
  const parent = order.find(other => other !== page && /.\/index\.md$/.test(other.path) && page.path.startsWith(other.path.slice(0, -8)))
  const place = order.indexOf(page)
  const [previous, next] = place < 0 ? [] : [order[place - 1], order[place + 1]]
  const versions = frame.versions.get(page) ?? []
  const whole = (url: string) => config.origin + url
  const Console = () => config.public ? <a className="quiet console" href={config.repository}>GitHub</a> : <a className="quiet console" href={config.places.start}>{words.console}</a>
  const Brand = () => <a className="brand" href={start || '/'}><i dangerouslySetInnerHTML={{ __html: frame.mark }} />{config.name}</a>
  return '<!doctype html>' + renderToStaticMarkup(
    <html lang={language}>
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="Content-Security-Policy" content={frame.policy} />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <title>{page.path === 'index.md' ? config.name : `${page.meta.title} · ${config.name}`}</title>
        <meta name="description" content={page.meta.description} />
        <meta name="referrer" content="same-origin" />
        <meta name="build" content={frame.build} />
        <link rel="icon" href={`${config.base}/icon.svg`} type="image/svg+xml" />
        {config.origin && versions.length > 0 && <>
          <link rel="canonical" href={whole(page.url)} />
          <link rel="alternate" hrefLang="x-default" href={whole(versions[0]!.url)} />
          <meta property="og:title" content={page.meta.title} />
          <meta property="og:description" content={page.meta.description} />
          <meta property="og:url" content={whole(page.url)} />
          <meta property="og:site_name" content={config.name} />
          <meta property="og:image" content={whole(`${config.base}/social.png`)} />
          <meta name="twitter:card" content="summary_large_image" />
        </>}
        {versions.map(version => <link key={version.language} rel="alternate" hrefLang={version.language} href={whole(version.url)} />)}
        {versions.length > 0 && <link rel="alternate" type="text/markdown" href={markdownUrl(page, config)} />}
        {assets.fonts.map(font => <link key={font} rel="preload" as="font" type="font/woff2" href={font} crossOrigin="" />)}
        <link rel="stylesheet" href={assets.style} />
        <script src={assets.early} />
        <script type="module" src={assets.script} />
      </head>
      <body>
        <a className="skip" href="#content">{words.skip}</a>
        <header className="bar">
          <button className="round" type="button" popoverTarget="menu" aria-label={words.menu}><Shape name="menu" /><Shape name="close" /></button>
          <Brand />
          <button className="round" type="button" data-search aria-label={words.search}><Shape name="search" /></button>
        </header>
        <nav id="menu" popover="auto" aria-label={words.pages}>
          <div className="top">
            <Brand />
            <Console />
          </div>
          <button className="search-button" type="button" data-search><Shape name="search" />{words.search}<kbd>⌘K</kbd></button>
          {menu.map(({ title, pages }) => (
            <section key={title}>
              <p>{title}</p>
              <ul aria-label={title}>
                {pages.map(other => <li key={other.url}><a href={other.url} aria-current={other === page ? 'page' : other === parent ? 'true' : undefined}>{short(other)}</a></li>)}
              </ul>
            </section>
          ))}
          <small>{config.name} {frame.version}</small>
          <div className="menu-foot">
            <button className="quiet" type="button" data-values><Shape name="values" />{config.public ? words.valuesPublic : words.values}</button>
            <Console />
            {versions.filter(version => version.language !== language).map(version => (
              <a key={version.language} className="quiet" href={version.url} hrefLang={version.language} lang={version.language} data-language={version.language}>{version.name}</a>
            ))}
            <button className="round" type="button" data-theme-switch aria-label={words.theme}><Shape name="sun" /><Shape name="moon" /></button>
          </div>
        </nav>
        <main id="content" tabIndex={-1}>
          <header className="title">
            {parent && <a className="up" href={parent.url}><Shape name="back" />{short(parent)}</a>}
            <h1>{page.meta.title}</h1>
            {versions.length > 0 && <button className="quiet" type="button" data-copy-page={markdownUrl(page, config)} aria-label={words.copyPage}><Shape name="copy" /><Shape name="check" /><span>{words.copyPage}</span></button>}
          </header>
          {rendered.headings.filter(({ level }) => level < 4).length > 2 && (
            <details className="sections">
              <summary>{words.onThisPage}</summary>
              <nav aria-label={words.sections}>
                {rendered.headings.filter(({ level }) => level < 4).map(heading => <a key={heading.id} href={`#${heading.id}`} data-level={heading.level}>{heading.text}</a>)}
              </nav>
            </details>
          )}
          <article dangerouslySetInnerHTML={{ __html: rendered.html }} />
          <footer>
            {previous && <a className="turn" href={previous.url}><Shape name="back" /><span>{short(previous)}</span></a>}
            {next && <a className="turn next" href={next.url}><span>{short(next)}</span><Shape name="next" /></a>}
            {config.edit && <a className="quiet" href={config.edit + page.file}><Shape name="edit" />{words.edit}</a>}
          </footer>
        </main>
      </body>
    </html>,
  )
}
