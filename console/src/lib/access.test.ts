import { expect, test } from 'bun:test'
import type { Access, AccessRule, Alias, ClosedNow, Connect, Format, Key, Model, OpenProvider, Person, RequestDetail } from '@/api/types'
import { answer } from '../../dev/api'
import { World } from '../../dev/world'
import { allowing, changeOf, isWider, modelsIn, modelsText, named, providersIn, providersLine, providersText } from './access'

const all = (...ids: string[]): OpenProvider[] => ids.map(id => ({ id, accounts: null }))
const rule = (providers: OpenProvider[] | null, models: string[] | null = null): AccessRule => ({ providers, models })
const places = [{ id: 'openai', name: 'OpenAI', accounts: ['work', 'spare'].map(id => ({ id, name: id === 'work' ? 'Work' : 'Spare', enabled: true, models: null })) }, { id: 'anthropic', name: 'Anthropic', accounts: [{ id: 'main', name: 'Main', enabled: true, models: null }] }]
const shown = (...rules: AccessRule[]) => providersText(providersIn(rules, places), places)

test('providers read as what is really open, whoever has narrowed them', () => {
  expect(shown(rule(null))).toBe('All')
  expect(shown(rule([]))).toBe('None')
  expect(shown(rule(all('anthropic', 'openai')))).toBe('OpenAI and Anthropic')
  // Of the owner, and of both.
  expect(shown(rule(null), rule([{ id: 'openai', accounts: ['work'] }]))).toBe('OpenAI (Work)')
  expect(shown(rule(all('openai', 'anthropic')), rule([{ id: 'openai', accounts: ['work'] }]))).toBe('OpenAI (Work)')
  expect(shown(rule([{ id: 'openai', accounts: ['work'] }]), rule([{ id: 'openai', accounts: ['spare'] }]))).toBe('None')
  // What was deleted opens nothing.
  expect(shown(rule([{ id: 'openai', accounts: ['gone'] }, ...all('mistral', 'anthropic')]))).toBe('Anthropic')
})
test('in one line the count of what does not fit is never lost', () => {
  const named = (...names: string[]) => providersLine(all(...names), names.map(name => ({ id: name, name })))
  expect(named('Anthropic', 'OpenAI', 'Plans')).toEqual(['Anthropic, OpenAI, and Plans'])
  expect(named('Anthropic', 'OpenAI', 'Plans', 'Google Gemini', 'OpenRouter', 'Office GPU')).toEqual(['Anthropic, OpenAI', ' and 4 more'])
  const long = 'A provider that somebody has named in full'
  expect([named(long, 'OpenAI'), named(long)]).toEqual([[long, ' and 1 more'], [long]])
  expect([providersLine(null), providersLine([])]).toEqual([['All'], ['None']])
})
const model = (id: string) => ({ id, base: id.split('/').at(-1)!, provider: id.split('/')[0], name: id.slice(id.indexOf('/') + 1) }) as Model
test('models read as somebody wrote them, or as the names that all rules let through', () => {
  const list = ['openai/gpt-6.3-astra', 'openai/gpt-6-luna', 'anthropic/claude-opus-5-6', 'anthropic/claude-sonnet-5-6'].map(model)
  const text = (...rules: AccessRule[]) => modelsText(modelsIn(rules, list, [{ name: 'fast', targets: [{ provider: 'openai', model: 'gpt-6-luna' }] }]))
  expect([text(rule(null)), text(rule(null, ['*opus*'])), text(rule(null), rule(null, ['*opus*']))]).toEqual(['All', '*opus*', '*opus*'])
  expect(text(rule(null, ['*astra', '*opus*']), rule(null, ['openai/*']))).toBe('gpt-6.3-astra')
  expect(text(rule(null, ['*opus*']), rule(null, ['openai/*']))).toBe('None')
  // A list for a provider that is closed opens nothing, one for tomorrow's model still says what it says.
  expect(text(rule(all('anthropic'), ['gpt-*']))).toBe('None')
  expect(text(rule(all('anthropic'), ['claude-next', 'mistral/large']))).toBe('claude-next')
  expect(text(rule(null, ['fast']), rule(null, ['openai/*']))).toBe('fast')
})
test('everything but some models reads like that, and what a mark closes is opened without opening or closing more', () => {
  const list = ['openai/gpt-6.3-astra', 'anthropic/claude-opus-5-6', 'anthropic/claude-sonnet-5-6'].map(model), text = (...rules: AccessRule[]) => modelsText(modelsIn(rules, list))
  expect([text(rule(null, ['!*opus*'])), text(rule(null, ['*claude*', '!*opus*'])), text(rule(null, ['!*opus*']), rule(null, ['anthropic/*'])), modelsText(modelsIn([rule(null, ['!x'])], []))]).toEqual(['All except *opus*', '*claude* except *opus*', 'claude-sonnet-5-6', 'All except x'])
  const now = (value: string): ClosedNow => ({ open: false, reason: 'model_blocked', value, list: 'models', whose: { kind: 'key', id: 'k', name: 'K' } }), opus = 'anthropic/claude-opus-5-6'
  const opened = (models: string[]) => [isWider(now(opus), rule(null, models)), allowing(now(opus), rule(null, models)).models]
  // Nothing left on the list is no list, and one that only closes opens the rest by itself.
  expect([[`!${opus}`], [`!${opus}`, '!gpt*'], ['*claude*', `!${opus}`], ['*haiku*', '!claude-opus-5-6'], ['*haiku*'], ['!*opus*', '!gpt*']].map(opened)).toEqual([[false, null], [false, ['!gpt*']], [false, ['*claude*']], [false, ['*haiku*', opus]], [false, ['*haiku*', opus]], [true, ['!gpt*']]])
})
test('changing one half of a rule keeps the other as it is in force', () => {
  const usual: AccessRule = { ...rule(all('openai'), ['gpt-*']), from_settings: true }
  expect(changeOf('person', usual, { providers: all('openai', 'anthropic') }, true)).toEqual({ access: rule(all('openai', 'anthropic'), ['gpt-*']) })
  expect(changeOf('person', usual, { models: null }, true)).toEqual({ access: rule(all('openai'), null) })
  // Everything, whatever the settings say. Where they say nothing it is no rule at all.
  expect(changeOf('person', rule(all('openai')), { providers: null }, true)).toEqual({ access: rule(null) })
  expect(changeOf('project', rule(all('openai')), { providers: null })).toEqual({ access: null })
  expect(changeOf('settings', rule(all('openai')), { models: [] })).toEqual({ member_access: rule(all('openai'), []) })
  expect(changeOf('key', rule(all('openai'), ['gpt-*']), { models: null })).toEqual({ models: null })
})

