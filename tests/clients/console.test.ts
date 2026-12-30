// What the console does against ix dev, not the console's own copy of the rules.
import { expect, test } from 'bun:test'
import type { ClosedNow, Key, Project, RequestDetail } from '../../console/src/api/types'
import { allowing, isWider } from '../../console/src/lib/access'
import { Product } from './product'

test('A project that pays alone leaves the person alone, and its end stops everybody who works for it', async () => {
  const product = await Product.start()
  try {
    const limits = [{ unit: 'nusd' as const, amount: 1e12, period: 'day' as const }]
    await product.api('POST', '/projects', { name: 'Pilot', id: 'pilot' })
    await product.api('PATCH', '/projects/pilot', { limits, pays_alone: true })
    const mine = await product.newKey({ limits }), theirs = await product.newKey({ owner: { kind: 'project', id: 'pilot' } })
    const secrets = { [mine]: await product.secret(mine), [theirs]: await product.secret(theirs) }
    const send = async (key: string, project?: string) => {
      const reply = await fetch(`${product.url}/v1/chat/completions`, {
        method: 'POST', headers: { authorization: `Bearer ${secrets[key]}`, 'content-type': 'application/json', ...project && { 'x-ix-project': project } },
        body: JSON.stringify({ model: 'openai/gpt-5.5', messages: [{ role: 'user', content: 'Hello' }] }),
      })
      const row = await product.request(reply.headers.get('x-ix-request-id')!)
      return { ...await product.api<RequestDetail>('GET', `/requests/${row.id}`), said: await reply.text() }
    }
    const now = async () => [(await product.api<Key>('GET', `/keys/${mine}`)).limits[0].used, (await product.api<Project>('GET', '/projects/pilot')).limits[0].used]
    // Sums reach the disk within a second. What must stay as it was is compared together with what must come.
    const used = async (...wanted: number[]) => {
      for (const until = performance.now() + 5000; ; await Bun.sleep(50)) { const seen = await now(); if (Bun.deepEquals(seen, wanted) || performance.now() > until) return expect(seen).toEqual(wanted) }
    }
    const first = await send(mine, 'pilot'), cost = first.cost_nusd!
    expect([first.http_status, first.pays_alone, cost > 0]).toEqual([200, true, true])
    await used(0, cost)
    const own = await send(mine)
    expect([own.http_status, own.pays_alone]).toEqual([200, false])
    await used(own.cost_nusd!, cost)
    // From here on both pay. What was paid stays where it is.
    await product.api('PATCH', '/projects/pilot', { pays_alone: false })
    const both = await send(mine, 'pilot')
    await used(own.cost_nusd! + both.cost_nusd!, cost + both.cost_nusd!)

    const end = (at: number | null) => product.api('PATCH', '/projects/pilot', { expires_at: at && new Date(at).toISOString() })
    await end(Date.now() - 1000)
    for (const key of [mine, theirs]) {
      const refused = await send(key, 'pilot')
      expect([refused.http_status, refused.reason, refused.project?.id]).toEqual([403, 'project_expired', 'pilot'])
      expect(refused.said).toContain('Project Pilot ended ')
    }
    expect((await send(mine)).http_status).toBe(200)
    expect((await product.key(theirs)).state).toBe('project_expired')
    await end(Date.now() + 86_400_000)
    expect([(await send(mine, 'pilot')).http_status, (await send(theirs)).http_status]).toEqual([200, 200])
  } finally { await product.stop() }
}, 120_000)

test('Allow opens exactly the requested model; an unpriced request can still fail', async () => {
  const product = await Product.start()
  try {
    const key = await product.newKey({ models: ['*mini'], limits: [{ unit: 'nusd', amount: 1e12, period: 'day' }] })
    const secret = await product.secret(key)
    const send = async (model: string) => {
      const reply = await fetch(`${product.url}/v1/chat/completions`, {
        method: 'POST', headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Hello' }] }),
      })
      await reply.body?.cancel()
      return product.request(reply.headers.get('x-ix-request-id')!)
    }
    const card = (id: string) => product.api<RequestDetail>('GET', `/requests/${id}`)
    for (const model of ['openai/gpt-5.5', 'openai/brand-new']) {
      const denied = await send(model)
      expect(denied.reason).toBe('model_blocked')
      const now = (await card(denied.id)).error?.now
      if (!now || now.open) throw new Error('The card did not offer to open the model')
      expect(now.whose).toMatchObject({ kind: 'key', id: key })
      const held = await product.api<Key>('GET', `/keys/${key}`)
      const saved = await product.api<Key>('PATCH', `/keys/${key}`, allowing(now, held))
      expect(saved.models).toEqual([...held.models!, model])
      expect((await card(denied.id)).error?.now).toEqual({ open: true })
      const again = await send(model)
      expect([again.http_status, again.reason]).toEqual(model === 'openai/gpt-5.5' ? [200, null] : [403, 'model_unpriced'])
    }

    // Everything but two. Whatever closes only this model goes from the list, and a wider pattern is left to a person.
    await product.api('PATCH', `/keys/${key}`, { models: ['!openai/gpt-5.5', '!*haiku*'] })
    const blocked = async (model: string) => {
      const row = await send(model), { error } = await card(row.id)
      expect(row.reason).toBe('model_blocked')
      return error!.now as ClosedNow
    }
    const exact = await blocked('openai/gpt-5.5'), wide = await blocked('anthropic/claude-haiku-5-5'), rule = await product.api<Key>('GET', `/keys/${key}`)
    expect([isWider(exact, rule), isWider(wide, rule)]).toEqual([false, true])
    expect((await product.api<Key>('PATCH', `/keys/${key}`, allowing(exact, rule))).models).toEqual(['!*haiku*'])
    expect([(await send('openai/gpt-5.5')).http_status, (await send('anthropic/claude-opus-5-6')).http_status, (await send('anthropic/claude-haiku-5-5')).http_status]).toEqual([200, 200, 403])
  } finally { await product.stop() }
}, 120_000)
