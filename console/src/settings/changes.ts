import type { AccessRule, Deed } from '@/api/types'

// What the line above already says, and numbers that mean nothing to a person.
const idle = ({ action, target }: Deed) => ([field, change]: [string, [unknown, unknown]]) => field === 'name' && action !== 'change' || target.kind === 'invite' && field === 'email' || change.some(v => typeof v === 'string' && /^(key|per|con|dev|acc)_\w{20,}$/.test(v))
// Who may use what is one field with two halves, and reads like the rows on the page.
export const halves: Record<string, [string, string]> = { access: ['providers', 'models'], member_access: ['providers for every member', 'models for every member'] }
type Change = [string, [unknown, unknown]]
// No rule and a rule that opens everything have the same halves, and for a person they are not the same: without one of their own they have the one for every member.
const comes = (field: string, [was, now]: Change[1], of: Deed) => !!halves[field] && (was === null) !== (now === null) && (of.target.kind === 'person' || (['providers', 'models'] as const).every(half => !((was ?? now) as AccessRule)[half]))
const apart = (of: Deed) => ([field, [was, now]]: Change): Change[] => comes(field, [was, now], of) ? [[field, [was, now]]] : halves[field] ? (['providers', 'models'] as const).map((half, i): Change => [halves[field][i], [was, now].map(rule => (rule as AccessRule | null)?.[half] ?? null) as [unknown, unknown]]).filter(([, [a, b]]) => JSON.stringify(a) !== JSON.stringify(b)) : [[field, [was, now]]]
export const changesOf = (of: Deed) => Object.entries(of.changes).filter(([field, change]) => !idle(of)([field, change])).flatMap(apart(of))
export const ruleText = (field: string, rule: AccessRule | null, list: (half: 'providers' | 'models', value: unknown) => string) => {
  const name = field === 'access' ? 'own rule' : 'rule for every member'
  return !rule ? `no ${name} any more` : `${name}: ${rule.providers || rule.models ? `providers ${list('providers', rule.providers)}, models ${list('models', rule.models)}` : 'everything is open'}`
}
