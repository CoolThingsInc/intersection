import { values } from './values'

/** The sample with the reader's full secret, although the screen shows only its ends, and without the notes beside it. */
export function codeText(code: Element) {
  const { key } = values()
  const copy = code.cloneNode(true) as Element
  for (const note of copy.querySelectorAll('small')) note.remove()
  if (key) for (const element of copy.querySelectorAll('.value[data-value=key]')) element.textContent = key
  return copy.textContent!
}

export const copyCode = (button: HTMLElement) => copyText(button, codeText(button.closest('.code')!.querySelector('code')!))

export async function copyText(button: HTMLElement, text: string | Promise<string>) {
  // Safari allows a copy only inside the click itself, so the text goes in as a promise.
  const item = new ClipboardItem({ 'text/plain': Promise.resolve(text).then(text => new Blob([text], { type: 'text/plain' })) })
  const done = await navigator.clipboard.write([item]).then(() => true, () => false)
  button.dataset.done = String(done)
  setTimeout(() => delete button.dataset.done, 1500)
}

/** Copying by selection must give a working sample too. */
export function keepSecretInSelection(event: ClipboardEvent) {
  const { key } = values()
  const text = String(getSelection())
  const shown = key && document.querySelector('.value[data-value=key]')?.textContent
  if (!shown || shown === key || !text.includes(shown)) return
  event.clipboardData!.setData('text/plain', text.replaceAll(shown, key))
  event.preventDefault()
}
