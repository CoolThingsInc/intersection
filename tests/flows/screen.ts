// A person in front of a page: finds what is there by its name, presses and types with real events, and sees what follows.
// macOS brings the browser along, elsewhere Bun needs a Chrome.
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

export type Seen = { address: string; page: string; windows: string[]; toasts: string[]; menus: number; busy: string[]; errors: string[]; rows: number; chosen: string[]; focus: string; scroll: number }
/** `text`: something else on the page reads differently in the end. */
type Change = Partial<Seen> & { ms: number; text?: true }
/** One thing that a person did, and what the page answered. `moved`: what was animated, with its milliseconds. `hidden`: it had
 *  to be scrolled to first. `wide`: the page has become wider than the screen. */
export type Act = { did: string; first_ms: number | null; settled_ms: number | null; changes: Change[]; moved: string[]; hidden?: true; wide?: true; shot?: string }
/** What to press or to fill: its name, and among several of that name which one, in which row or part. */
export type Find = string | { name: string; in?: string; nth?: number; exact?: boolean }

/** Runs in the page. */
function helpers() {
  const seen = (e: Element) => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 1 && r.height > 1 && c.visibility !== 'hidden' && Number(c.opacity) > .02 }
  const words = (e?: Element | null) => ((e as HTMLElement | null)?.innerText ?? '').replace(/\s+/g, ' ').trim()
  const nameOf = (e: Element) => {
    const by = e.getAttribute('aria-labelledby')?.split(' ').map(id => words(document.getElementById(id))).join(' ')
    const own = e.getAttribute('aria-label') || by
    if (own) return own
    if (e.matches('input,textarea,select')) {
      const label = (e as HTMLInputElement).labels?.[0]
      return (label && (words(label) || label.textContent!.trim())) || e.getAttribute('placeholder') || e.getAttribute('name') || ''
    }
    return words(e) || e.getAttribute('title') || ''
  }
  const windows = () => [...document.querySelectorAll('[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[data-radix-popper-content-wrapper]')].filter(seen)
  const pressable = 'a[href],button,input,select,textarea,[role=button],[role=link],[role=menuitem],[role=menuitemradio],[role=menuitemcheckbox],[role=option],[role=tab],[role=switch],[role=checkbox],[role=radio],[role=combobox],[cmdk-item],label,tr,li,summary,[contenteditable=true]'
  let hidden = false
  const find = (what: { name: string; in?: string; nth?: number; exact?: boolean }, field: boolean) => {
    const want = what.name.toLowerCase(), top = windows()
    // What lies on top is asked first. A window can close on the way, so the page itself comes last.
    for (const scope of [...top.reverse(), document.body]) {
      let all = [...scope.querySelectorAll(field ? 'input,textarea,select,[contenteditable=true],[role=textbox]' : pressable)].filter(seen)
      // What it is called for a screen reader, and what stands on it.
      const named = all.map(e => [e, [nameOf(e).toLowerCase(), words(e).toLowerCase()]] as const)
      let fit = named.filter(([, n]) => n.includes(want))
      if (!fit.length && !what.exact) fit = named.filter(([, n]) => n.some(x => x.startsWith(want)))
      if (!fit.length && !what.exact) fit = named.filter(([, n]) => n.some(x => x.includes(want)))
      // The innermost: a row holds its buttons.
      const inner = fit.map(([e]) => e).filter((e, _, list) => !list.some(o => o !== e && e.contains(o)))
      // Of several rows the one with these words, and not a table that has them somewhere: the closest around both.
      const around = (e: Element) => { for (let p: Element | null = e; p && p !== scope; p = p.parentElement) { const t = words(p); if (t.toLowerCase().includes(what.in!.toLowerCase())) return t.length } return Infinity }
      const near = what.in ? inner.map(e => [e, around(e)] as const) : [], least = Math.min(...near.map(([, n]) => n))
      const hit = (what.in ? least === Infinity ? [] : near.filter(([, n]) => n === least).map(([e]) => e) : inner)[what.nth ?? 0]
      if (hit) return hit as HTMLElement
    }
  }
  const read = (): Seen => {
    const all = [...document.querySelectorAll('[role=dialog],[role=alertdialog]')].filter(seen), scope = all.at(-1) ?? document, active = document.activeElement
    return {
      address: location.pathname.replace(/^\/$/, '') + location.search + location.hash,
      page: words(document.querySelector('main h1, main h2, header h1, h1')).slice(0, 60),
      windows: all.map(e => words(e.querySelector('h1,h2,h3,[data-heading]') ?? e).slice(0, 60)),
      toasts: [...document.querySelectorAll('.toast,[data-sonner-toast]')].filter(seen).map(e => words(e).slice(0, 140)),
      menus: [...document.querySelectorAll('[role=menu],[role=listbox]')].filter(seen).length,
      busy: [...scope.querySelectorAll('button')].filter(e => seen(e) && (e.getAttribute('aria-busy') === 'true' || !!e.querySelector('.animate-spin'))).map(e => nameOf(e)),
      errors: [...document.querySelectorAll('[role=alert],[aria-invalid=true],.text-destructive')].filter(seen).map(e => words(e) || nameOf(e)).filter(Boolean).slice(0, 4),
      rows: [...document.querySelectorAll('main tbody tr, main ul.rows > li')].filter(seen).length,
      chosen: [...scope.querySelectorAll('[aria-checked=true],[aria-pressed=true],[aria-selected=true],[aria-expanded=true],input:checked')].filter(seen).map(e => nameOf(e).slice(0, 40) || `${e.getAttribute('role') ?? e.tagName.toLowerCase()} at ${Math.round(e.getBoundingClientRect().top + e.getBoundingClientRect().left)}`).slice(0, 20),
      focus: !active || active === document.body ? 'the page' : `${active.getAttribute('role') ?? active.tagName.toLowerCase()} "${nameOf(active).slice(0, 50)}"`,
      scroll: Math.round(scrollY),
    }
  }
  let log: Record<string, unknown>[] = [], from = 0, was = {} as Record<string, unknown>, moved = new Set<string>(), on = false
  const look = () => {
    const now = read() as unknown as Record<string, unknown>, change: Record<string, unknown> = {}
    for (const k in now) if (JSON.stringify(now[k]) !== JSON.stringify(was[k])) change[k] = now[k]
    if (Object.keys(change).length) log.push({ ms: Math.round(performance.now() - from), ...change })
    was = now
    for (const a of document.getAnimations()) {
      const t = a.effect?.getTiming(), name = (a as CSSAnimation).animationName ?? (a as CSSTransition).transitionProperty
      if (name && Number(t?.duration) > 0 && t?.iterations !== Infinity) moved.add(`${name} ${Math.round(Number(t!.duration))} ms`)
    }
  }
  // At every frame, and whenever somebody asks: a window that nobody sees gets few frames.
  const frame = () => { if (on) { look(); requestAnimationFrame(frame) } }
  // macOS keeps the beginning of a click to itself when the window is not the active one, about once in 100: then only `pointerup` and
  // `click` come, or `click` alone. A menu opens on the beginning.
  let down = false, heard: string[] = [], text = ''
  for (const type of ['pointerdown', 'pointerup', 'click', 'blur']) window.addEventListener(type, e => heard.push(`${type}${e.isTrusted ? '' : ' made up'} on ${e.target === window ? 'the window' : (e.target as Element).closest?.('button')?.getAttribute('aria-label') ?? (e.target as Element).tagName}`), true)
  window.addEventListener('pointerdown', () => { down = true }, true)
  for (const type of ['pointerup', 'click'] as const) window.addEventListener(type, e => {
    if (down || !e.isTrusted) return
    down = true
    e.target!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, composed: true, button: 0, buttons: 1, clientX: e.clientX, clientY: e.clientY, pointerType: 'mouse', isPrimary: true }))
  }, true)
  Object.assign(window, { __person: {
    find: (what: never, field: boolean) => {
      const e = find(what, field)
      if (!e) return null
      const spot = () => {
        const r = e.getBoundingClientRect()
        // The part of it that shows: a table is wider than the box it scrolls in.
        let left = Math.max(r.left, 0), right = Math.min(r.right, innerWidth), above = Math.max(r.top, 0), below = Math.min(r.bottom, innerHeight)
        for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
          if (getComputedStyle(p).overflow === 'visible') continue
          const b = p.getBoundingClientRect()
          left = Math.max(left, b.left); right = Math.min(right, b.right); above = Math.max(above, b.top); below = Math.min(below, b.bottom)
        }
        const x = (left + right) / 2, y = (above + below) / 2, top = right > left && below > above ? document.elementFromPoint(x, y) : null
        return { r, x, y, free: !!top && (e.contains(top) || !!(e as HTMLInputElement).labels?.[0]?.contains(top)) }
      }
      const before = spot()
      if (!before.free) { e.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }); hidden = true }
      const { r, x, y, free } = spot()
      return { hidden, x, y, w: r.width, h: r.height, free, off: (e as HTMLButtonElement).disabled === true || e.getAttribute('aria-disabled') === 'true', tag: e.tagName, menu: e.getAttribute('aria-haspopup') === 'menu', name: nameOf(e) }
    },
    pick: (what: never, option: string) => {
      const e = find(what, true) as unknown as HTMLSelectElement, o = [...e.options].find(o => o.text.toLowerCase().includes(option.toLowerCase()))
      if (!o) throw new Error(`no option ${option}: ${[...e.options].map(o => o.text)}`)
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(e, o.value)
      e.dispatchEvent(new Event('change', { bubbles: true }))
    },
    empty: (what: never) => { const e = find(what, true) as HTMLInputElement; e.focus(); e.select?.() },
    heard: () => heard,
    begin: () => { hidden = false; down = false; heard = []; text = words(document.body); log = []; moved = new Set(); was = read() as never; from = performance.now(); if (!on) { on = true; requestAnimationFrame(frame) } },
    quiet: () => { look(); return performance.now() - from - Number(log.at(-1)?.ms ?? 0) },
    end: () => { look(); on = false; if (words(document.body) !== text) log.push({ ms: Number(log.at(-1)?.ms ?? 0), text: true }); return { log, moved: [...moved] } },
    // A closed list shows what is chosen in it.
    read, words: () => [words(document.body), ...[...document.querySelectorAll('select')].filter(seen).map(e => `${nameOf(e)}: ${e.selectedOptions[0]?.text}`)].join(' '),
    names: () => { const top = windows().at(-1) ?? document.body; return [...top.querySelectorAll(pressable)].filter(seen).filter(e => !e.matches('tr,li,label')).map(e => `${e.getAttribute('role') ?? e.tagName.toLowerCase()} ${nameOf(e).slice(0, 60)}`) },
    // Nothing may be cut off at the side, and what is pressed with a finger needs some room.
    wide: () => document.documentElement.scrollWidth > innerWidth + 1,
  } })
}

