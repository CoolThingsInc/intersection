import { ChevronsUpDown } from 'lucide-react'
import { useDeferredValue, useState } from 'react'
import { query, useGet, useSend } from '@/api/client'
import type { AccessRule, Key, LimitInput, OpenProvider, Owned, Page, Project } from '@/api/types'
import { useControl } from '@/app/control'
import { providersIn, providersLine, providersText } from '@/lib/access'
import { LimitField, pathOf } from '@/limits/limit'
import { limitFrom } from '@/lib/words'
import { ProviderChoice, useSeen } from '@/providers/access'
import { Input, Loading, Notice, Segments } from '@/ui'
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/kit/popover'
import { Ask } from '@/ui/modal'
import { fromPeople, fromProjects, Pick } from '@/ui/pick'
import { Connect } from './connect'
import { inDays } from './menu'
import { projectFor } from './status'

type Chosen = (Owned & { name: string }) | { kind: 'project'; new: string; name: string }
const terms = { never: ['Never', null], day: ['1 day', 1], week: ['7 days', 7], month: ['30 days', 30], year: ['1 year', 365] } as const
type Term = keyof typeof terms
export function NewKey({ owner: given, close }: { owner?: Chosen; close: () => void }) {
  const { may, state: { me } } = useControl()
  const all = may('manage_all')
  const send = useSend<Key>()
  const [name, setName] = useState('')
  const [chosen, choose] = useState<Chosen | undefined>(given)
  const [term, setTerm] = useState<Term>('never')
  const [limit, setLimit] = useState({ text: '', period: 'month' as LimitInput['period'] })
  const first = useDeferredValue(name.trim().split(/[\s_-]/)[0])
  const { data: near } = useGet<Page<Project>>(all && first.length > 1 && !chosen && fromProjects.path(first), { keep: true })
  const guess = all && projectFor(name, near?.items ?? [])
  const owner: Chosen = chosen ?? (guess ? { kind: 'project', id: guess.id, name: guess.name } : { kind: 'person', id: me.id, name: me.name })
  const [providers, setProviders] = useState<OpenProvider[] | null>(null)
  const money = limitFrom('nusd', limit)
  if (send.data) return <Connect id={send.data.id} close={close} />
  return <Ask title="New key" button="Create" ready={!!name.trim() && money !== undefined} busy={send.isPending} error={send.error} close={close}
    submit={() => { const { name: _, ...to } = owner; send.mutate({ method: 'POST', path: 'keys', body: { name: name.trim(), owner: to, limits: money ? [money] : [], ...providers && { providers }, expires_at: inDays(terms[term][1]) } }) }}>
    <label className="field">Name<Input value={name} maxLength={60} autoComplete="off" spellCheck={false} onChange={e => setName(e.target.value)} /></label>
    {all && <div className="field">Belongs to<Pick label="Belongs to" value={'new' in owner ? `${owner.name}, new project` : owner.name} from={[fromProjects, fromPeople]} make={{ text: typed => `New project “${typed}”`, run: typed => choose({ kind: 'project', new: typed, name: typed }) }}
      choose={(c, i) => c && choose({ kind: i ? 'person' : 'project', id: c.id, name: c.name })} /></div>}
    <LimitField unit="nusd" label="Limit" field={limit} change={setLimit} />
    <Providers owner={owner} value={providers} change={setProviders} />
    <div className="field">Expires<Segments label="Expires" options={Object.fromEntries(Object.entries(terms).map(([id, [text]]) => [id, text])) as Record<Term, string>} value={term} choose={setTerm} /></div>
  </Ask>
}
// The same choice as on the page of the key, in a list that opens over the window.
function Providers({ owner, value, change }: { owner: Chosen; value: OpenProvider[] | null; change: (next: OpenProvider[] | null) => void }) {
  const { may, state: { me } } = useControl(), all = may('see_all')
  const { data: held } = useGet<{ access: AccessRule | null }>(all && !('new' in owner) && pathOf(owner))
  // A member reads the rule off a key they have already.
  const { data: mine } = useGet<Page<Key>>(!all && `keys${query({ person: me.id })}`)
  const { seen, whole, error } = useSeen()
  const above = (all ? 'new' in owner ? null : held?.access : mine?.items[0]?.owner_access)?.providers ?? null
  const open = providersIn([{ providers: value, models: null }, { providers: above, models: null }], whole), [names, more] = providersLine(open, seen)
  return <div className="field">Providers<Popover>
    <PopoverTrigger asChild><button type="button" className="input pick" aria-label={`Providers: ${providersText(open, seen)}`}><span className="counted"><span>{names}</span>{more && <span>{more}</span>}</span><ChevronsUpDown aria-hidden /></button></PopoverTrigger>
    <PopoverContent align="start" className="opening" collisionPadding={12} aria-label="Providers">{seen ? <ProviderChoice value={value} change={change} saved={null} above={above} whose={'id' in owner && owner.id === me.id ? 'you' : owner.name} seen={seen} whole={!!whole} /> : error ? <Notice error={error} /> : <Loading rows={3} />}</PopoverContent></Popover></div>
}
