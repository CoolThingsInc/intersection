import type { Key, Project } from '@/api/types'
import { ago, until } from '@/lib/time'
import { plural } from '@/lib/words'
import type { Tone } from '@/ui'

const day = 86_400_000
export type KeyStatus = { text: string; tone?: Tone; small?: string }
export function statusOf(key: Key, zone: string, now = Date.now()): KeyStatus {
  const expires = key.expires_at && Date.parse(key.expires_at)
  const small = expires && expires > now && expires < now + 30 * day ? `expires ${until(key.expires_at!, zone, now)}` : undefined
  switch (key.state) {
    case 'off': return { text: 'Off' }
    case 'owner_suspended': return { text: `${key.owner.name} is suspended`, tone: 'warning' }
    case 'owner_blocked': return { text: `${key.owner.name} is blocked`, tone: 'warning' }
    case 'project_expired': return { text: `${key.owner.name} has ended`, tone: 'warning' }
    case 'expired': return { text: `Expired ${until(key.expires_at!, zone, now)}`, tone: 'warning' }
    case 'limited': {
      return { text: 'Limit reached', tone: 'danger', small: key.nearest ? `until ${until(key.nearest.limit.resets_at, zone, now)}` : undefined }
    }
  }
  const recording = key.recording_until ? Date.parse(key.recording_until) - now : 0
  if (recording > 0) return { text: `Recording, ${recording < 3_600_000 ? `${Math.ceil(recording / 60_000)} min` : `${Math.ceil(recording / 3_600_000)} h`} left`, tone: 'warning', small }
  if (key.running) return { text: `${key.running} running`, tone: 'positive', small }
  if (!key.last_used_at) return { text: 'Never used', small }
  return { text: `Used ${ago(key.last_used_at, zone, now)}`, tone: now - Date.parse(key.last_used_at) < day ? 'positive' : undefined, small }
}
// `small`: it ends soon.
export function endOf({ expires_at }: Pick<Project, 'expires_at'>, zone: string, now = Date.now()) {
  const at = expires_at ? Date.parse(expires_at) : Infinity
  return { ended: at <= now ? `Ended ${until(expires_at!, zone, now)}` : undefined, small: at > now && at < now + 30 * day ? `ends ${until(expires_at!, zone, now)}` : undefined }
}
export const cutOff = (running: number) => running ? `${plural(running, 'request')} will be cut off.` : ''
// `Support bot staging` belongs to Support bot until you say otherwise.
export const projectFor = <T extends { name: string }>(name: string, projects: T[]) => {
  const text = name.trim().toLowerCase()
  return projects.filter(p => text.startsWith(p.name.toLowerCase()) && !/^[\p{L}\p{N}]/u.test(text.slice(p.name.length))).sort((a, b) => b.name.length - a.name.length)[0] as T | undefined
}
