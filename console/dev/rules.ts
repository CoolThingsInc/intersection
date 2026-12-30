import type { AccessRule, ClosedNow, Key, Project, Whose } from '../src/api/types'
import { closes, isExcept, matcher } from '../src/lib/words'

// The gateway's rules of access once more, as far as a made-up one needs them: `ix/src/desk/access.blood`.
export type Held = { of: Whose; rule: AccessRule }
// In the order in which a refusal names them.
export const heldBy = (k: Pick<Key, 'id' | 'name' | 'owner' | 'providers' | 'models' | 'owner_access'>, project?: Pick<Project, 'id' | 'name' | 'access'>): Held[] => [
  { of: { kind: 'key', id: k.id, name: k.name }, rule: { providers: k.providers, models: k.models } },
  ...k.owner_access ? [{ of: k.owner_access.from_settings ? { kind: 'settings' as const, id: 'settings', name: 'Members' } : k.owner, rule: k.owner_access }] : [],
  ...project?.access ? [{ of: { kind: 'project' as const, id: project.id, name: project.name }, rule: project.access }] : [],
]
type Place = { id: string; accounts: { id: string; enabled: boolean; models: string[] | null }[] }
// The first rule that closes it. `alias`: the name by which it was asked. Without one the path has named the provider, and then a list of models may leave nothing of it.
export function closedIn(held: Held[], { id, accounts }: Place, model: string, alias?: string): ClosedNow | undefined {
  const by = ({ of }: Held, reason: ClosedNow['reason'], list: ClosedNow['list']): ClosedNow => ({ open: false, reason, value: reason === 'provider_blocked' ? id : `${id}/${model}`, whose: { kind: of.kind, id: of.id, name: of.name }, list })
  const reaches = (p: string) => !closes(p) && (!p.includes('/') || p.startsWith('*') || matcher([p.split('/')[0]])(id, id))
  const reached = (list: string[]) => !list.some(p => closes(p) && (p === '!*' || p.endsWith('/*') && matcher([p.slice(1, -2)])(id, id))) && (isExcept(list) || list.some(reaches))
  // Nobody is left of those who could take it. When nobody could from the beginning, no rule is to blame.
  const alone = (takes: (a: Place['accounts'][number]) => boolean, reason: ClosedNow['reason']) => {
    let left = accounts.filter(a => a.enabled && takes(a))
    return left.length ? held.flatMap(h => { if (!left.length) return []; const own = h.rule.providers?.find(p => p.id === id)?.accounts; left = left.filter(a => !own || own.includes(a.id)); return left.length ? [] : [by(h, reason, 'providers')] })[0] : undefined
  }
  for (const h of held) {
    if (h.rule.providers && !h.rule.providers.some(p => p.id === id)) return by(h, 'provider_blocked', 'providers')
    if (!alias && h.rule.models && !reached(h.rule.models)) return by(h, 'provider_blocked', 'models')
  }
  const shut = alone(() => true, 'provider_blocked')
  if (shut) return shut
  for (const h of held) if (h.rule.models && !matcher(h.rule.models)(`${id}/${model}`, model, alias)) return by(h, 'model_blocked', 'models')
  return alone(a => !a.models || matcher(a.models)(model, model), 'model_blocked')
}