export class Screen {
  readonly acts: Act[] = []
  private constructor(private readonly view: Bun.WebView, readonly compact: boolean, public folder?: string) {}
  /** `folder`: where a picture of every step goes. */
  static async open(url: string, { width, height, folder }: { width: number; height: number; folder?: string }) {
    const screen = new Screen(new Bun.WebView({ width, height, dataStore: 'ephemeral' }), width < 768, folder)
    await screen.go(url)
    return screen
  }
  close() { this.view.close() }
  async go(url: string) { await this.view.navigate(url); await this.ready() }
  /** The first page as after a new visit, and nothing done yet. */
  async begin(url: string, folder?: string) {
    await this.go('about:blank')
    await this.go(url)
    this.acts.length = 0
    this.folder = folder
  }
  async reload() { await this.view.evaluate('(location.reload(), 0)').catch(() => {}); await Bun.sleep(300); await this.ready() }
  run<T>(script: string) { return this.view.evaluate<T>(script) }
  private async ready() {
    if (!await this.run<boolean>('!!window.__person')) await this.run(`((${helpers.toString()})(), 0)`)
  }
  private async ask<T>(name: string, ...args: unknown[]): Promise<T> { await this.ready(); return this.run<T>(`window.__person.${name}(${args.map(a => JSON.stringify(a)).join(',')})`) }
  read() { return this.ask<Seen>('read') }
  text() { return this.ask<string>('words') }
  names() { return this.ask<string[]>('names') }
  isWide() { return this.ask<boolean>('wide') }

