// What a fresh piece of page needs before the reader sees it.
import { applyValues } from './values'

export function enhance(root: ParentNode) {
  applyValues(root)
  for (const list of root.querySelectorAll<HTMLElement>('.tab-list')) {
    const { group } = list.parentElement!.dataset
    const tabs = [...list.children] as HTMLElement[]
    const chosen = tabs.find(tab => tab.dataset.tab === document.documentElement.dataset[group!]) ?? tabs[0]
    for (const tab of tabs) {
      tab.ariaSelected = String(tab === chosen)
      tab.tabIndex = tab === chosen ? 0 : -1
    }
  }
  // Arrow keys must be able to scroll what the finger can. Safari does not do it by itself.
  for (const box of root.querySelectorAll<HTMLElement>('pre, .table')) if (box.scrollWidth > box.clientWidth) box.tabIndex = 0
  spy()
}

export function choose(tab: HTMLElement) {
  document.documentElement.dataset[tab.closest<HTMLElement>('.tabs')!.dataset.group!] = tab.dataset.tab!
  enhance(document)
}

/** An address can lead to a call of the reference or to a tab, and a closed one shows nothing. Only for whoever arrives: later the reader opens what they like. */
export function open() {
  const target = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)))
  if (target instanceof HTMLDetailsElement && !target.open) { target.open = true; target.scrollIntoView() }
  const tab = target && target.closest<HTMLElement>('[role=tab][aria-selected=false]')
  if (tab) choose(tab)
}
addEventListener('hashchange', open)

/** Marks the section being read in the list of sections. */
let sections: { link: Element; heading: HTMLElement }[] = []
function spy() {
  sections = [...document.querySelectorAll<HTMLAnchorElement>('.sections a')].map(link => ({ link, heading: document.getElementById(decodeURIComponent(link.hash.slice(1)))! }))
  mark()
}
let waiting = 0
function mark() {
  waiting = 0
  const end = innerHeight + scrollY >= document.documentElement.scrollHeight - 4
  const current = end && scrollY ? sections.at(-1) : sections.findLast(({ heading }) => heading.getBoundingClientRect().top < 120)
  for (const section of sections) section.link.toggleAttribute('data-current', section === current)
}
addEventListener('scroll', () => { waiting ||= requestAnimationFrame(mark) }, { passive: true })