// The made-up gateway, asked as somebody.
function company() {
  const world = new World('team')
  world.busy = false
  return { world, as: (name: string) => async <T>(method: string, path: string, body?: object) => {
    world.sessions.push({ token: name, id: name, person: world.people.find(p => p.name.startsWith(name))!.id, browser: '', system: '', created: 0, seen: 0 })
    const got = (await answer(world, new Request(`http://localhost/api/${path}`, { method, headers: { cookie: `ix_session=${name}` }, body: body && JSON.stringify(body) })))!
    return { status: got.status, data: await got.json() as T & { error: { message: string } } }
  } }
}
const pathOf = { key: 'keys', person: 'people', project: 'projects' }
type Alice = ReturnType<ReturnType<typeof company>['as']>
const cardOf = async (alice: Alice, id: string) => (await alice<RequestDetail>('GET', `requests/${id}`)).data.error!
// Presses `Allow` once, as the card does.
async function allow(alice: Alice, id: string) {
  const { now } = await cardOf(alice, id)
  if (!now || now.open || now.whose.kind === 'settings') throw new Error('nothing to allow')
  const path = `${pathOf[now.whose.kind]}/${now.whose.id}`, held = (await alice<Key & Person>('GET', path)).data, was = now.whose.kind === 'key' ? held : held.access!
  const { status, data } = await alice<Key & Person>('PATCH', path, allowing(now, { providers: was.providers, models: was.models })), is = now.whose.kind === 'key' ? data : data.access!
  expect(status).toBe(200)
  return { now, was, is, then: (await cardOf(alice, id)).now }
}
const blocked = (world: World, key: string, model: string) => world.requests.find(r => r.key?.name === key && `${r.provider}/${r.model}` === model && /_blocked$/.test(r.reason ?? ''))!
test('allowing opens it in the very rule that closes it, and nothing else changes', async () => {
  const { world, as } = company(), alice = as('Alice')
  for (const [name, asked, kind, list] of [['Research notebooks', 'openai/gpt-6.3-astra', 'key', 'providers'], ['Chloe Martin', 'gemini/gemini-4-carbon', 'person', 'providers'], ['Chloe Martin', 'anthropic/claude-haiku-5-5', 'person', 'models'], ['Dina Weber', 'openrouter/moonshotai/kimi-k3.2-flash', 'settings', 'providers'],
    ['Alice Novak', 'anthropic/claude-opus-5-6', 'project', 'providers'], ['Ben Ortiz', 'anthropic/claude-haiku-5-5', 'project', 'models']] as const) {
    const r = blocked(world, name, asked), { now, whose, value } = await cardOf(alice, r.id)
    expect(now).toEqual({ open: false, reason: r.reason as 'provider_blocked', value: value!, whose: whose!, list })
    expect(whose!.kind).toBe(kind)
    if (kind === 'settings') continue
    const { was, is } = await allow(alice, r.id)
    expect(is.providers).toEqual(list === 'providers' ? [...was.providers!, { id: r.provider!, accounts: null }] : was.providers)
    expect(is.models).toEqual(list === 'models' ? [...was.models!, asked] : was.models)
  }
})
test('the card follows each access rule that still blocks the model', async () => {
  const { world, as } = company(), alice = as('Alice'), key = world.keys.find(k => k.name === 'Support bot production')!, openai = world.provider('openai')
  const steps = async (model: string, rules: { key?: AccessRule; project?: AccessRule }) => {
    Object.assign(key, rules.key ?? rule(null)); world.project('support-bot').access = rules.project ?? null
    const r = world.attempt(key, model), out: string[] = [r.reason!]
    for (let i = 0; i < 5; i++) {
      const { now, then } = await allow(alice, r.id)
      out.push(`${now.whose.kind} ${now.list} ${now.value}`)
      if (then?.open) break
    }
    return [...out, world.attempt(key, model).reason ?? 'passes']
  }
  expect(await steps('openai/gpt-6.3-astra', { key: rule(null, ['*luna']) })).toEqual(['model_blocked', 'key models openai/gpt-6.3-astra', 'passes'])
  // The models of the key have nothing at that provider, and that comes before what the project may not.
  expect(await steps('anthropic/claude-opus-5-6', { key: rule(null, ['openai/*']), project: rule(all('openai')) })).toEqual(['provider_blocked', 'key models anthropic', 'project providers anthropic', 'passes'])
  // Each rule has an account of its own, so none is left.
  world.addAccount(openai, { name: 'Spare', secret: 'sk-made-up', weight: 1 })
  const [first, spare] = openai.accounts.map(a => a.id), only = (id: string) => rule([{ id: 'openai', accounts: [id] }])
  expect(await steps('openai/gpt-6.3-astra', { key: only(first), project: only(spare) })).toEqual(['provider_blocked', 'project providers openai', 'passes'])
  // The one it names is off, and the other works for everybody else.
  openai.accounts[0].enabled = false
  expect(await steps('openai/gpt-6.3-astra', { key: only(first) })).toEqual(['provider_blocked', 'key providers openai', 'passes'])
  openai.accounts[1].enabled = false
  Object.assign(key, only(first))
  expect(world.attempt(key, 'openai/gpt-6.3-astra').reason).toBe('provider_not_configured')
})
test('only what the gateway lets the key use is offered for connecting', async () => {
  const { world, as } = company(), alice = as('Alice'), key = world.keys.find(k => k.name === 'Support bot production')!
  const offered = async (rules: AccessRule, format?: Format) => {
    Object.assign(key, rules)
    const { data: line } = await alice<Connect>('POST', `keys/${key.id}/connect`), { data: told } = await alice<Access>('GET', `keys/${key.id}/connect/${line.id}`)
    const { models, aliases } = named(told.models, (await alice<Model[]>('GET', 'models')).data, (await alice<Alias[]>('GET', 'aliases')).data, format)
    return [models.map(m => m.id), aliases.map(a => a.name)]
  }
  // An account that serves only some models.
  world.provider('openai').accounts[0].models = ['*luna']
  expect(await offered(rule(all('openai')), 'chat')).toEqual([['openai/gpt-6-luna'], ['fast']])
  // A key with nothing but an alias gets the alias and not what is behind it.
  const alias = world.aliases[0], lead = alias.targets[0]
  expect(await offered(rule(null, [alias.name]))).toEqual([[], [alias.name]])
  expect(world.attempt(key, `${lead.provider}/${lead.model}`).reason).toBe('model_blocked')
})
test('a key may name more than its owner has, and gets no more than that', async () => {
  const { world, as } = company(), dina = as('Dina'), key = world.keys.find(k => k.name === 'Dina Weber')!
  const { status, data } = await dina<Key>('PATCH', `keys/${key.id}`, { providers: all('openai', 'openrouter') })
  expect([status, data.providers, providersText(providersIn([data, data.owner_access!]))]).toEqual([200, all('openai', 'openrouter'), 'openai'])
  expect(world.attempt(key, 'openrouter/moonshotai/kimi-k3.2-flash').error!.whose!.kind).toBe('settings')
  // Members see only what is open to them, and without keys of their own they change no rule.
  const seen = (await dina<Model[]>('GET', 'models')).data
  expect([...new Set(seen.map(m => m.provider))]).toEqual(['anthropic', 'openai', 'plans', 'gemini'])
  world.settings.own_keys = false
  expect((await dina('PATCH', `keys/${key.id}`, { providers: null })).status).toBe(403)
  const wrong = await as('Alice')('PATCH', `keys/${key.id}`, { providers: [{ id: 'openai', accounts: [] }] })
  expect([wrong.status, wrong.data.error.message]).toEqual([400, 'providers[0].accounts: name an account, or leave the provider out.'])
})