  private async place(what: Find, field: boolean) {
    const wanted = typeof what === 'string' ? { name: what } : what
    type Spot = { hidden: boolean; menu: boolean; x: number; y: number; free: boolean; off: boolean; tag: string; name: string }
    let last: Spot | null = null, before = ''
    for (const end = performance.now() + 6000; performance.now() < end; await Bun.sleep(40)) {
      last = await this.ask<Spot | null>('find', wanted, field)
      const at = last && `${Math.round(last.x)} ${Math.round(last.y)}`
      // It has stopped moving, nothing lies over it, and it can be pressed.
      if (last && last.free && !last.off && at === before) return { ...last, wanted }
      before = at ?? ''
    }
    const { did, changes } = this.acts.at(-1) ?? {}
    throw new Error(`${last ? last.off ? 'Cannot be pressed' : 'Something lies over it' : 'Not on the screen'}: ${JSON.stringify(what)}. Before that: ${did}, ${JSON.stringify(changes)}. There is: ${(await this.names()).slice(0, 60).join(' | ')}`)
  }
  /** One step of a person. It is over when nothing on the page changes any more. `watch`: look on for so long instead. */
  private async act(did: string, how: () => Promise<void>, watch?: number, hidden = false) {
    await this.ask('begin')
    await how()
    if (watch) await Bun.sleep(watch); else for (const end = performance.now() + 5000; performance.now() < end && await this.ask<number>('quiet') < 350;) await Bun.sleep(30)
    await this.ready()
    const { log, moved } = await this.ask<{ log: Change[]; moved: string[] }>('end')
    const act: Act = { did, first_ms: log[0]?.ms ?? null, settled_ms: log.at(-1)?.ms ?? null, changes: log, moved, ...hidden && { hidden }, ...await this.isWide() && { wide: true as const } }
    this.acts.push(act)
    if (this.folder) act.shot = await this.shot(`${String(this.acts.length).padStart(2, '0')}-${did.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 50).replace(/-$/, '')}`)
    return act
  }
  async shot(name: string) {
    const path = `${this.folder}/${name}.png`
    mkdirSync(dirname(path), { recursive: true })
    await Bun.write(path, await this.view.screenshot())
    return path
  }
  async press(what: Find, watch?: number) {
    const { x, y, name, hidden, menu } = await this.place(what, false), act = await this.act(`Press ${name.slice(0, 50)}`, () => this.view.click(x, y), watch, hidden)
    // Else the next step would find something of the same name on the page beneath.
    if (menu && !(await this.read()).menus) throw new Error(`The menu has not opened: ${name}. The page has heard: ${(await this.ask<string[]>('heard')).join(', ')}. It has changed: ${JSON.stringify(act.changes)}`)
    return act
  }
  async fill(what: Find, text: string, watch?: number) {
    const { x, y, name, wanted, hidden } = await this.place(what, true)
    return this.act(`Type into ${name.slice(0, 40)}`, async () => { await this.view.click(x, y); await this.ask('empty', wanted); await this.view.type(text) }, watch, hidden)
  }
  /** A list of the system itself. */
  async choose(what: Find, option: string, watch?: number) {
    const { name, wanted, hidden } = await this.place(what, true)
    return this.act(`Choose ${option} in ${name.slice(0, 40)}`, () => this.ask('pick', wanted, option), watch, hidden)
  }
  /** Not for arrows: WebKit takes those as moves of the cursor, and the page never hears of them. */
  key(name: string, watch?: number) { return this.act(`Press the key ${name}`, () => this.view.press(name), watch) }
  /** Waits until words have left the page. */
  async gone(text: string, ms = 5000) {
    for (const end = performance.now() + ms; (await this.text()).includes(text); await Bun.sleep(50)) if (performance.now() > end) throw new Error(`Still there: ${text}`)
  }
  /** Waits for words on the page. */
  async sees(text: string | RegExp, ms = 8000) {
    for (const end = performance.now() + ms; ; await Bun.sleep(50)) {
      const now = await this.text()
      if (typeof text === 'string' ? now.toLowerCase().includes(text.toLowerCase()) : text.test(now)) return
      if (performance.now() > end) throw new Error(`Never seen: ${text}. There is: ${now.slice(0, 900)}`)
    }
  }
}
