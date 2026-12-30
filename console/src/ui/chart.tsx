import { useState, type KeyboardEvent } from 'react'

export type Series = { at: string; label: string; value: number; part?: number }[]
// Bars on a shared scale. `part` is what went wrong inside the value, or its slowest share. `choose` makes every bar a button.
export function Chart({ points, format, label, partLabel, kind = 'bars', slots = points.length, last, chosen, choose }: {
  points: Series; format: (n: number) => string; label: string; partLabel?: string; kind?: 'bars' | 'line'; slots?: number; last?: string; chosen?: string; choose?: (at?: string) => void
}) {
  const [on, show] = useState<number>()
  const picked = points.findIndex(p => p.at === chosen)
  const [at, move] = useState(picked < 0 ? points.length - 1 : picked)
  const most = Math.max(...points.map(p => Math.max(p.value, p.part ?? 0)), 0), top = nice(most)
  const y = (n: number) => 100 - n / top * 100, x = (i: number) => (i + .5) / slots * 100
  const path = (of: (p: Series[number]) => number | undefined) => { let pen = 'M'; return points.map((p, i) => { const v = of(p); if (v === undefined || !v) { pen = 'M'; return '' } const step = `${pen}${x(i)} ${y(v)}`; pen = 'L'; return step }).join('') }
  const shown = on === undefined ? undefined : points[on]
  function walk(e: KeyboardEvent<HTMLElement>) {
    const next = Math.min(at, points.length - 1) + ({ ArrowLeft: -1, ArrowRight: 1 }[e.key] ?? 0)
    if (!(e.key in { ArrowLeft: 1, ArrowRight: 1 }) || next < 0 || next >= points.length) return
    e.preventDefault(); move(next)
    ;(e.currentTarget.querySelectorAll('.chart-slot')[next] as HTMLElement).focus()
  }
  return <div className="chart" role={choose ? 'group' : 'img'} aria-label={`${label}, ${points[0]?.label} to ${last ?? points.at(-1)?.label}`} onPointerLeave={() => show(undefined)} onKeyDown={choose && walk}>
    <div className="chart-scale" aria-hidden>{[1, .5, 0].map(s => <span key={s}>{most ? format(top * s) : ''}</span>)}</div>
    <div className="chart-plot" data-empty={!most || undefined}>
      {kind === 'line' && <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden><path d={path(p => p.part)} className="slow" /><path d={path(p => p.value)} /></svg>}
      {points.map((p, i) => {
        const bar = kind === 'bars' && <span style={{ height: `${p.value / top * 100}%` }}>{!!p.part && <i style={{ height: `${p.part / p.value * 100}%` }} />}</span>
        const slot = { className: 'chart-slot', 'data-on': i === on || i === picked || undefined, 'data-dim': picked >= 0 && i !== picked || undefined, onPointerEnter: () => show(i) }
        return choose ? <button key={p.at} type="button" {...slot} aria-label={`${p.label}, ${format(p.value)}`} aria-pressed={i === picked} tabIndex={i === Math.min(at, points.length - 1) ? 0 : -1} onFocus={() => show(i)} onBlur={() => show(undefined)} onClick={() => { move(i); choose(i === picked ? undefined : p.at) }}>{bar}</button> : <span key={p.at} {...slot}>{bar}</span>
      })}
      {Array.from({ length: slots - points.length }, (_, i) => <span key={i} className="chart-slot" aria-hidden />)}
      {!!most && shown && on !== undefined && <div className="chart-note" data-side={on > slots / 2 ? 'left' : 'right'} style={{ left: `${x(on)}%` }}><small>{shown.label}</small><strong>{format(shown.value)}</strong>{!!shown.part && partLabel && <small>{format(shown.part)} {partLabel}</small>}</div>}
    </div>
    <div className="chart-dates" aria-hidden><span>{points[0]?.label}</span><span>{last ?? points.at(-1)?.label}</span></div>
  </div>
}
export function nice(n: number) {
  if (!n) return 1
  const power = 10 ** Math.floor(Math.log10(n))
  return [1, 2, 2.5, 4, 5, 8, 10].map(m => m * power).find(m => m >= n * .999999)!
}
