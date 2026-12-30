import { Plus, X } from 'lucide-react'
import { useState } from 'react'
import { useGet, useSend } from '@/api/client'
import type { Format, Model, NativeRule, Provider } from '@/api/types'
import { useSaved } from '@/app/control'
import { formatNames, listed, matcher, plural } from '@/lib/words'
import { Button, Input, Loading } from '@/ui'
import { Ask } from '@/ui/modal'

const reasons = { owner: 'Chosen here', list: 'From the catalogue', maker: 'By its maker', common: 'Not known, the usual one' } as const
// The format a model loses nothing in, and who says so. With one format there is nothing to say.
export function speaking({ formats, native, native_from }: Model) {
  // The provider has it only in a format of its own, and nobody can ask for it here.
  if (!formats.length) return { format: 'Cannot be used here' }
  if (!native || formats.length < 2) return { format: listed.format(formats.map(f => formatNames[f])) }
  return { format: formatNames[native], why: `${native_from ? `${reasons[native_from]}, also` : 'Also'} ${listed.format(formats.filter(f => f !== native).map(f => formatNames[f]))}` }
}
const fits = (rule: NativeRule, name: string) => matcher([rule.models])(name, name)
const options = (formats: Format[]) => formats.map(f => <option key={f} value={f}>{formatNames[f]}</option>)

export function FormatDialog({ of: m, close }: { of: Model; close: () => void }) {
  const send = useSend(), saved = useSaved(close), { data: providers } = useGet<Provider[]>('providers'), provider = providers?.find(p => p.id === m.provider)
  const own = provider?.native.some(r => r.models === m.name)
  // A pattern that covers this model too stays. Only its own rule can be taken back.
  const covered = provider?.native.find(r => r.models !== m.name && fits(r, m.name))
  const [chosen, choose] = useState<Format | ''>(), value = chosen ?? (own ? m.native ?? '' : '')
  const save = () => { const rest = provider!.native.filter(r => r.models !== m.name); send.mutate({ method: 'PATCH', path: `providers/${m.provider}`, body: { native: value ? [{ models: m.name, format: value }, ...rest] : rest } }, { onSuccess: saved(`Format of ${m.base} is saved`) }) }
  return <Ask title={`Format of ${m.base}`} button="Save" ready={!!provider && chosen !== undefined} busy={send.isPending} error={send.error} close={close} submit={save}>
    {provider ? <label className="field">Native format<select value={value} onChange={e => choose(e.target.value as Format | '')}>
      <option value="">{covered ? `${formatNames[covered.format]}, as for ${covered.models}` : own || !m.native ? 'Not chosen here' : `${formatNames[m.native]}, not chosen here`}</option>{options(m.formats)}</select></label> : <Loading rows={1} />}
  </Ask>
}
export function Formats({ of: p, close }: { of: Provider; close: () => void }) {
  const send = useSend(), saved = useSaved(close), { data: models } = useGet<Model[]>('models')
  const [rules, set] = useState(() => (p.native.length ? p.native : [{ models: '', format: p.formats[0] }]).map((r, id) => ({ ...r, id })))
  const change = (id: number, next: Partial<NativeRule>) => set(rules.map(r => r.id === id ? { ...r, ...next } : r))
  const names = models?.filter(m => m.provider === p.id).map(m => m.name) ?? [], filled = rules.filter(r => r.models.trim())
  // The first rule that fits decides, so a model counts once.
  const reached = Map.groupBy(names, name => filled.find(r => fits({ ...r, models: r.models.trim() }, name))?.id)
  return <Ask title={`Formats at ${p.name}`} button="Save" ready busy={send.isPending} error={send.error} close={close} submit={() => send.mutate({ method: 'PATCH', path: `providers/${p.id}`, body: { native: filled.map(r => ({ models: r.models.trim(), format: r.format })) } }, { onSuccess: saved(`Formats at ${p.name} are saved`) })}>
    <p>The format its models speak themselves. The first rule that fits decides, the catalogue decides the rest.</p>
    <ul className="grid gap-3">{rules.map((r, i) => <li key={r.id} className="rule">
      <Input aria-label={`Models of rule ${i + 1}`} placeholder="gpt-*" value={r.models} autoComplete="off" autoCapitalize="off" spellCheck={false} onChange={e => change(r.id, { models: e.target.value })} />
      <select aria-label={`Format of rule ${i + 1}`} value={r.format} onChange={e => change(r.id, { format: e.target.value as Format })}>{options(p.formats)}</select>
      <Button type="button" variant="ghost" size="icon" aria-label={`Remove rule ${i + 1}`} onClick={() => set(rules.filter(x => x !== r))}><X /></Button>
      {models && !!r.models.trim() && <small role="status">{reached.get(r.id)?.length ? plural(reached.get(r.id)!.length, 'model') : 'No model'}</small>}</li>)}</ul>
    <Button type="button" variant="outline" className="justify-self-start" onClick={() => set([...rules, { models: '', format: p.formats[0], id: Math.max(-1, ...rules.map(r => r.id)) + 1 }])}><Plus />Add rule</Button>
  </Ask>
}
