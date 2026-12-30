import { copyCode, copyText, keepSecretInSelection } from './copy'
import { follow } from './navigate'
import { choose, enhance, open } from './page'
import { address, openValues } from './values'

declare const LIVE: string
declare const WRITTEN: string

const page = document.documentElement
const mac = /Mac|iP(hone|ad)/.test(navigator.platform)

document.addEventListener('click', event => {
  const target = (event.target as Element).closest<HTMLElement>('[data-search],[data-values],[data-theme-switch],[data-language],[data-copy],[data-copy-page],[data-send],[data-tab],.value')
  if (!target) return
  const { dataset } = target
  if ('search' in dataset) openSearch()
  else if ('values' in dataset) openValues(target)
  else if ('themeSwitch' in dataset) switchTheme()
  else if (dataset.language) switchLanguage(target as HTMLAnchorElement)
  else if ('copy' in dataset) copyCode(target)
  else if (dataset.copyPage) copyText(target, fetch(dataset.copyPage).then(answer => answer.text()).then(text => text.replaceAll(WRITTEN, address())))
  else if ('send' in dataset) requests().then(request => request.send(target.closest('.code')!))
  else if (dataset.tab) chooseTab(target)
  // A value inside a request that is being edited is only text.
  else if (dataset.value && getSelection()!.isCollapsed && !target.closest('[contenteditable]')) openValues(target, dataset.value)
})

document.addEventListener('keydown', event => {
  const typing = (event.target as Element).closest('input,[contenteditable]')
  if ((event.key.toLowerCase() === 'k' || event.code === 'KeyK') && (event.metaKey || event.ctrlKey) || event.key === '/' && !typing) {
    event.preventDefault()
    openSearch()
  }
  // Arrows move between tabs, as in every tab list.
  const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
  const tab = (event.target as Element).closest<HTMLElement>('[role=tab]')
  if (tab && step) {
    const tabs = [...tab.parentElement!.children] as HTMLElement[]
    const next = tabs.at((tabs.indexOf(tab) + step) % tabs.length)!
    chooseTab(next)
    next.focus()
  }
})
document.addEventListener('copy', keepSecretInSelection)

const openSearch = () => part(import('./search')).then(search => search.open())
const requests = () => part(import('./request'))

/** Code that comes on demand. After a release its old file is gone, so the page reloads into the new version. */
async function part<T>(loading: Promise<T>) {
  try { return await loading } catch (error) {
    if ((await fetch(location.href)).ok) location.reload()
    throw error
  }
}

/** One choice for the console and the documentation. */
function switchTheme() {
  const dark = matchMedia('(prefers-color-scheme: dark)').matches
  const next = (page.dataset.theme ?? (dark ? 'dark' : 'light')) === 'dark' ? 'light' : 'dark'
  // Back to what the system says: from now on follow the system again.
  if (next === (dark ? 'dark' : 'light')) { delete page.dataset.theme; localStorage.removeItem('ix-theme') }
  else page.dataset.theme = localStorage['ix-theme'] = next
}

/** The same page and the same section in the other language, and that language from now on. */
function switchLanguage(link: HTMLAnchorElement) {
  localStorage['ix.language'] = link.dataset.language!
  link.hash = document.querySelector<HTMLAnchorElement>('.sections [data-current]')?.hash ?? location.hash
}

/** One choice for the whole site: the same program stays open on every page. */
function chooseTab(tab: HTMLElement) {
  const top = tab.getBoundingClientRect().top
  localStorage[`ix.tab.${tab.closest<HTMLElement>('.tabs')!.dataset.group}`] = tab.dataset.tab!
  choose(tab)
  // Other tab lists above may have changed height, the pressed tab stays under the finger.
  scrollBy(0, tab.getBoundingClientRect().top - top)
}

/** The menu is longer than the screen, and the page being read must be seen in it. */
const menu = document.getElementById('menu')!
function showCurrent() {
  const current = menu.querySelector<HTMLElement>('[aria-current]')
  if (current && current.offsetTop + current.offsetHeight > menu.scrollTop + menu.clientHeight - 80) menu.scrollTop = current.offsetTop - menu.clientHeight / 2
}
menu.addEventListener('toggle', showCurrent)
showCurrent()

if (!mac) for (const key of document.querySelectorAll('kbd')) key.textContent = 'Ctrl K'
enhance(document)
open()
follow(fresh => {
  import('./search')
  if (fresh.querySelector('[data-send]')) requests().then(request => request.offer())
})
if (LIVE) {
  const live = new EventSource(LIVE)
  live.onmessage = () => location.reload()
  // A page kept for the Back button would hold one of the six connections the browser allows.
  addEventListener('pagehide', () => live.close())
}
