import { ArrowDown, ArrowUp, Pencil, Trash2, X } from 'lucide-react'
import { Fragment, useState } from 'react'
import { useGet, useSend } from '@/api/client'
import type { Alias, Format, Model } from '@/api/types'
import { useControl, useSaved } from '@/app/control'
import { formatNames, listed, share } from '@/lib/words'
import { Button, CopyButton, Empty, IconButton, Input, Loaded, Switch } from '@/ui'
import { ActionItems, More } from '@/ui/menu'
import { Ask } from '@/ui/modal'
import { Pick } from '@/ui/pick'

const idOf = (t: Alias['targets'][number]) => `${t.provider}/${t.model}`
// What each gets of the conversations, and the reserves after them.
const partsOf = (list: Alias['targets']) => { const all = list.reduce((n, t) => n + (t.share ?? 0), 0); return [...list.filter(t => t.share), ...list.filter(t => !t.share)].map(t => ({ id: idOf(t), part: t.share ? share(t.share / all) : undefined })) }
export function Aliases() {
  const { may, ask, say } = useControl()
  const send = useSend()
  const aliases = useGet<Alias[]>('aliases')
  const change = may('manage_providers')
  return <Loaded of={aliases}>{list => !list.length ? <Empty action={change && <Button onClick={() => ask({ kind: 'alias' })}>New alias</Button>}>An alias is a model name of your own, like “fast”. You decide what it means, and programs do not change.</Empty> :
    <ul className="rows aliases">{list.map(a => <li key={a.name}><strong>{a.name}</strong><span className="targets grow">{partsOf(a.targets).map(({ id, part }, i) => <Fragment key={i}>{!!i && !part && <small>then</small>}<span>{part && <strong className="num">{part} </strong>}{id}</span></Fragment>)}</span><CopyButton value={a.name} label="Copy the name" />
      {change && <More label={`Actions for ${a.name}`} content={kit => <ActionItems kit={kit} actions={[{ label: 'Change', icon: Pencil, run: () => ask({ kind: 'alias', of: a }) }, { label: 'Delete', icon: Trash2, danger: true,
        run: () => send.mutate({ method: 'DELETE', path: `aliases/${encodeURIComponent(a.name)}` }, { onSuccess: () => say({ text: `${a.name} is deleted`, undo: () => send.mutate({ method: 'PUT', path: `aliases/${encodeURIComponent(a.name)}`, body: { targets: a.targets } }) }), onError: e => say({ text: e.message, failed: true }) }) }]} />} />}</li>)}</ul>}</Loaded>
}
// `first`: the model that others are to stand in for, with everybody who has it: they answer for each other already. The alias takes
// its name, so programs go on as they are.
export function AliasDialog({ of, first, close }: { of?: Alias; first?: Model[]; close: () => void }) {
  const send = useSend(), saved = useSaved(close)
  const { data: models } = useGet<Model[]>('models')
  const { data: aliases } = useGet<Alias[]>('aliases')
  const [name, setName] = useState(of?.name ?? first?.[0].base ?? ''), [targets, setTargets] = useState(of?.targets.map(idOf) ?? first?.map(m => m.id) ?? [])
  const [split, divide] = useState(!!of?.targets.some(t => t.share)), [parts, setParts] = useState<Record<string, string>>(() => Object.fromEntries(of?.targets.map(t => [idOf(t), String(t.share ?? 0)]) ?? []))
  // Equal parts until somebody says otherwise.
  const partOf = (id: string) => parts[id] ?? '1', numbers = targets.map(id => Number(partOf(id) || 'x')), sum = numbers.reduce((a, b) => a + b, 0)
  const divided = split && targets.length > 1, fair = !divided || numbers.every(n => Number.isInteger(n) && n >= 0 && n <= 1000) && sum > 0
  const word = name.trim().toLowerCase()
  const speaks = targets.map(id => models?.find(m => m.id === id)?.formats).filter(f => !!f)
  const shared = speaks.length ? speaks.reduce((a, b) => a.filter(f => b.includes(f))) as Format[] : []
  const move = (i: number, by: number) => setTargets(list => { const next = [...list]; [next[i], next[i + by]] = [next[i + by], next[i]]; return next })
  const taken = !of && aliases?.some(a => a.name === word)
  return <Ask title={of ? `Change ${of.name}` : first ? `Reserve for ${first[0].base}` : 'New alias'} button={of || first ? 'Save' : 'Create'} ready={!!word && !taken && targets.length > (first?.length ?? 0) && fair} busy={send.isPending} error={send.error} close={close}
    submit={() => send.mutate({ method: 'PUT', path: `aliases/${encodeURIComponent(word)}`, body: { targets: targets.map(id => { const [provider, ...rest] = id.split('/'); return { provider, model: rest.join('/'), ...divided && Number(partOf(id)) && { share: Number(partOf(id)) } } }) } }, { onSuccess: saved(first ? `When ${first[0].base} cannot answer, ${targets.find(id => !first.some(m => m.id === id))} does` : `${word} is ${of ? 'saved' : 'created'}`) })}>
    {!of && !first && <label className="field">Name<Input value={name} maxLength={40} placeholder="fast" autoComplete="off" autoCapitalize="off" spellCheck={false} onChange={e => setName(e.target.value)} />{taken && <small className="text-warning">There is an alias with this name already</small>}</label>}
    <div className="field">{divided ? 'Models and their shares' : 'Models, first to last'}
      {!!targets.length && <ol className="panel rows">{targets.map((id, i) => <li key={id}>{divided ? <Input inputMode="numeric" className="w-16" aria-label={`Share of ${id}`} value={partOf(id)} onChange={e => setParts({ ...parts, [id]: e.target.value })} /> : <span className="num text-muted">{i + 1}</span>}<span className="two grow"><span className="wrap">{id}</span>{divided && <small>{!fair ? '' : numbers[i] ? share(numbers[i] / sum) : 'Only when the others cannot'}</small>}</span>
        {!divided && <><IconButton label="Move up" disabled={!i} onClick={() => move(i, -1)}><ArrowUp /></IconButton><IconButton label="Move down" disabled={i === targets.length - 1} onClick={() => move(i, 1)}><ArrowDown /></IconButton></>}<IconButton label={`Remove ${id}`} onClick={() => setTargets(list => list.filter(x => x !== id))}><X /></IconButton></li>)}</ol>}
      <Pick label="Add a model" several ask={!targets.length ? 'Choose a model' : divided ? 'Add a model' : 'Add a reserve'} from={[{ path: () => 'models', shown: m => targets.includes(m.id) ? undefined : { id: m.id, name: m.id } }]} choose={c => { if (c) setTargets([...targets, c.id]) }} />
      {targets.length > 1 && <label className="choice">Share conversations between them<Switch checked={split} onCheckedChange={divide} /></label>}
      {targets.length > 1 && !!models && <small>{shared.length ? `Works for ${listed.format(shared.map(f => formatNames[f]))}. ${divided ? 'One conversation stays with one model. If it cannot answer, another one does.' : 'The next model answers when the one before it cannot.'}` : 'These models have no format in common, so the reserve is never used.'}</small>}</div>
  </Ask>
}
