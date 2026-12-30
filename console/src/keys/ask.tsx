import { useState } from 'react'
import { useSend } from '@/api/client'
import type { Key } from '@/api/types'
import { useControl, useSaved } from '@/app/control'
import { Input } from '@/ui'
import { Ask } from '@/ui/modal'
import { cutOff } from './status'

type Props = { of: Key; close: () => void }
export function Rename({ path, name: old, close }: { path: string; name: string; close: () => void }) {
  const [name, setName] = useState(old)
  const send = useSend(), saved = useSaved(close)
  const next = name.trim()
  return <Ask title={`Rename ${old}`} button="Rename" ready={!!next && next !== old} busy={send.isPending} error={send.error} close={close} submit={() => send.mutate({ method: 'PATCH', path, body: { name: next } }, { onSuccess: saved(`${old} is ${next} now`) })}>
    <Input aria-label="Name" value={name} maxLength={60} autoComplete="off" spellCheck={false} onChange={e => setName(e.target.value)} />
  </Ask>
}
export function TurnOff({ of: { id, name, running }, close }: Props) {
  const send = useSend(), saved = useSaved(close)
  return <Ask title={`Turn off ${name}?`} button="Turn off" danger busy={send.isPending} error={send.error} close={close} submit={() => send.mutate({ method: 'PATCH', path: `keys/${id}`, body: { enabled: false } }, { onSuccess: saved(`${name} is off`) })}>
    <p>{cutOff(running) || 'New requests will be refused.'}</p></Ask>
}
export function DeleteKey({ of: { id, name, running }, close }: Props) {
  const { say } = useControl()
  const send = useSend()
  return <Ask title={`Delete ${name}?`} button="Delete" danger busy={send.isPending} error={send.error} close={close} submit={() => send.mutate({ method: 'DELETE', path: `keys/${id}` }, { onSuccess: () => { close(); say({ text: `${name} is deleted` }); if (location.hash.startsWith(`#keys/${id}`)) location.replace('#keys') } })}>
    <p>It stops working at once and cannot be restored. {cutOff(running)} Its usage stays.</p></Ask>
}
const spans = { 15: '15 minutes', 60: '1 hour', 1440: '1 day' }
export function Record({ of: { id, name, owner }, close }: Props) {
  const { state } = useControl()
  const send = useSend(), saved = useSaved(close)
  const [minutes, setMinutes] = useState(15)
  return <Ask title={`Record text of ${name}`} button="Record" busy={send.isPending} error={send.error} close={close} submit={() => send.mutate({ method: 'PATCH', path: `keys/${id}`, body: { recording_until: new Date(Date.now() + minutes * 60_000).toISOString() } }, { onSuccess: saved(`Text of ${name} is recorded now`) })}>
    <label className="field">For<select value={minutes} onChange={e => setMinutes(Number(e.target.value))}>{Object.entries(spans).map(([m, text]) => <option key={m} value={m}>{text}</option>)}</select></label>
    <p>Prompts and answers are kept for {state.text_retention_days} days. Only owners can read them{owner.kind === 'person' && `, tell ${owner.name} about it`}.</p>
  </Ask>
}
