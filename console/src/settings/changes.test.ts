import { expect, test } from 'bun:test'
import type { AccessRule, Deed } from '@/api/types'
import { changesOf, ruleText } from './changes'

const deed = (kind: string, field: string, was: AccessRule | null, now: AccessRule | null): Deed => ({ id: '1', at: '', actor: { kind: 'person', id: 'per_1', name: 'Alice' }, address: null, action: 'change', target: { kind, id: 'x', name: 'Bob' }, changes: { [field]: [was, now] } })
const said = (d: Deed) => changesOf(d).map(([field, [was, now]]) => field in d.changes ? ruleText(field, now as AccessRule | null, (_, value) => value ? JSON.stringify(value) : 'all') : `${field}: ${JSON.stringify(was)} → ${JSON.stringify(now)}`)
const everything: AccessRule = { providers: null, models: null }, mini: AccessRule = { providers: null, models: ['*mini'] }
test('a rule that comes or goes is said, also when it opens everything', () => {
  expect(said(deed('person', 'access', null, everything))).toEqual(['own rule: everything is open'])
  expect(said(deed('person', 'access', everything, null))).toEqual(['no own rule any more'])
  // Without one of their own a member has the one from the settings, so this is not "all".
  expect(said(deed('person', 'access', mini, null))).toEqual(['no own rule any more'])
  expect(said(deed('person', 'access', null, mini))).toEqual(['own rule: providers all, models ["*mini"]'])
  expect(said(deed('settings', 'member_access', null, everything))).toEqual(['rule for every member: everything is open'])
  // A change of one half says only that half.
  expect(said(deed('person', 'access', everything, mini))).toEqual(['models: null → ["*mini"]'])
  expect(said(deed('project', 'access', null, mini))).toEqual(['models: null → ["*mini"]'])
})
