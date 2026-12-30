import { Plus, X } from 'lucide-react'
import { useState } from 'react'
import type { Header, Provider } from '@/api/types'
import { Button, IconButton, Input } from '@/ui'

// How requests get to one provider. Nearly nobody needs any of it.
export type Way = { by: 'gateway' | 'none' | 'proxy'; proxy: string; most: string; headers: Header[] }
export const wayOf = (p?: Pick<Provider, 'proxy' | 'most_at_once' | 'headers'>): Way => ({ by: !p?.proxy ? 'gateway' : p.proxy === 'none' ? 'none' : 'proxy', proxy: p?.proxy && p.proxy !== 'none' ? p.proxy : '', most: p?.most_at_once ? String(p.most_at_once) : '', headers: p?.headers ?? [] })
// What the form sends. Nothing: something in it is not ready.
export function wayFrom({ by, proxy, most, headers }: Way) {
  const places = most.trim() ? Number(most) : 0, filled = headers.map(h => ({ name: h.name.trim(), value: h.value.trim() })).filter(h => h.name || h.value)
  if (by === 'proxy' && !/^(https?|socks5h?):\/\/\S+$|^(env:|file:\/)\S+$/i.test(proxy.trim()) || !Number.isInteger(places) || places < 0 || most.trim() && !places || filled.some(h => !h.name || !h.value)) return
  return { proxy: { gateway: null, none: 'none', proxy: proxy.trim() }[by], most_at_once: places, headers: filled }
}
export function WayFields({ value: v, change }: { value: Way; change: (next: Way) => void }) {
  const [open] = useState(() => JSON.stringify(v) !== JSON.stringify(wayOf()))
  const put = (i: number, part: Partial<Header>) => change({ ...v, headers: v.headers.map((h, at) => at === i ? { ...h, ...part } : h) })
  return <details className="more-fields" open={open}><summary>More</summary><div className="grid gap-4 pt-3">
    <label className="field">Proxy<select value={v.by} onChange={e => change({ ...v, by: e.target.value as Way['by'] })}><option value="gateway">As the whole gateway</option><option value="none">None, straight to the provider</option><option value="proxy">Its own</option></select></label>
    {v.by === 'proxy' && <label className="field">Address of the proxy<Input value={v.proxy} placeholder="http://name:password@proxy.example.com:3128" autoComplete="off" spellCheck={false} onChange={e => change({ ...v, proxy: e.target.value })} /></label>}
    <label className="field">Requests at once<Input inputMode="numeric" className="w-32" value={v.most} placeholder="No limit" autoComplete="off" onChange={e => change({ ...v, most: e.target.value })} /></label>
    <fieldset className="field"><legend>Headers of every request</legend><div className="grid gap-2">
      {v.headers.map((h, i) => <div key={i} className="flex gap-2"><Input aria-label={`Name of header ${i + 1}`} value={h.name} placeholder="OpenAI-Organization" autoComplete="off" spellCheck={false} onChange={e => put(i, { name: e.target.value })} /><Input aria-label={`Value of header ${i + 1}`} value={h.value} placeholder="org-…" autoComplete="off" spellCheck={false} onChange={e => put(i, { value: e.target.value })} /><IconButton label={`Remove header ${i + 1}`} onClick={() => change({ ...v, headers: v.headers.filter((_, at) => at !== i) })}><X /></IconButton></div>)}
      <Button type="button" variant="outline" className="w-fit" onClick={() => change({ ...v, headers: [...v.headers, { name: '', value: '' }] })}><Plus />Add header</Button></div></fieldset>
  </div></details>
}
