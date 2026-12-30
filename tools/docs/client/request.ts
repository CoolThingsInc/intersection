// Sends the request shown in a sample to the installation that serves this site and shows the answer as it comes.
// A request to a model goes with the reader's key, a call of the management API under the reader's own sign-in.
import { codeText } from './copy'
import { WORDS } from './say'
import { openValues, values } from './values'

declare const LANGUAGE: string
declare const HOME: string
declare const PLACES: { requests: string; start: string }
declare const HEADERS: { request: string; reason: string }

const running = new WeakMap<Element, AbortController>()

export async function send(block: HTMLElement) {
  const button = block.querySelector<HTMLButtonElement>('[data-send]')!
  if (running.has(block)) return running.get(block)!.abort()
  const call = 'call' in block.dataset
  if (!call && !values().key) return openValues(block.querySelector<HTMLElement>('.value[data-value=key]')!)

  const state = block.querySelector<HTMLElement>('.run-state')!
  const answer = block.querySelector<HTMLElement>('.run-answer')!
  const code = block.querySelector('code')!
  const [head = '', ...rest] = (call ? code.innerText : codeText(code)).split('\n\n')
  const [first = '', ...lines] = head.trim().split('\n')
  const [method = 'GET', place = ''] = first.split(' ')
  const { pathname, search } = new URL(place, location.origin)
  const headers = new Headers(lines.map(line => [line.split(':', 1)[0]!, line.slice(line.indexOf(':') + 1).trim()]))
  const body = rest.join('\n\n').trim() || undefined
  if (call && body) try { JSON.parse(body) } catch (error) { return state.replaceChildren(put(WORDS.badBody, { error: (error as Error).message })) }
  // The first press asks, the second one sends.
  if (call && method !== 'GET' && !('sure' in block.dataset)) {
    block.dataset.sure = ''
    button.textContent = put(WORDS.confirmed, { method })
    return state.replaceChildren(WORDS.confirm)
  }
  delete block.dataset.sure
  const control = new AbortController()
  running.set(block, control)
  button.textContent = WORDS.stop
  state.replaceChildren(WORDS.sending)
  answer.replaceChildren()
  answer.hidden = true
  const started = performance.now()
  let request: Node[] = []
  try {
    const reply = await fetch(pathname + search, { method, headers, body, signal: control.signal })
    const id = reply.headers.get(HEADERS.request)
    if (id) request = [new Text(' · '), link(PLACES.requests + id, id)]
    if (!reply.ok) {
      const problem = await reply.json().catch(() => undefined)
      const code = reply.headers.get(HEADERS.reason)
      state.replaceChildren(put(WORDS.answered, { status: reply.status }), ...request)
      answer.append(paragraph(...linked(String(problem?.error?.message ?? reply.statusText))))
      if (code) answer.append(paragraph(link(`${HOME}/errors/${code}`, WORDS.refused)))
      answer.hidden = false
      return
    }
    if (call) {
      const text = await reply.text()
      state.replaceChildren(put(WORDS.finishedCall, { status: reply.status, time: seconds(performance.now() - started) }))
      if (!text) return
      const box = document.createElement('pre')
      box.tabIndex = 0
      box.textContent = reply.headers.get('content-type')?.includes('json') ? JSON.stringify(JSON.parse(text), null, 2) : text
      answer.append(box)
      answer.hidden = false
      return
    }
    const text = paragraph()
    let wait = 0
    let end = false
    for await (const event of events(reply)) {
      const piece = event.delta?.text ?? (event.type === 'response.output_text.delta' ? event.delta : event.choices?.[0]?.delta?.content)
      end ||= event.type === 'message_stop' || event.type === 'response.completed' || !!event.choices?.[0]?.finish_reason
      if (typeof piece !== 'string') continue
      if (!wait) {
        wait = performance.now() - started
        answer.append(text)
        answer.hidden = false
      }
      text.append(piece)
      state.replaceChildren(put(WORDS.firstWord, { first: seconds(wait) }), ...request)
    }
    state.replaceChildren(end ? put(WORDS.finished, { time: seconds(performance.now() - started), first: seconds(wait) }) : WORDS.broken, ...request)
  } catch (error) {
    state.replaceChildren(control.signal.aborted ? WORDS.stopped : put(WORDS.silent, { error: (error as Error).message }), ...request)
  } finally {
    running.delete(block)
    button.textContent = WORDS.send
  }
}

let name: string | undefined
/** Whoever is signed in to the console may edit the calls of the reference and send them. The rest see where to sign in. */
export async function offer() {
  const calls = [...document.querySelectorAll<HTMLElement>('[data-call]')]
  if (!calls.length) return
  name ??= (await fetch('/api/session').then(answer => answer.json()).catch(() => undefined))?.me?.name
  const line = document.querySelector('.sign-in') ?? document.createElement('p')
  line.className = 'sign-in'
  line.replaceChildren(name ? put(WORDS.signedIn, { name }) : link(PLACES.start, WORDS.signIn))
  document.querySelector('.block-api')!.prepend(line)
  if (!name) return
  for (const call of calls) {
    const code = call.querySelector('code')!
    code.contentEditable = 'plaintext-only'
    code.spellcheck = false
    call.querySelector<HTMLElement>('.run')!.hidden = false
  }
}
// Back from the console, where the reader has probably signed in.
document.addEventListener('visibilitychange', () => { if (!document.hidden && !name) offer() })

/** Server-sent events of all three languages: Messages, Responses, Chat Completions. */
async function* events(reply: Response) {
  const reader = reply.body!.pipeThrough(new TextDecoderStream()).getReader()
  let rest = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return
    const parts = (rest + value).split(/\r?\n\r?\n/)
    rest = parts.pop()!
    for (const part of parts) {
      const data = part.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('\n')
      if (data && data !== '[DONE]') yield JSON.parse(data)
    }
  }
}

const put = (phrase: string, values: Record<string, string | number>) => phrase.replace(/\{(\w+)\}/g, (whole, name) => String(values[name] ?? whole))
const seconds = (time: number) => time < 1000 ? put(WORDS.milliseconds, { number: Math.round(time) }) : put(WORDS.seconds, { number: (time / 1000).toLocaleString(LANGUAGE, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })

/** A refusal ends with an address where it can be fixed. */
const linked = (text: string) => text.split(/(https?:\S+)/).map((part, place) => place % 2 ? link(part, part) : part)

function link(href: string, text: string) {
  const element = document.createElement('a')
  element.href = href
  element.textContent = text
  return element
}

function paragraph(...content: (string | Node)[]) {
  const element = document.createElement('p')
  element.append(...content)
  return element
}
