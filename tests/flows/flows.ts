// What people come to the console for, step by step. `most`: how many steps the same takes in Bifrost 2.9.2, counted from its
// first page to a result that really works. Here it may never take more. On a phone its
// menu has to be opened first and closed again, so there one more is still fewer than there.
import type { Project, Provider, Settings } from '../../console/src/api/types'
import type { Screen } from './screen'
import { RIGHT, type Stand } from './stand'

export type Flow = {
  title: string
  most?: number
  /** What has to be there already. */
  before?: (at: Stand) => Promise<unknown>
  does: (s: Screen, go: (page: string) => Promise<unknown>, at: Stand) => Promise<unknown>
  /** What the person sees in the end. */
  sees: string | RegExp
  /** What is true then, whatever the page says. */
  holds?: (at: Stand) => Promise<unknown>
}
const x = (name: string) => ({ name, exact: true })
/** On a phone there is no head of a table to press. */
const sort = async (s: Screen, column: string, words: string) => { if (s.compact) { await s.press('Filter'); await s.choose('Sort', words); await s.key('Escape') } else await s.press(x(column)) }
const must = (right: boolean, what: string) => { if (!right) throw new Error(what) }
const providerOf = async (at: Stand, name: string) => {
  const p = (await at.plain.api<Provider[]>('GET', '/providers')).find(p => p.name === name)
  must(!!p, `There is no provider ${name}`)
  return p!
}
/** What a program gets that uses this key. */
const answers = async (at: Stand, name: string, model = 'gpt-5.5') => (await at.ask(await at.secret(name), model)).status
const works = async (at: Stand, name: string, model?: string, status = 200) => { const got = await answers(at, name, model); must(got === status, `${name} gets ${got} for ${model ?? 'gpt-5.5'}, not ${status}`) }
const limitOf = async (at: Stand, name: string, unit: string, amount: number) => { const { limits } = await at.key(name); must(limits.some(l => l.unit === unit && l.amount === amount), `${name} has ${JSON.stringify(limits)}`) }

