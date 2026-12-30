import { expect, test } from 'bun:test'
import type { Rule, SignIn } from '@/api/types'
import { answer } from '../../dev/api'
import { World } from '../../dev/world'
import { byGroup, rulesWith, type GroupRule } from './rules'

const rule = (group: string, role: Rule['role'], project: string | null = null): Rule => ({ group, role, project })
const before = [rule('admins', 'admin'), rule('ops', 'member'), rule('ops', null, 'support-bot'), rule('ops', null, 'research'), rule('finance', 'viewer')]
// Goes through the made-up gateway like the button does, and reads back what is in force.
async function saved(group: string | undefined, next?: GroupRule) {
  const world = new World('team'), body = rulesWith(before, group, next)
  world.signIns[0].rules = before
  world.sessions.push({ token: 'a', id: 'a', person: world.people[0].id, browser: '', system: '', created: 0, seen: 0 })
  const got = await answer(world, new Request('http://localhost/api/sign-in/okta', { method: 'PATCH', headers: { cookie: 'ix_session=a' }, body: JSON.stringify(body) }))
  const { rules } = await got!.json() as SignIn
  expect(rules).toEqual(body.rules)
  return byGroup(rules)
}
const [admins, ops, finance] = byGroup(before)
test('a change to one group is sent, and the other groups stay as they are', async () => {
  expect(await saved('ops', { ...ops, role: 'viewer' })).toEqual([admins, { ...ops, role: 'viewer' }, finance])
  expect(await saved('ops', { ...ops, projects: ['mobile-app'] })).toEqual([admins, { ...ops, projects: ['mobile-app'] }, finance])
  expect(await saved('ops')).toEqual([admins, finance])
  const added: GroupRule = { group: 'sales', role: 'member', projects: [] }
  expect(await saved(undefined, added)).toEqual([admins, ops, finance, added])
})
