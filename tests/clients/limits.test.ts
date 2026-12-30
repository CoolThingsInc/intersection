// Limits on some models and for each person, through a gateway as it runs on a server and with its journal on disk.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import type { Key, Project } from '../../console/src/api/types'
import { Plain } from './plain'

const asked: string[] = []
let gateway: Plain
// 1000 tokens in and 100 out, whatever is asked: a thousandth of a cent decides nothing here, so the owner's own prices make it a dollar.
const maker = Bun.serve({
  port: 0, hostname: '127.0.0.1',
  async fetch(req) {
    if (req.method === 'GET') return Response.json({ data: ['big', 'small'].map(id => ({ id, object: 'model' })) })
    const { model } = await req.json()
    asked.push(model)
    return Response.json({ id: 'c', object: 'chat.completion', created: 1, model, choices: [{ index: 0, message: { role: 'assistant', content: 'pong' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1000, completion_tokens: 0, total_tokens: 1000 } })
  },
})
const usd = 1e9, messages = [{ role: 'user', content: 'Hi' }]
const ask = (model: string, headers: Record<string, string> = {}) => gateway.send('/v1/chat/completions', { model, messages }, headers)
const refusal = async (r: Response) => [r.status, ((await r.json()) as { error: { message: string } }).error.message.split(' It works')[0].split(' They work')[0]]
let key = ''
beforeAll(async () => {
  gateway = await Plain.start({})
  await gateway.api('POST', '/providers', { name: 'Local', address: `http://127.0.0.1:${maker.port}`, formats: ['chat'], prices: '', account: { name: 'Main', secret: 'sk-1' } })
  for (const model of ['big', 'small']) await gateway.api('PUT', `/prices/local/${model}`, { input_nusd: 1000 * usd, output_nusd: 0, cache_read_nusd: null, cache_write_nusd: null })
  await gateway.api('PUT', '/aliases/fast', { targets: [{ provider: 'local', model: 'big' }, { provider: 'local', model: 'small' }] })
  key = (await gateway.api<{ items: Key[] }>('GET', '/keys')).items[0].id
  for (const end = performance.now() + 15_000; (await gateway.send('/v1/chat/completions', { model: 'local/small', messages })).status !== 200; await Bun.sleep(100)) if (performance.now() > end) throw new Error('It never became ready')
}, 60_000)
afterAll(async () => { await gateway.stop(); await maker.stop(true) })

test('a model that has used up its limit is refused, an alias goes on to the next, and the rest works', async () => {
  await gateway.api('PATCH', `/keys/${key}`, { limits: [{ unit: 'nusd', amount: 100 * usd, period: 'month' }, { unit: 'nusd', amount: 50 * usd, period: 'day' }, { unit: 'nusd', amount: 2 * usd, period: 'day', only: '*big*' }] })
  asked.length = 0
  for (const _ of [1, 2, 3]) expect((await ask('fast')).status).toBe(200)
  expect(asked).toEqual(['big', 'big', 'small'])
  expect(await refusal(await ask('local/big'))).toEqual([402, 'Test used $2 of $2 on *big* today.'])
  expect((await ask('local/small')).status).toBe(200)
  // What the console shows, once it is written down.
  await Bun.sleep(1500)
  const { limits } = await gateway.api<Key>('GET', `/keys/${key}`)
  expect(limits.map(l => [l.period, l.only, l.used / usd >= 5 ? 'all' : l.used / usd])).toEqual([['day', null, 'all'], ['month', null, 'all'], ['day', '*big*', 2]])
  await gateway.api('PATCH', `/keys/${key}`, { limits: [] })
  expect((await ask('local/big')).status).toBe(200)
})

test('one person has a part of a project, and the project goes on with its own key', async () => {
  const { me } = await gateway.api<{ me: { id: string } }>('GET', '/state')
  const project = await gateway.api<Project>('POST', '/projects', { name: 'Pilot' })
  const limits = [{ unit: 'nusd', amount: 4 * usd, period: 'month' }, { unit: 'nusd', period: 'month', each: 'equal' }]
  expect(gateway.api('PATCH', `/projects/${project.id}`, { limits })).rejects.toThrow('Equal parts need a list of people')
  const guest = await gateway.api<Key>('POST', '/keys', { name: 'Bot', owner: { kind: 'project', id: project.id } })
  await gateway.api('PATCH', `/projects/${project.id}`, { members: [me.id], limits: [limits[0], { unit: 'nusd', amount: 2 * usd, period: 'month', each: 'amount' }] })
  const inside = { 'x-ix-project': project.id }
  expect([(await ask('local/small', inside)).status, (await ask('local/small', inside)).status]).toEqual([200, 200])
  expect(await refusal(await ask('local/small', inside))).toEqual([402, 'Your part of Pilot is used up: $2 of $2 this month.'])
  expect((await ask('local/small')).status).toBe(200)
  const { secret } = await gateway.api<{ secret: string }>('POST', `/keys/${guest.id}/devices`, { name: 'server' })
  expect((await ask('local/small', { authorization: `Bearer ${secret}` })).status).toBe(200)
  // Equal parts: one person, so all of it.
  await gateway.api('PATCH', `/projects/${project.id}`, { limits })
  await Bun.sleep(1500)
  const now = await gateway.api<Project>('GET', `/projects/${project.id}`)
  expect(now.limits.map(l => [l.each, l.amount / usd, l.used / usd])).toEqual([[null, 4, 3], ['equal', 4, 2]])
})
