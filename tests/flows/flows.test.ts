// Everything that people come to the console for, in a real browser against a real gateway, on a computer and on a phone.
// `FLOWS=FOLDER` also writes down what each step has changed, with pictures.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync } from 'node:fs'
import { flows } from './flows'
import type { Screen } from './screen'
import { Stand } from './stand'

/** What has a place of its own at the bottom of a phone. */
const atHand = ['Overview', 'Requests', 'Usage', 'Keys']
const sizes = { computer: { width: 1365, height: 768 }, phone: { width: 390, height: 844 } }
for (const [name, size] of Object.entries(sizes)) describe(name, () => {
  const folder = process.env.FLOWS && `${process.env.FLOWS}/${name}`
  let at: Stand, screen: Screen
  beforeAll(async () => { at = await Stand.start(); screen = await at.open(size) }, 60_000)
  afterAll(() => { screen?.close(); return at?.stop() })
  // In this order: some go on where another has ended.
  for (const [id, flow] of Object.entries(flows)) test(flow.title, async () => {
    await flow.before?.(at)
    await screen.begin(at.plain.url, folder && `${folder}/${id}`)
    const go = async (page: string) => {
      if (screen.compact && !atHand.includes(page)) await screen.press('More')
      return screen.press(page)
    }
    await flow.does(screen, go, at)
    await screen.sees(flow.sees)
    const steps = screen.acts.length, { acts } = screen
    if (folder) {
      mkdirSync(folder, { recursive: true })
      await Bun.write(`${folder}/${id}.json`, JSON.stringify({ id, title: flow.title, product: 'intersection', steps, end: await screen.shot('99-end'), acts }, null, 1))
    }
    await flow.holds?.(at)
    expect(acts.filter(a => a.wide).map(a => a.did)).toEqual([])
    // Whoever presses something sees that something has happened.
    expect(acts.filter(a => a.did.startsWith('Press ') && !a.changes.some(({ ms: _, focus: __, ...seen }) => Object.keys(seen).length)).map(a => a.did)).toEqual([])
    if (flow.most) expect(steps).toBeLessThanOrEqual(flow.most + (screen.compact ? 1 : 0))
  }, 60_000)
})
