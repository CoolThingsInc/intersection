import { useState } from 'react'
import { useGet, useSend } from '@/api/client'
import type { Model } from '@/api/types'
import { useControl } from '@/app/control'
import { amountIn } from '@/lib/words'
import { Input, Segments } from '@/ui'
import { Ask } from '@/ui/modal'
import { Pick } from '@/ui/pick'

const fields = { input_nusd: 'Input', output_nusd: 'Output', cache_read_nusd: 'From cache', cache_write_nusd: 'Written to cache' } as const
type Name = keyof typeof fields
const pathOf = (model: string) => `prices/${model.split('/').map(encodeURIComponent).join('/')}`
export function PriceDialog({ model, close }: { model: string; close: () => void }) {
  const { say } = useControl()
  const send = useSend()
  const { data: models } = useGet<Model[]>('models')
  const now = models?.find(m => m.id === model)
  const [way, choose] = useState<'same' | 'own'>()
  const [picked, pick] = useState<string>()
  const [typed, type] = useState<Partial<Record<Name, string>>>({})
    // The nearest name is the likeliest: gpt-5.7 costs what gpt-5.5 does until somebody says otherwise.
  const near = (other: string) => { let n = 0; while (n < other.length && other[n] === model[n]) n++; return n }
  const priced = models?.filter(m => m.id !== model && m.price && m.price_from !== 'same_as').sort((a, b) => near(b.id) - near(a.id) || a.id.length - b.id.length)
  const shown = way ?? (now?.price_from === 'same_as' ? 'same' : 'own')
  const same = picked ?? now?.same_as ?? priced?.[0]?.id
  const text = (name: Name) => typed[name] ?? (now?.price?.[name] ? String(now.price[name] / 1e9) : '')
  const amounts = Object.fromEntries((Object.keys(fields) as Name[]).map(name => [name, text(name).trim() ? Math.round((amountIn(text(name)) ?? NaN) * 1e9) : null])) as Record<Name, number | null>
  const ready = shown === 'same' ? !!same : amounts.input_nusd !== null && amounts.output_nusd !== null && !Object.values(amounts).some(Number.isNaN)
  const done = (said: string) => () => { close(); say({ text: said }) }
  return <Ask title={`Price of ${model}`} button="Save" ready={ready} busy={send.isPending} error={send.error} close={close}
    submit={() => send.mutate({ method: 'PUT', path: pathOf(model), body: shown === 'same' ? { same_as: same } : amounts }, { onSuccess: done(shown === 'same' ? `${model} costs the same as ${same}` : `${model} has a price`) })}>
    <Segments label="Where the price comes from" options={{ same: 'Same as another', own: 'My own' }} value={shown} choose={choose} />
    {shown === 'same' ? <div className="field">Model<Pick label="Model" value={same} from={[{ path: () => 'models', shown: m => priced?.some(p => p.id === m.id) ? { id: m.id, name: m.id } : undefined }]} choose={c => c && pick(c.id)} /><small>Used until the price list has this model.</small></div> :
      <div className="prices">{(Object.keys(fields) as Name[]).map(name => <label className="field" key={name}>{fields[name]}<span className="input">$<Input inputMode="decimal" autoComplete="off" value={text(name)} placeholder={name.startsWith('cache') ? 'As input' : ''} onChange={e => type({ ...typed, [name]: e.target.value })} /></span></label>)}<small>For a million tokens. It counts from now on, past requests keep their cost.</small></div>}
  </Ask>
}
