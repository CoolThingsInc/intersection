import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useGet, useSend } from '@/api/client'
import { roles, type Role, type Token } from '@/api/types'
import { useControl, useSaved } from '@/app/control'
import { inDays } from '@/keys/menu'
import { ago, until } from '@/lib/time'
import { roleAbout, roleNames } from '@/lib/words'
import { Button, Empty, Input, Loaded, Segments, Snippet } from '@/ui'
import { Group } from '@/ui/group'
import { Ask, Modal } from '@/ui/modal'

const terms = { month: ['30 days', 30], quarter: ['90 days', 90], year: ['1 year', 365], never: ['Never', null] } as const
type Term = keyof typeof terms
export function Tokens() {
  const { zone } = useControl()
  const tokens = useGet<Token[]>('tokens')
  const [asking, ask] = useState<'new' | Token>()
  const button = <Button variant="outline" onClick={() => ask('new')}><Plus />New token</Button>
  return <>
    <Loaded of={tokens}>{all => { const list = all.filter(t => !t.scim); return !list.length ? <Empty action={button}>A token lets a script do what the console does. It does not open models.</Empty> : <Group title="Tokens for scripts" action={button}>{list.map(t => <li key={t.id}>
      <span className="two grow"><strong>{t.name}</strong><small>…{t.tail} · {roleNames[t.role]} · {t.last_used_at ? `used ${ago(t.last_used_at, zone)}` : 'never used'}{t.expires_at && ` · until ${until(t.expires_at, zone)}`} · by {t.created_by}</small>{t.created_by_left && <small className="wrap text-warning">Stopped: {t.created_by} is not active here any more</small>}</span><Button variant="outline" onClick={() => ask(t)}>Revoke</Button></li>)}</Group> }}</Loaded>
    <p className="table-note"><a className="link" href="/docs/api">What the API can do</a></p>
    {asking === 'new' ? <NewToken close={() => ask(undefined)} /> : asking && <Revoke of={asking} close={() => ask(undefined)} />}
  </>
}
export function Revoke({ of, close }: { of: Token; close: () => void }) {
  const send = useSend(), saved = useSaved(close)
  return <Ask title={`Revoke ${of.name}?`} button="Revoke" danger busy={send.isPending} error={send.error} close={close} submit={() => send.mutate({ method: 'DELETE', path: `tokens/${of.id}` }, { onSuccess: saved(`${of.name} is revoked`) })}><p>Whatever uses it is refused at once.</p></Ask>
}
function NewToken({ close }: { close: () => void }) {
  const send = useSend<{ token: Token; secret: string }>()
  const [name, setName] = useState(''), [role, setRole] = useState<Role>('viewer'), [term, setTerm] = useState<Term>('quarter'), [held, hold] = useState(true)
  if (send.data) return <Modal title={`Token ${send.data.token.name}`} hold={held} close={close}><Snippet block value={send.data.secret} label="Copy token" onCopied={() => hold(false)} /><p className="mt-3 text-muted">It is not shown again.</p><div className="actions"><Button onClick={close}>Done</Button></div></Modal>
  return <Ask title="New token" button="Create" ready={!!name.trim()} busy={send.isPending} error={send.error} close={close} submit={() => send.mutate({ method: 'POST', path: 'tokens', body: { name: name.trim(), role, scim: false, expires_at: inDays(terms[term][1]) } })}>
    <label className="field">Name<Input value={name} maxLength={60} autoComplete="off" onChange={e => setName(e.target.value)} /></label>
    <label className="field">Role<select value={role} onChange={e => setRole(e.target.value as Role)}>{roles.filter(r => r !== 'member').map(r => <option key={r} value={r}>{roleNames[r]}</option>)}</select><small>{roleAbout[role]}</small></label>
    <div className="field">Expires<Segments label="Expires" options={Object.fromEntries(Object.entries(terms).map(([id, [text]]) => [id, text])) as Record<Term, string>} value={term} choose={setTerm} /></div>
  </Ask>
}
