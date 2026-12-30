import { expect, test } from 'bun:test'
import type { Limit, Model, RequestRow, Rule } from '@/api/types'
import { readRoute, to } from '@/app/route'
import { projectFor } from '@/keys/status'
import { joined } from '@/api/requests'
import { fold, isList } from '@/requests/cause'
import { byGroup, roleBy, toRules } from '@/settings/rules'
import { clock, dayOf, startOf, windowOf } from './calendar'
import { gather, isFree, otherwise, narrowed, patternFor } from './catalog'
import { ago, elsewhere, fullTime, onDay, rangeOf, startedAt, until } from './time'
import { allows, amountIn, duration, limitFrom, limitOut, limitText, money, percent, requestIn } from './words'

const berlin = 'Europe/Berlin'
const limit = (patch: Partial<Limit>): Limit => ({ unit: 'nusd', amount: 200e9, period: 'month', raised_to: null, from_settings: false, used: 0, resets_at: '2026-12-31T23:00:00Z', ...patch })
const iso = (at: number) => new Date(at).toISOString()

test('a day follows the wall clock when the clocks change', () => {
  // March 29, 2026 has 23 hours in Berlin, October 25 has 25.
  expect(windowOf('day', Date.parse('2026-03-29T10:00:00Z'), berlin).map(iso)).toEqual(['2026-03-28T23:00:00.000Z', '2026-03-29T22:00:00.000Z'])
  expect(windowOf('day', Date.parse('2026-10-25T10:00:00Z'), berlin).map(iso)).toEqual(['2026-10-24T22:00:00.000Z', '2026-10-25T23:00:00.000Z'])
  expect(windowOf('month', Date.parse('2026-10-10T10:00:00Z'), berlin).map(iso)).toEqual(['2026-09-30T22:00:00.000Z', '2026-10-31T23:00:00.000Z'])
  // A week begins on Monday, also when today is Sunday.
  expect(windowOf('week', Date.parse('2026-12-27T12:00:00Z'), 'UTC').map(iso)).toEqual(['2026-12-21T00:00:00.000Z', '2026-12-28T00:00:00.000Z'])
})
test('zones with half an hour and beyond midnight', () => {
  expect(dayOf(Date.parse('2026-12-24T18:45:00Z'), 'Asia/Kolkata')).toBe('2026-12-25')
  expect(clock(Date.parse('2026-12-24T18:45:00Z'), 'Asia/Kolkata')).toBe('00:15')
  expect(iso(startOf('2026-12-25', 'America/Los_Angeles'))).toBe('2026-12-25T08:00:00.000Z')
})
test('periods begin by the clock of the installation', () => {
  // Already January 1 in Berlin, still December in UTC.
  const eve = Date.parse('2026-12-31T23:30:00Z')
  expect(rangeOf('today', berlin, eve)).toEqual({ from: '2027-01-01', to: '2027-01-01' })
  expect(rangeOf('month', berlin, eve)).toEqual({ from: '2027-01-01', to: '2027-01-01' })
  expect(rangeOf('last-month', berlin, eve)).toEqual({ from: '2026-12-01', to: '2026-12-31' })
  expect(rangeOf('last-month', berlin, Date.parse('2027-03-31T12:00:00Z'))).toEqual({ from: '2027-02-01', to: '2027-02-28' })
  expect(until('2026-12-31T23:00:00Z', berlin, Date.parse('2026-12-24T09:00:00Z'))).toBe('Jan 1')
  expect(until('2026-12-24T14:00:00Z', berlin, Date.parse('2026-12-24T09:10:00Z'))).toBe('15:00')
  // Half past midnight in Berlin is tomorrow there, and still today in Greenwich.
  expect(['2026-12-24T17:20:00Z', '2026-12-24T23:30:00Z', '2026-12-26T23:00:00Z'].map(at => onDay(at, berlin, Date.parse('2026-12-24T09:10:00Z')))).toEqual(['today at 18:20', 'tomorrow at 00:30', 'on Dec 27'])
})
test('hours belong to today', () => {
  const now = Date.parse('2026-12-24T13:00:00Z'), at = (day: number, hour: number) => iso(Date.UTC(2026, 11, day, hour - 1))
  expect([at(24, 11), at(23, 23), at(23, 1), at(21, 12)].map(t => ago(t, berlin, now))).toEqual(['3 hours ago', 'yesterday', 'yesterday', '3 days ago'])
  // Past midnight a few minutes are still minutes.
  expect(ago('2026-12-23T22:50:00Z', berlin, Date.parse('2026-12-23T23:10:00Z'))).toBe('20 minutes ago')
})
test('requests follow the clock of the installation, not of the browser', () => {
  const now = Date.parse('2026-12-24T09:00:00Z')
  expect(startedAt('2026-12-24T04:28:46Z', 'Asia/Karachi', now)).toBe('09:28:46')
  // Already yesterday in Berlin, still today in Karachi.
  expect(['Asia/Karachi', berlin].map(z => startedAt('2026-12-23T21:30:00Z', z, now))).toEqual(['02:30:00', 'Dec 23, 22:30'])
  expect(fullTime('2026-12-31T23:30:05Z', berlin)).toBe('Jan 1, 2027, 00:30:05')
  expect([elsewhere(berlin, 'Europe/Paris', now), elsewhere(berlin, 'Asia/Karachi', now)]).toEqual([false, true])
})
test('money never shows spending as zero', () => {
  expect([0, 1, 9_999_999, 1e7, 42e7, 1_204_500_000_000].map(n => money(n))).toEqual(['$0', '<$0.01', '<$0.01', '$0.01', '$0.42', '$1,204.50'])
  expect(money(4_210_000, true)).toBe('$0.0042')
  // Never rounded up: $5.72 of a limit would not be true yet.
  expect([5_715_000_000, 290_000_000, 9_999_999_999].map(n => money(n))).toEqual(['$5.71', '$0.29', '$9.99'])
  expect([1e6, 15e6, 5e8, 200e9].map(amount => limitText(limit({ amount })))).toEqual(['$0.001 a month', '$0.015 a month', '$0.50 a month', '$200 a month'])
  expect(['0,001', '0.0005', '1,000', '2,50'].map(amountIn)).toEqual([.001, .0005, 1000, 2.5])
})
test('100% means reached, and a raised limit counts from its new amount', () => {
  expect(percent(limit({ used: 199.9e9 }))).toBe(99)
  expect(percent(limit({ used: 200e9 }))).toBe(100)
  expect(percent(limit({ used: 200e9, raised_to: 400e9 }))).toBe(50)
  expect(limitText(limit({ unit: 'tokens', amount: 100_000, period: 'hour' }))).toBe('100K tokens an hour')
  expect(limitText(limit({ unit: 'requests', amount: 60, period: 'minute' }))).toBe('60 requests a minute')
  expect(limitText(limit({ only: '*opus*', period: 'day' }))).toBe('$200 a day on *opus*')
  // The audit log has no amount for an equal part, the API says what it is now.
  expect([0, 100e9].map(amount => limitText(limit({ amount, each: 'equal' })))).toEqual(['an equal part a month for each person', '$100 a month for each person'])
})
test('a limit from the settings stays one until somebody types another', () => {
  const inherited = limit({ amount: 50e9, from_settings: true }), kept = { unit: 'nusd' as const, amount: 50e9, period: 'month' as const, from_settings: true }
  const plain = (amount: number, period: 'month' | 'week' = 'month') => ({ unit: 'nusd' as const, amount, period, raised_to: null })
  expect(limitOut(inherited, null, false)).toEqual({ ...kept, raised_to: null })
  expect(limitOut(inherited, plain(80e9), true)).toEqual({ ...kept, raised_to: 80e9 })
  expect(limitOut(inherited, plain(80e9), false)).toEqual(plain(80e9))
  // A lower amount or another period cannot be a rise.
  expect(limitOut(inherited, plain(20e9), true)).toEqual(plain(20e9))
  expect(limitOut(inherited, plain(80e9, 'week'), true)).toEqual(plain(80e9, 'week'))
  // One set by hand: cleared it goes, raised once it stays one set by hand.
  expect(limitOut(limit({}), null, true)).toBeUndefined()
  expect(limitOut(limit({}), plain(300e9), true)).toEqual({ ...plain(200e9), raised_to: 300e9 })
})
test('durations read like time', () => {
  expect([.4, 3, 999, 1000, 59_990, 200_000, 7_500_000].map(duration)).toEqual(['<1 ms', '3 ms', '999 ms', '1.0 s', '59.9 s', '3 min 20 s', '2 h 5 min'])
})
test('an amount means what it looks like in either notation', () => {
  expect(['250', '1,000', '0,5', '0.5', '$ 1 200', '100k', '1.5M', '1,000,000'].map(amountIn)).toEqual([250, 1000, .5, .5, 1200, 100_000, 1_500_000, 1_000_000])
  expect(['abc', '1.2.3', '-5'].map(amountIn)).toEqual([undefined, undefined, undefined])
  expect(limitFrom('nusd', { text: ' ', period: 'month' })).toBeNull()
  expect(limitFrom('nusd', { text: '0', period: 'month' })).toBeUndefined()
})
test('a request is found in whatever people paste', () => {
  expect(requestIn('unexpected status 402: … https://gw.example.com/#requests/ixr_01JFX4ABCD?reason=budget_exceeded, url: https://x')).toBe('ixr_01JFX4ABCD')
  expect(requestIn('{"type":"error","request_id":"req_011CSHoEeqs5C35K2UUqR7Fy"}')).toBe('req_011CSHoEeqs5C35K2UUqR7Fy')
  expect(requestIn('Something went wrong')).toBeUndefined()
})
test('an address survives what clients glue to it', () => {
  expect(readRoute('#requests/ixr_01JFX4?reason=budget_exceeded,')).toEqual({ page: 'requests', rest: ['ixr_01JFX4'], query: { reason: 'budget_exceeded' }, request: 'ixr_01JFX4' })
  expect(readRoute('#requests/ixr_01JFX4).')).toEqual({ page: 'requests', rest: ['ixr_01JFX4'], query: {}, request: 'ixr_01JFX4' })
  expect(readRoute(to('requests', { model: 'openrouter/deepseek/deepseek-v4-pro', day: undefined }))).toEqual({ page: 'requests', rest: [], query: { model: 'openrouter/deepseek/deepseek-v4-pro' } })
  // A request open over another page is not one of the filters of that page.
  expect(readRoute('#usage?by=model&request=ixr_01JFX4')).toEqual({ page: 'usage', rest: [], query: { by: 'model' }, request: 'ixr_01JFX4' })
  // An empty or a broken value once left the page blank.
  expect(readRoute('#usage?day=tomorrow&person=&by=model').query).toEqual({ by: 'model' })
  expect(readRoute('#nowhere').page).toBe('overview')
  expect(readRoute('#requests/%E0%A4%A').page).toBe('requests')
})
test('a key belongs to the project its name begins with', () => {
  const projects = [{ name: 'Support' }, { name: 'Support bot' }]
  expect(projectFor('support bot STAGING', projects)?.name).toBe('Support bot')
  expect(projectFor('Supports', projects)).toBeUndefined()
})
test('a list of models takes stars and nothing more', () => {
  expect(allows(['openai/*'], 'openai/gpt-5.5')).toBe(true)
  expect(allows(['openai/gpt-5.5'], 'openai/gpt-5x5')).toBe(false)
  // Without a slash the last part is enough, or the name on the shared address. With one it is the whole name.
  expect(['*free', 'gemma*', 'google*', 'google/*', '*/gemma-4:free'].map(p => allows([p], 'openrouter/google/gemma-4:free'))).toEqual([true, true, true, false, true])
  expect(['claude-opus-5-6', 'CLAUDE*5.6', 'claude-opus', 'claude.opus-5.6', 'claude-opus-5-6-20261101'].map(p => allows([p], 'openrouter/anthropic/claude-opus-5.6'))).toEqual([true, true, false, false, false])
  expect(['gpt-6-1', 'gpt-6.1-2026-05-01', 'gpt-6.1-2026-04-01', 'openai/gpt-6.1', 'openai/gpt-6-1*'].map(p => allows([p], 'openai/gpt-6.1-2026-05-01'))).toEqual([true, true, false, false, false])
  // A mark in front closes, in any order, and alone it leaves the rest open.
  expect(['anthropic/claude-opus-5-6', 'openai/gpt-5.5', 'anthropic/claude-haiku-5-5'].map(id => [['!*opus*'], ['*claude*', '!*opus*'], ['!*opus*', '*claude*'], ['!openai/*']].map(p => allows(p, id)))).toEqual([[false, false, false, true], [true, false, false, false], [true, true, true, true]])
  expect(allows([], 'any/model')).toBe(false)
  expect(allows(null, 'any/model')).toBe(true)
})
test('the strongest group gives the role, and no group gives the usual one', () => {
  const rules: Rule[] = [{ group: 'staff', role: 'viewer', project: null }, { group: 'ops', role: 'admin', project: null }, { group: 'staff', role: null, project: 'support' }]
  expect(roleBy({ rules, default_role: null }, ['staff', 'ops'])).toEqual({ role: 'admin', group: 'ops' })
  expect(roleBy({ rules, default_role: 'member' }, ['guests'])).toEqual({ role: 'member', group: null })
  expect(roleBy({ rules, default_role: null }, [])).toEqual({ role: null, group: null })
  expect(new Set(toRules(byGroup(rules)))).toEqual(new Set(rules))
})
const row = (id: string, at: string, patch: Partial<RequestRow> = {}) => ({ id, started_at: `2026-12-24T09:00:${at}Z`, status: 'failed', reason: 'budget_exceeded', provider: 'openai', model: 'm', key: { id: 'k', name: 'K' }, ...patch }) as RequestRow
test('repeats of one refusal fold, answers of a provider do not', () => {
  const rows = [row('6', '06'), row('5', '05'), row('4', '04', { reason: 'provider_failed' }), row('3', '03', { reason: 'provider_failed' }), row('2', '02', { key: { id: 'other', name: 'O' } })]
  expect(fold(rows).map(f => [f.row.id, ...f.same.map(s => s.id)])).toEqual([['6', '5'], ['4'], ['3'], ['2']])
})
test('a list of models is known by what it lacks, a refusal without a model is not one', () => {
  const ok = { status: 'ok' as const, reason: null, model: null, cost_nusd: 0 }
  expect([ok, { ...ok, cost_nusd: null }, { ...ok, model: 'gpt-5.5' }, { model: null, cost_nusd: 0 }].map(p => isList(row('1', '01', p)))).toEqual([true, false, false, false])
})
test('new rows join the pages already read, and a gap starts the list over', () => {
  const before = { items: [row('3', '03'), row('2', '02'), row('1', '01')], next: 'older' }
  expect(joined(before, { items: [row('4', '04'), row('3', '03', { status: 'ok' })], next: 'x' })).toEqual({ items: [row('4', '04'), row('3', '03', { status: 'ok' }), row('2', '02'), row('1', '01')], next: 'older' })
  expect(joined(before, { items: [row('9', '09')], next: 'x' })).toEqual({ items: [row('9', '09')], next: 'x' })
})
const model = (id: string, base = id.split('/').at(-1)!, more: Partial<Model> = {}): Model => ({ id, base, provider: id.split('/')[0], name: id.slice(id.indexOf('/') + 1), maker: null, first_token_ms: null, formats: ['chat'], seen_at: null, price: { input_nusd: 1, output_nusd: 1, cache_read_nusd: null, cache_write_nusd: null, minute_nusd: null, characters_nusd: null }, price_from: 'list', same_as: null, native: 'chat', native_from: 'list', context_tokens: null, output_tokens: null, reads: null, makes: ['text'], effort: null, ...more })
test('a price for a minute or for letters is a price, and not free', () => {
  const nothing = { input_nusd: 0, output_nusd: 0, cache_read_nusd: null, cache_write_nusd: null, minute_nusd: null, characters_nusd: null }
  const sorts = [nothing, { ...nothing, minute_nusd: 6_000_000 }, { ...nothing, characters_nusd: 15_000_000_000 }].map(price => model('openai/a', undefined, { price }))
  expect(sorts.map(m => [isFree(m), otherwise(m)])).toEqual([[true, undefined], [false, '$0.006 a minute'], [false, '$15 a million letters']])
})
test('a model of several providers is one row, in the order in which they answer', () => {
  const pairs = [model('openrouter/anthropic/claude-opus-5.6', 'claude-opus-5-6'), model('anthropic/claude-opus-5-6'), model('openrouter/google/gemma-4-27b-it:free', undefined, { price_from: 'free' }), model('openai/gpt-5.5'), model('openai/gpt-5.4-mini')]
  const rows = gather(pairs, [{ id: 'anthropic', name: 'Anthropic' }, { id: 'openai', name: 'OpenAI' }, { id: 'openrouter', name: 'OpenRouter' }])
  const find = (text: string, more = {}) => narrowed(rows, { text, ...more }).rows.map(r => r.base)
  expect(rows[0].pairs.map(p => p.provider)).toEqual(['anthropic', 'openrouter'])
  expect(['opus 5.6', '5-6 claude', 'openrouter gemma free', 'gpt5.5', 'OPENAI mini'].map(t => find(t))).toEqual([['claude-opus-5-6'], ['claude-opus-5-6'], ['gemma-4-27b-it:free'], ['gpt-5.5'], ['gpt-5.4-mini']])
  expect(find('openai opus')).toEqual([])
  // Each number says how many rows its filter would leave.
  const { counts, all, free } = narrowed(rows, { text: '', provider: 'openai' })
  expect([all, free, counts.get('openrouter')]).toEqual([4, 0, 2])
  expect(find('', { provider: 'openrouter', free: true })).toEqual(['gemma-4-27b-it:free'])
  const fits = (pattern: string) => pairs.filter(p => allows([pattern], p.id)).length
  expect(['gemma free', '*:free', 'opus 5.6', 'nothing'].map(t => patternFor(t, fits))).toEqual([{ pattern: '*gemma*free*', count: 1 }, { pattern: '*:free', count: 1 }, { pattern: '*opus*5.6*', count: 2 }, undefined])
})
