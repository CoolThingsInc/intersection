// bun run dev: builds, serves the site next to the stand-in gateway, rebuilds on every change. With --public it is the public site.
import { watch } from 'node:fs'
import { join } from 'node:path'
import { config as own, publicConfig } from '../config'
import { build } from './build'
import { loadFacts } from './facts'
import { startGateway } from './gateway'

const config = process.argv.includes('--public') ? publicConfig : own
const port = Number(process.env.PORT ?? 18200)
const listeners = new Set<ReadableStreamDefaultController<string>>()
const report = async () => {
  const { problems, seconds } = await build(config, { examples: false, live: '/docs-live' }).catch(error => ({ problems: [String(error)], seconds: 0 }))
  for (const problem of problems) console.error(`FAIL  ${problem}`)
  console.log(`built in ${seconds.toFixed(2)} s`)
  for (const listener of listeners) listener.enqueue('data: built\n\n')
}
await report()

const { url } = startGateway({
  config, facts: await loadFacts(config), port, site: true, pace: 45,
  extra: request => new URL(request.url).pathname === '/docs-live'
    ? new Response(new ReadableStream<string>({ start(controller) { listeners.add(controller); request.signal.addEventListener('abort', () => listeners.delete(controller)) } }), { headers: { 'content-type': 'text/event-stream' } })
    : undefined,
})
console.log(`${url}${config.base}`)

let timer: Timer | undefined
for (const folder of [config.content, config.facts, join(config.console, 'src/styles'), join(import.meta.dir, '../client')])
  watch(folder, { recursive: true }, () => { clearTimeout(timer); timer = setTimeout(report, 50) })
