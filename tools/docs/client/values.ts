// The reader's own address, project and key inside every sample.
// Nothing leaves the browser. The key lives as long as the tab does.
import { WORDS } from './say'

declare const PUBLIC: boolean
declare const WRITTEN: string
declare const PLACES: { keys: string }

type Name = 'address' | 'project' | 'key' | 'message'
const names: Name[] = [...PUBLIC ? ['address' as const] : [], 'key', 'project', 'message']
const hints: Partial<Record<Name, string>> = { address: 'https://', key: 'sk-ix-…', project: 'support' }
const store = (name: Name) => name === 'key' || name === 'message' ? sessionStorage : localStorage

export const values = () => Object.fromEntries(names.map(name => [name, store(name)[`ix.${name}`] as string | undefined])) as Partial<Record<Name, string>>
/** The installation itself serves these pages and so knows its address. A public site has to be told. */
export const address = () => PUBLIC ? values().address ?? WRITTEN : location.origin

/** A proxy and a certificate need a real name, and whoever sets them up may still be at localhost:8080. Then the example stays. */
const host = () => /^[^:]+\.[a-z][^.:]*$/i.exec(new URL(address()).host)?.[0]

const written = new WeakMap<Element, string>()

export function applyValues(root: ParentNode) {
  const own = values()
  for (const element of root.querySelectorAll<HTMLElement>('[data-value]')) {
    if (!written.has(element)) written.set(element, element.textContent!)
    const name = element.dataset.value as Name | 'host' | 'public'
    const value = name === 'host' ? host() : name === 'public' ? host() && address() : name === 'address' ? address() : name === 'message' ? own.message && JSON.stringify(own.message).slice(1, -1) : own[name]
    // The screen may be shared, so it gets only the ends of a key.
    element.textContent = (name === 'key' && value && value.length > 16 ? `${value.slice(0, 6)}…${value.slice(-4)}` : value) || written.get(element)!
  }
  if (PUBLIC) for (const link of root.querySelectorAll<HTMLAnchorElement>('[data-place]')) {
    if (own.address) link.href = own.address + link.dataset.place
    else link.removeAttribute('href')
  }
}

let panel: HTMLFormElement | undefined

function create() {
  const form = document.createElement('form')
  form.id = 'values'
  form.popover = 'auto'
  form.innerHTML = names.map(name => `<label${name === 'message' ? ' class="message"' : ''}>${WORDS[name]}<input name="${name}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${hints[name] ?? ''}"></label>`).join('')
    + `<p>${WORDS.hint}</p><div class="actions"><a class="quiet">${WORDS.makeKey}</a><button class="button ghost" type="reset">${WORDS.reset}</button><button class="button primary" type="submit">${WORDS.done}</button></div>`
  form.setAttribute('aria-label', names.slice(0, -1).map(name => WORDS[name]).join(', '))
  form.addEventListener('input', event => {
    const { name, value } = event.target as HTMLInputElement
    keep(name as Name, name === 'message' ? value : name === 'address' ? origin(value) : value.trim())
    applyValues(document)
    lead(form)
  })
  form.addEventListener('reset', () => {
    for (const name of names) keep(name, '')
    applyValues(document)
    lead(form)
  })
  form.addEventListener('submit', event => { event.preventDefault(); form.hidePopover() })
  document.body.append(form)
  return form
}

const keep = (name: Name, value: string) => value ? store(name)[`ix.${name}`] = value : store(name).removeItem(`ix.${name}`)
/** People paste an address with a path or without https://. */
const origin = (text: string) => { try { return new URL(/^\w+:\/\//.test(text.trim()) ? text.trim() : `https://${text.trim()}`).origin } catch { return '' } }
/** Without an address there is no console to lead to. */
function lead(form: HTMLElement) {
  const link = form.querySelector('a')!
  link.hidden = PUBLIC && !values().address
  link.href = address() + PLACES.keys
}

/** Opens next to what was pressed, with the cursor in the pressed value. */
export function openValues(source: HTMLElement, value: string = names[0]!) {
  // Whichever part of the address was pressed, the reader enters all of it.
  const name = value === 'host' || value === 'public' ? 'address' : value
  const form = panel ??= create()
  const own = values()
  form.classList.toggle('with-message', name === 'message')
  for (const field of names) (form.elements.namedItem(field) as HTMLInputElement).value = own[field] ?? ''
  const message = form.elements.namedItem('message') as HTMLInputElement
  if (name === 'message' && !message.value) message.value = JSON.parse(`"${source.textContent}"`)
  lead(form)
  form.showPopover({ source })
  const field = form.elements.namedItem(name) as HTMLInputElement
  field.focus()
  field.select()
}
