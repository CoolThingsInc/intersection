// Every page after the first one is already here when the reader asks for it.
// Without the Navigation API (older browsers) links simply load pages as usual.
import { enhance, open } from './page'

declare const HOME: string
declare const OTHERS: string[]

const build = document.querySelector<HTMLMetaElement>('meta[name=build]')!.content
const pages = new Map<string, Promise<string | undefined>>()
const broken = new Set<string>()
const inside = (path: string, home: string) => path === (home || '/') || path.startsWith(`${home}/`)
/** Pages of another language come with scripts of their own, so the browser loads them as usual. */
const belongs = ({ origin, pathname }: URL) => origin === location.origin && inside(pathname, HOME) && !OTHERS.some(home => home.length > HOME.length && inside(pathname, home)) && !/\.\w+$/.test(pathname)

function load(path: string) {
  let page = pages.get(path)
  if (!page) {
    page = fetch(path, { priority: 'low' }).then(answer => answer.ok ? answer.text() : undefined).catch(() => undefined)
    pages.set(path, page)
    page.then(html => { if (!html) { pages.delete(path); broken.add(path) } })
  }
  return page
}

function ahead(root: ParentNode) {
  const paths = [...root.querySelectorAll<HTMLAnchorElement>('a[href]')].filter(link => belongs(new URL(link.href))).map(link => link.pathname)
  const next = async () => {
    const path = paths.shift()
    if (path) { await load(path); await next() }
  }
  for (let line = 0; line < 4; line++) next()
}

/** Where the reader was on each step of the history. Chrome mixes these up when a link leads to a section. */
const places = new Map<string, number>()

async function show(url: URL, place: number | undefined) {
  const html = await load(url.pathname)
  const next = html && new DOMParser().parseFromString(html, 'text/html')
  // Lost, or built by another release with other styles: let the browser load it.
  if (!next || next.querySelector<HTMLMetaElement>('meta[name=build]')?.content !== build) {
    broken.add(url.pathname)
    location.assign(url)
    return
  }
  const menu = document.getElementById('menu')!
  if (menu.matches(':popover-open')) menu.hidePopover()
  const current = next.querySelectorAll('#menu li a')
  for (const [index, link] of menu.querySelectorAll('li a').entries()) {
    const state = current[index]?.getAttribute('aria-current')
    if (state) link.setAttribute('aria-current', state)
    else link.removeAttribute('aria-current')
  }
  document.title = next.title
  for (const link of menu.querySelectorAll<HTMLAnchorElement>('[data-language]')) link.href = next.querySelector<HTMLAnchorElement>(`[data-language=${link.dataset.language}]`)!.getAttribute('href')!
  for (const link of document.querySelectorAll('link:is([rel=alternate], [rel=canonical])')) link.remove()
  document.head.append(...next.querySelectorAll('link:is([rel=alternate], [rel=canonical])'))
  document.querySelector('main')!.replaceWith(next.querySelector('main')!)
  const section = place === undefined && url.hash ? document.getElementById(decodeURIComponent(url.hash.slice(1))) : null
  enhance(document)
  open()
  if (section) section.scrollIntoView()
  else scrollTo(0, place ?? 0)
  quietly(() => { ahead(document.querySelector('main')!); prepare(document) })
}

/** When the page is ready and nothing else is going on. Never for those who save traffic. */
function quietly(run: () => void) {
  if (navigator.connection?.saveData) return
  if ('requestIdleCallback' in globalThis) requestIdleCallback(run)
  else setTimeout(run, 300)
}

let prepare: (page: Document) => void
/** `ready` runs for every page the reader opens, when there is time for it. */
export function follow(ready: typeof prepare) {
  prepare = ready
  quietly(() => { ahead(document); prepare(document) })
  globalThis.navigation?.addEventListener('navigate', event => {
    places.set(navigation.currentEntry!.key, scrollY)
    const url = new URL(event.destination.url)
    if (!event.canIntercept || event.hashChange || event.downloadRequest !== null || event.formData || event.navigationType === 'reload' || !belongs(url) || broken.has(url.pathname)) return
    event.intercept({ scroll: 'manual', handler: () => show(url, event.navigationType === 'traverse' ? places.get(event.destination.key) ?? 0 : undefined) })
  })
  for (const type of ['pointerover', 'touchstart', 'focusin'])
    document.addEventListener(type, event => {
      const link = (event.target as Element).closest?.<HTMLAnchorElement>('a[href]')
      if (link && belongs(new URL(link.href))) load(link.pathname)
    }, { passive: true })
}
