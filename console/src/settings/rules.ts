import { roles, type Role, type Rule, type SignIn } from '@/api/types'

// One line for every group: what the rules say about it.
export type GroupRule = { group: string; role: Role | null; projects: string[] }
export const byGroup = (rules: Rule[]): GroupRule[] => [...new Set(rules.map(r => r.group))].map(group => ({ group, role: rules.find(r => r.group === group && r.role)?.role ?? null, projects: rules.flatMap(r => r.group === group && r.project ? [r.project] : []) }))
export const toRules = (list: GroupRule[]): Rule[] => list.flatMap(({ group, role, projects }) => [...role ? [{ group, role, project: null }] : [], ...projects.map(project => ({ group, role: null, project }))])
// What to send when the rules of one group change. Without a group the next one is new, without the next one the group goes.
export function rulesWith(rules: Rule[], group: string | undefined, next?: GroupRule): { rules: Rule[] } {
  const list = byGroup(rules), after = next ? [next] : []
  return { rules: toRules(group === undefined ? [...list, ...after] : list.flatMap(g => g.group === group ? after : [g])) }
}
const strength: Record<Role, number> = { owner: 3, admin: 2, member: 1, viewer: 0 }
// The role somebody with these groups gets by the rules as they are now, which may be newer than the last test.
export function roleBy({ rules, default_role }: Pick<SignIn, 'rules' | 'default_role'>, groups: string[]): { role: Role | null; group: string | null } {
  const best = rules.filter(r => r.role && groups.includes(r.group)).sort((a, b) => strength[b.role!] - strength[a.role!])[0]
  return best ? { role: best.role, group: best.group } : { role: roles.find(r => r === default_role) ?? null, group: null }
}
