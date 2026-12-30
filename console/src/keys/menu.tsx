import { Boxes, CalendarClock, Captions, Check, ChevronRight, Copy, Gauge, List, ListChecks, Pencil, Plug, Trash2 } from 'lucide-react'
import type { Key } from '@/api/types'
import { useControl, useMenuSend } from '@/app/control'
import { to } from '@/app/route'
import { until } from '@/lib/time'
import { ActionItems, type Kit } from '@/ui/menu'
import { useCompact } from '@/ui/viewport'
import { keptOf, useCopyKey } from './copy'

const day = 86_400_000
export const inDays = (days: number | null) => days ? new Date(Date.now() + days * day).toISOString() : null
// `rules`: limits, providers, models and the end. Where admins make the keys, their owners still switch, rename and connect them.
export function useMayChange() {
  const { may, state: { me } } = useControl()
  return ({ owner }: Key, rules = false) => may('manage_all') || owner.kind === 'person' && owner.id === me.id && (may('manage_own') || !rules && !may('see_all'))
}
type Ending = { path: string; name: string; expires_at: string | null; never?: string }
export function ExpiryItems({ of: { path, name, expires_at, never = 'never expires' }, kit: { Item } }: { of: Ending; kit: Kit }) {
  const { zone, say } = useControl()
  const send = useMenuSend()
  const term = (label: string, days: number | null, chosen = false) => <Item key={label} onSelect={() => {
    if (!chosen) send.mutate({ method: 'PATCH', path, body: { expires_at: inDays(days) } }, () => say({ text: days ? `${name} works until ${until(inDays(days)!, zone)}` : `${name} ${never}` }))
  }}>{label}{chosen && <Check className="ml-auto" />}</Item>
  return <>{term('Never', null, !expires_at)}{expires_at && term(until(expires_at, zone), null, true)}{[7, 30, 90, 365].map(days => term(days === 365 ? 'In a year' : `In ${days} days`, days))}</>
}
export function Ending({ of, kit, label }: { of: Ending; kit: Kit; label: string }) {
  const compact = useCompact(), { Sub, SubTrigger, SubContent, Portal } = kit
  return <Sub><SubTrigger><CalendarClock />{label}<ChevronRight className="ml-auto" /></SubTrigger>
    <Portal><SubContent className="menu" sideOffset={compact ? -140 : 4} collisionPadding={12}><ExpiryItems of={of} kit={kit} /></SubContent></Portal></Sub>
}
export function KeyItems({ of: key, kit }: { of: Key; kit: Kit }) {
  const { may, ask, say } = useControl()
  const send = useMenuSend()
  const mayChange = useMayChange(), change = mayChange(key), rules = mayChange(key, true)
  const { Item, Separator } = kit
  const copy = useCopyKey(), kept = keptOf(key)
  const recording = key.recording_until && Date.parse(key.recording_until) > Date.now()
  return <ActionItems kit={kit} actions={[
    { label: 'Requests', icon: List, href: to('requests', { key: key.id }) },
    change && kept && { label: 'Copy key', icon: Copy, run: () => void copy(key, kept) },
    change && { label: 'Connect', icon: Plug, run: () => ask({ kind: 'connect', id: key.id }) },
    change && { label: 'Delete', icon: Trash2, danger: true, run: () => ask({ kind: 'deleteKey', of: key }) },
  ]}>
    {change && <><Separator />
      <Item onSelect={() => ask({ kind: 'renameKey', of: key })}><Pencil />Rename</Item>
      {rules && <><Item onSelect={() => ask({ kind: 'limit', of: { kind: 'key', id: key.id, name: key.name } })}><Gauge />Set limit</Item>
      {([['providers', Boxes, 'Providers'], ['models', ListChecks, 'Models']] as const).map(([kind, Icon, label]) => <Item key={kind} onSelect={() => ask({ kind, of: { kind: 'key', id: key.id, name: key.name } })}><Icon />{label}</Item>)}
      <Ending of={{ path: `keys/${key.id}`, name: key.name, expires_at: key.expires_at }} kit={kit} label="Expires" /></>}
      {may('read_text') && <Item onSelect={recording ? () => send.mutate({ method: 'PATCH', path: `keys/${key.id}`, body: { recording_until: null } }, () => say({ text: `${key.name} is no longer recorded` })) : () => ask({ kind: 'record', of: key })}><Captions />{recording ? 'Stop recording' : 'Record text'}</Item>}
    </>}
  </ActionItems>
}
