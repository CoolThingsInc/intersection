import { useState } from 'react'
import { amountIn } from '@/lib/words'
import { AccessRows } from '@/providers/access'
import { Input, Loaded, Submit, Switch } from '@/ui'
import { Group } from '@/ui/group'
import { useSettings } from './settings'

// What every member has, unless somebody sets something else for one person.
export function MemberSettings() {
  const { settings, save, busy, sent } = useSettings()
  return <Loaded of={settings} rows={4}>{s => <Group>
    <li><span className="two grow"><strong>Make their own keys</strong><small className="wrap">They connect their computers without asking anybody</small></span><Switch checked={sent?.own_keys ?? s.own_keys} disabled={busy} aria-label="Members make their own keys" onCheckedChange={own_keys => save({ own_keys })} /></li>
    <MemberLimit key={s.member_limit_nusd} value={s.member_limit_nusd} busy={busy} save={member_limit_nusd => save({ member_limit_nusd })} />
    <AccessRows of={{ kind: 'settings', id: 'settings', name: 'Members' }} rule={s.member_access} change />
  </Group>}</Loaded>
}
function MemberLimit({ value, busy, save }: { value: number; busy: boolean; save: (nusd: number) => void }) {
  const saved = value ? String(value / 1e9) : ''
  const [text, type] = useState(saved)
  const amount = text.trim() ? amountIn(text) : 0
  return <li><form className="contents" onSubmit={e => { e.preventDefault(); if (amount !== undefined) save(Math.round(amount * 1e9)) }}><span className="two grow"><strong>Limit for each member</strong><small className="wrap">All their keys together. A limit set for one person counts instead</small></span>
    <span className="input settings-select">$<Input inputMode="decimal" aria-label="Limit for each member, dollars a month" placeholder="No limit" value={text} onChange={e => type(e.target.value)} />a month</span>{text.trim() !== saved && <Submit busy={busy} disabled={amount === undefined}>Save</Submit>}</form></li>
}