export const flows: Record<string, Flow> = {
  'wrong-provider-key': {
    title: 'Give a provider a wrong key', most: 8, sees: 'does not accept this key',
    does: async (s, go, at) => {
      await go('Providers'); await s.press('Add provider'); await s.fill('Provider or its address', at.address); await s.press('Use this address')
      await s.fill('Name', 'Mistake'); await s.fill('API key', 'sk-wrong'); await s.press(x('Check'))
    },
    holds: async at => must(!(await at.plain.api<Provider[]>('GET', '/providers')).some(p => p.name === 'Mistake'), 'It is saved all the same'),
  },
  'connect-own-server': {
    title: 'Connect a server of your own', most: 14, sees: /Office GPU[^]*Works/,
    does: async (s, go, at) => {
      await go('Providers'); await s.press('Add provider'); await s.fill('Provider or its address', at.address); await s.press('Use this address')
      await s.fill('Name', 'Office GPU'); await s.fill('API key', RIGHT); await s.press(x('Check')); await s.press('Add Office GPU')
    },
    holds: async at => { const p = await providerOf(at, 'Office GPU'); await works(at, 'support-bot', `${p.id}/gpt-5.5`) },
  },
  'second-provider-key': {
    title: 'Add a second key of a provider', most: 7, sees: /Reserve[^]*of requests/,
    does: async (s, go) => { await go('Providers'); await s.press('Acme AI'); await s.press('Add account'); await s.fill('Name', 'Reserve'); await s.fill('API key', RIGHT); await s.press(x('Add')) },
    holds: async at => must((await providerOf(at, 'Acme AI')).accounts.length === 2, 'There is no second account'),
  },
  'replace-provider-key': {
    title: 'Replace the key of a provider', most: 7, sees: 'Main of Acme AI has its new key',
    does: async (s, go) => { await go('Providers'); await s.press('Acme AI'); await s.press('Actions for Main'); await s.press('Change'); await s.fill('New key', RIGHT); await s.press(x('Save')) },
    holds: at => works(at, 'support-bot'),
  },
  'turn-provider-off': {
    title: 'Switch a provider off', most: 4, sees: 'Nothing is sent to Acme AI any more',
    does: async (s, go) => { await go('Providers'); await s.press('Use Acme AI') },
    holds: async at => { must(!(await providerOf(at, 'Acme AI')).enabled, 'It is still on'); must(await answers(at, 'support-bot', 'acme-ai/gpt-5.5') !== 200, 'It still answers') },
  },
  'turn-provider-on': {
    title: 'Switch it on again', most: 4, sees: /Acme AI[^]*Works/,
    does: async (s, go) => { await go('Providers'); await s.press('Use Acme AI') },
    holds: at => works(at, 'support-bot', 'acme-ai/gpt-5.5'),
  },
  'find-model': {
    title: 'Find a model and what it costs', most: 4, sees: /claude-opus-5-6[^]*\$\d/,
    does: async (s, go) => { await go('Providers'); await s.press(x('Models')); await s.fill('Model, maker or provider', 'opus-5-6') },
  },
  'set-price': {
    title: 'Set a price of your own for a model', most: 13, sees: /has a price/,
    does: async (s, go) => {
      await go('Providers'); await s.press(x('Models')); await s.press('gpt-6.3'); await s.press('Actions for acme-ai/gpt-6.3'); await s.press('Set a price')
      await s.fill('Input', '2'); await s.fill('Output', '8'); await s.press(x('Save'))
    },
    holds: async at => { const m = (await at.plain.api<{ id: string; price?: { input_nusd: number } }[]>('GET', '/models')).find(m => m.id === 'acme-ai/gpt-6.3'); must(m?.price?.input_nusd === 2e9, `It costs ${JSON.stringify(m?.price)}`) },
  },
  reserve: {
    title: 'Another model answers when one cannot', most: 8, sees: 'When claude-opus-5-6 cannot answer, acme-ai/claude-haiku-5-5 does',
    does: async (s, go) => {
      await go('Providers'); await s.press(x('Models')); await s.press('claude-opus-5-6'); await s.press('Actions for acme-ai/claude-opus-5-6'); await s.press('Add a reserve')
      await s.press('acme-ai/claude-haiku-5-5'); await s.press(x('Save'))
    },
    holds: async at => { await works(at, 'support-bot', 'claude-opus-5-6'); const [made] = await at.plain.api<{ targets: { provider: string; model: string }[] }[]>('GET', '/aliases'), all = made?.targets.map(t => `${t.provider}/${t.model}`).join(' ')
      // Everybody who has the model answers before the other one does.
      must(all === 'acme-ai/claude-opus-5-6 office-gpu/claude-opus-5-6 acme-ai/claude-haiku-5-5', `They answer in this order: ${all}`) },
  },
  'name-of-your-own': {
    title: 'Give models a name of your own', sees: /fast[^]*then/,
    does: async (s, go) => {
      await go('Providers'); await s.press(x('Aliases')); await s.press('New alias'); await s.fill('Name', 'fast'); await s.press('acme-ai/gpt-5.5'); await s.press('acme-ai/claude-haiku-5-5'); await s.press(x('Create'))
    },
    holds: at => works(at, 'support-bot', 'fast'),
  },
  'create-key': {
    title: 'Make a key', most: 6, sees: /ix-[A-Za-z0-9]/,
    does: async (s, go) => { await go('Keys'); await s.press('New key'); await s.fill('Name', 'Shop'); await s.press(x('Create')) },
    holds: at => works(at, 'Shop'),
  },
  'create-key-with-limit': {
    title: 'Make a key with a monthly limit', most: 10, sees: /ix-[A-Za-z0-9]/,
    does: async (s, go) => { await go('Keys'); await s.press('New key'); await s.fill('Name', 'Trial'); await s.fill('Limit', '20'); await s.press(x('Create')) },
    holds: async at => { await works(at, 'Trial'); await limitOf(at, 'Trial', 'nusd', 20e9) },
  },
  'copy-key': {
    title: 'Copy a key again', most: 3, sees: /is copied|Key of support-bot/,
    does: async (s, go) => { await go('Keys'); await (s.compact ? s.press('Actions for support-bot').then(() => s.press('Copy key')) : s.press({ name: 'Copy key', in: 'support-bot' })) },
  },
  'search-key': {
    title: 'Find a key among many', most: 3, sees: 'support-bot',
    does: async (s, go) => { await go('Keys'); await s.fill('Key, owner or device', 'support'); await s.gone('nightly-report') },
  },
  'limit-a-key': {
    title: 'Give a key a limit', most: 10, sees: /may use \$50/,
    does: async (s, go) => { await go('Keys'); await s.press('Actions for nightly-report'); await s.press('Set limit'); await s.fill('Money', '50'); await s.press(x('Save')) },
    holds: at => limitOf(at, 'nightly-report', 'nusd', 50e9),
  },
  'raise-limit': {
    title: 'Raise a limit that is reached', most: 7, sees: /may use \$200/,
    does: async (s, go) => { await go('Keys'); await s.press('Actions for nightly-report'); await s.press('Set limit'); await s.fill('Money', '200'); await s.press(x('Save')) },
    holds: at => limitOf(at, 'nightly-report', 'nusd', 200e9),
  },
  'requests-per-minute': {
    title: 'Allow a key a number of requests a minute', most: 8, sees: /60 requests/,
    does: async (s, go) => { await go('Keys'); await s.press('Actions for nightly-report'); await s.press('Set limit'); await s.fill('Requests', '60'); await s.press(x('Save')) },
    holds: at => limitOf(at, 'nightly-report', 'requests', 60),
  },
  'limit-a-model': {
    title: 'Limit what one model may cost', most: 15, sees: /\$10[^]*opus/,
    does: async (s, go) => {
      await go('Keys'); await s.press('Actions for support-bot'); await s.press('Set limit'); await s.press('Add a limit'); await s.press('On some models')
      await s.press('Choose models'); await s.press('claude-opus-5-6'); await s.fill('Money on some models', '10'); await s.press(x('Save'))
    },
    holds: async at => must((await at.key('support-bot')).limits.some(l => l.only === 'claude-opus-5-6' && l.amount === 10e9), 'There is no such limit'),
  },
  'restrict-models': {
    title: 'Let a key use only one model', most: 13, sees: 'nightly-report may use only claude-haiku-5-5',
    does: async (s, go) => {
      await go('Keys'); await s.press('Actions for nightly-report'); await s.press('Models'); await s.press('Only these'); await s.fill('Model', 'claude-haiku-5-5'); await s.press('claude-haiku-5-5'); await s.press(x('Save'))
    },
    holds: async at => { await works(at, 'nightly-report', 'claude-haiku-5-5'); await works(at, 'nightly-report', 'gpt-5.5', 403) },
  },
  'project-with-limit': {
    title: 'Start a project with a monthly limit', most: 7, sees: /Pilot[^]*of (\$100|the limit)/,
    does: async (s, go) => { await go('Projects'); await s.press('New project'); await s.fill('Name', 'Pilot'); await s.fill('Limit', '100'); await s.press(x('Create')) },
    holds: async at => must((await at.plain.api<Project>('GET', '/projects/pilot')).limits[0]?.amount === 100e9, 'It has no limit'),
  },
  'key-of-project': {
    title: 'Make a key for a project', most: 10, sees: /ix-[A-Za-z0-9]/,
    does: async (s, go) => { await go('Projects'); await s.press('Actions for Research'); await s.press('New key'); await s.fill('Name', 'research-app'); await s.press(x('Create')) },
    holds: async at => { must((await at.key('research-app')).owner.id === 'research', 'It belongs to somebody else'); await works(at, 'research-app') },
  },
  'requests-of-key': {
    title: 'See the requests of one key', most: 4, sees: /Requests[^]*support-bot/,
    does: async (s, go) => { await go('Keys'); await s.press('Actions for support-bot'); await s.press('Requests'); await s.gone('nightly-report') },
  },
  'find-failed': {
    title: 'Find out why a request failed', most: 3, sees: 'This request is too long for the model',
    before: at => at.fails(),
    does: async (s, go) => { await go('Requests'); await s.press('Failed'); await s.sees('Too long for the model'); await s.press({ name: 'gpt-5.5', nth: 0 }) },
  },
  'turn-key-off': {
    title: 'Switch a key off', most: 3, sees: /nightly-report[^]*Off/,
    does: async (s, go) => { await go('Keys'); await s.press('Use nightly-report') },
    holds: async at => must(!(await at.key('nightly-report')).enabled && await answers(at, 'nightly-report', 'claude-haiku-5-5') === 403, 'It still works'),
  },
  'look-at-request': {
    title: 'Look at one request, then at the next', most: 4, sees: 'Requests',
    does: async (s, go) => {
      await go('Requests'); await s.press({ name: 'claude-haiku-5-5', nth: 0 })
      const first = await s.read(); must(!!first.windows.length, 'No window has opened')
      if (s.compact) await s.press('Next'); else await s.key('j')
      must((await s.read()).address !== first.address, 'The next request has not opened')
      await (s.compact ? s.press('Close') : s.key('Escape'))
      must(!(await s.read()).windows.length, 'The window is still open')
    },
  },
  'dearest-request': {
    title: 'Find the request that cost most', most: 3, sees: /Requests[^]*\$/,
    does: async (s, go) => { await go('Requests'); if (s.compact) { await s.press('Filter'); await s.choose('Sort', 'Most expensive') } else await s.press({ ...x('Cost'), nth: 0 }); must((await s.read()).address.includes('sort=-cost'), 'The list is not by cost') },
  },
  'group-requests': {
    title: 'See the requests of every key, then all of one', most: 5, sees: /Requests[^]*support-bot/,
    before: async at => { for (let i = 0; i < 6; i++) await at.fails() },
    does: async (s, go) => { await go('Requests'); await s.choose('Group', 'By key'); await s.press({ name: 'support-bot', nth: 0 }); await s.press({ name: 'See all', nth: 0 }); must(/key=/.test((await s.read()).address), 'The list is not narrowed to the key') },
  },
  'who-fails': {
    title: 'See whose requests fail, and why', most: 4, sees: /Requests[^]*Rejected/,
    before: async at => { for (let i = 0; i < 3; i++) await at.fails() },
    does: async (s, go) => {
      await go('Overview'); await s.press('Failed there'); await (s.compact ? s.choose('Failures by', 'Key') : s.press(x('Key'))); await s.press({ name: 'support-bot', nth: 0 })
      must(/status=failed/.test((await s.read()).address) && /key=/.test((await s.read()).address), 'These are not the failed requests of the key')
    },
  },
  'spend-by-key': {
    title: 'See who spent how much', most: 2, sees: /Usage[^]*support-bot[^]*\$/,
    does: async (s, go) => { await go('Usage'); await (s.compact ? s.choose('Group by', 'Keys') : s.press({ ...x('Keys'), nth: 1 })); must((await s.read()).address.includes('by=key'), 'The rows are not keys') },
  },
  'keep-days': {
    title: 'Keep requests for another number of days', most: 3, sees: 'Requests are deleted after 14 days',
    does: async (s, go) => { await go('Settings'); await s.press('Storage'); await s.choose('Requests', '14 days') },
    holds: async at => must((await at.plain.api<Settings>('GET', '/settings')).request_days === 14, 'It is not saved'),
  },
  'delete-key': {
    title: 'Delete a key', most: 5, sees: /nightly-report is deleted/,
    does: async (s, go) => { await go('Keys'); await s.press('Actions for nightly-report'); await s.press('Delete'); await s.press(x('Delete')) },
    holds: async at => must(!await at.has('nightly-report'), 'It is still there'),
  },

  // The open version of Bifrost has none of these.
  'invite-person': {
    title: 'Invite somebody', sees: 'Send this link to bob@example.com',
    does: async (s, go) => { await go('People'); await s.press('Invite'); await s.fill('Email', 'bob@example.com'); await s.press('Make a link') },
  },
  'person-role': {
    title: 'Give somebody another role', sees: 'Admin',
    before: at => at.join('Carol', 'carol@example.com'),
    does: async (s, go) => { await go('People'); await s.press('Carol'); await s.choose('Role', 'Admin') },
    holds: async at => must((await at.person('Carol')).role === 'admin', 'The role is the old one'),
  },
  'suspend-person': {
    title: 'Close the door to somebody who left', sees: /Carol is suspended/,
    does: async (s, go) => { await go('People'); await s.press('Actions for Carol'); await s.press('Suspend'); await s.press(x('Suspend')) },
    holds: async at => must(!(await at.person('Carol')).active, 'Carol can still come in'),
  },
  'who-changed-what': {
    title: 'See who changed what', sees: /Alice[^]*Carol/,
    does: async (s, go) => { await go('Settings'); await s.press('Audit log') },
  },
  'tell-somebody': {
    title: 'Be told when something goes wrong', sees: 'On-call received a test',
    does: async (s, go, at) => {
      await go('Settings'); await s.press('Notifications'); await s.press('Add channel'); await s.press('Webhook'); await s.fill('Name', 'On-call'); await s.fill('Address', at.address.replace('/v1', '/hook'))
      await s.press(x('Add')); await s.press('Actions for On-call'); await s.press('Send a test')
    },
    holds: async at => must(at.heard.length > 0, 'Nothing has arrived'),
  },
  'connect-computer': {
    title: 'Connect a computer', sees: /curl -fsS/,
    does: async (s, go) => { await go('Keys'); await s.press('Actions for support-bot'); await s.press('Connect'); await s.press('This computer') },
  },
  'keys-by-spend': {
    title: 'See which key has spent most', sees: /support-bot[^]*research-app[^]*Test/,
    does: async (s, go) => { await go('Keys'); await sort(s, 'This month', 'Most spent') },
  },
  'keys-of-each-owner': {
    title: 'See the keys of each owner together', sees: /Research[^]*2 keys · \$[^]*Alice[^]*this month/,
    does: async (s, go) => { await go('Keys'); await s.choose('Group', 'By owner') },
  },
  'people-by-role': {
    title: 'See who may do what', sees: /Owner[^]*1 person[^]*Alice/,
    does: async (s, go) => { await go('People'); await s.choose('Group', 'By role') },
  },
  'delete-project': {
    title: 'Delete a project with its keys', sees: 'Pilot study and 1 key are deleted',
    before: async at => {
      const p = await at.plain.api<Project>('POST', '/projects', { name: 'Pilot study' }), k = await at.plain.api<{ id: string }>('POST', '/keys', { name: 'Pilot bot', owner: { kind: 'project', id: p.id }, limits: [] })
      at.keep('Pilot bot', (await at.plain.api<{ secret: string }>('POST', `/keys/${k.id}/devices`, { name: 'Pilot server' })).secret); await works(at, 'Pilot bot')
    },
    does: async (s, go) => {
      await go('Projects'); await s.press('Actions for Pilot study'); await s.press(x('Delete'))
      // What stops with it, and who has used it, is there before anybody says yes.
      await s.sees(/Pilot bot[^]*Pilot server[^]*Used just now/); await s.press('Delete project and 1 key')
    },
    holds: async at => { await works(at, 'Pilot bot', undefined, 401); must(!await at.has('Pilot bot'), 'The key is still there') },
  },
}
