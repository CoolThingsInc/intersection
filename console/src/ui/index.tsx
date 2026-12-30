import type { UseQueryResult } from '@tanstack/react-query'
import { Check, CircleAlert, Copy, LoaderCircle, Search, X } from 'lucide-react'
import { useEffect, useEffectEvent, useState, type ComponentProps, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Failure, isSilent } from '@/api/client'
import { useControl } from '@/app/control'
import { Hint } from './hint'
import { Button } from './kit/button'
import { Input } from './kit/input'

export { Hint } from './hint'
export { Button } from './kit/button'
export { Input } from './kit/input'
export { Switch } from './kit/switch'
export type Tone = 'positive' | 'warning' | 'danger'
export const mac = /mac|iphone|ipad/i.test(navigator.userAgent)

export function IconButton({ label, variant = 'ghost', ...props }: ComponentProps<typeof Button> & { label: string }) {
  return <Hint label={label}><Button aria-label={label} variant={variant} size="icon" {...props} /></Hint>
}
// The value is on screen: if the browser refuses, it can be selected by hand.
export function CopyButton({ value, label, onCopied }: { value: string; label: string; onCopied?: () => void }) {
  const [copied, setCopied] = useState(false)
  return <IconButton label={copied ? 'Copied' : label} onClick={() => void navigator.clipboard.writeText(value).then(() => { setCopied(true); onCopied?.(); setTimeout(setCopied, 1600, false) }, () => {})}>{copied ? <Check className="text-positive" /> : <Copy />}</IconButton>
}
// It breaks between the words of a command, not inside `--a-flag`. A block keeps the lines of a file.
export function Snippet({ value, label = 'Copy', block, onCopied, children }: { value: string; label?: string; block?: boolean; onCopied?: () => void; children?: ReactNode }) {
  return <div className="snippet">{children}<code>{block ? value : value.split(' ').flatMap((part, i) => [i ? ' ' : '', <span key={i}>{part}</span>])}</code><CopyButton value={value} label={label} onCopied={onCopied} /></div>
}
type System = 'unix' | 'windows'
const systems: Record<System, string> = { unix: 'macOS and Linux', windows: 'Windows' }
// A line for the terminal of some computer. That is most often one like the computer in front of the person.
export function TerminalLine(lines: Record<System, string>) {
  const [system, choose] = useState<System>(/windows/i.test(navigator.userAgent) ? 'windows' : 'unix')
  return <Snippet value={lines[system]} label="Copy line">
    <div className="snippet-tabs" role="group" aria-label="System">{(Object.keys(systems) as System[]).map(s => <button key={s} type="button" aria-pressed={s === system} onClick={() => choose(s)}>{systems[s]}</button>)}</div>
  </Snippet>
}
export function Segments<T extends string>({ label, options, value, choose }: { label: string; options: Record<T, ReactNode>; value: T; choose: (next: T) => void }) {
  return <div className="segments" role="group" aria-label={label}>{(Object.entries(options) as [T, ReactNode][]).map(([key, text]) => <button key={key} type="button" aria-pressed={key === value} onClick={() => choose(key)}>{text}</button>)}</div>
}
export function Status({ tone, children }: { tone?: Tone; children: ReactNode }) {
  return <span className="status" data-tone={tone}>{children}</span>
}
export function Meter({ share, tone }: { share: number; tone?: Tone }) {
  return <span className="meter" data-tone={tone}><span style={{ width: `${Math.min(100, share * 100)}%` }} /></span>
}
export function Avatar({ name, size }: { name: string; size?: 'sm' }) {
  return <span className="avatar" aria-hidden data-size={size}>{name.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase()}</span>
}
export function SearchField({ label, value, onChange, ...props }: Omit<ComponentProps<typeof Input>, 'onChange' | 'value'> & { label: string; value: string; onChange: (s: string) => void }) {
  return <div className="input"><Search aria-hidden /><Input type="search" autoComplete="off" spellCheck={false} placeholder={label} aria-label={label} value={value} onChange={e => onChange(e.target.value)} {...props} /></div>
}
export function Loading({ label = 'Loading', rows = 3 }: { label?: string; rows?: number }) {
  return <div className="loading" role="status"><span className="sr-only">{label}</span>{Array.from({ length: rows }, (_, i) => <span key={i} />)}</div>
}
export function Notice({ error, retry }: { error: Error; retry?: () => void }) {
  return <p role="alert" className="notice">{error.message}{retry && <Button variant="ghost" onClick={retry}>Retry</Button>}</p>
}
// What is on its way, what failed and what is there. Silence of the gateway is said once, above the page.
export function Loaded<T>({ of, rows, children }: { of: UseQueryResult<T>; rows?: number; children: (data: T) => ReactNode }) {
  // What was deleted meanwhile must not stay on screen with its buttons.
  if (of.error instanceof Failure && of.error.status === 404) return <Empty action={<Button variant="outline" onClick={() => history.back()}>Go back</Button>}>This was deleted or never existed.</Empty>
  if (of.data !== undefined) return <>{of.error && !isSilent(of.error) && <Notice error={of.error} retry={() => void of.refetch()} />}{children(of.data)}</>
  // Asking again does not help where the answer is no.
  if (of.error instanceof Failure && of.error.status === 403) return <Empty>{of.error.message}</Empty>
  return of.error && !isSilent(of.error) ? <Notice error={of.error} retry={() => void of.refetch()} /> : <Loading rows={rows} />
}
// Under every field for a secret. Only owners may name something of the server.
export function Outside() {
  const { may } = useControl()
  return may('manage_settings') && <small>It can also come from outside: <code>env:NAME</code> or <code>file:/run/secrets/NAME</code></small>
}
export const isOutside = (v: string) => /^(env|file):./.test(v)
export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return <div className="empty" role="status"><p>{children}</p>{action}</div>
}
export function Submit({ busy, disabled, danger, quiet, children }: { busy: boolean; disabled?: boolean; danger?: boolean; quiet?: boolean; children: ReactNode }) {
  return <Button type="submit" variant={danger ? 'destructive' : quiet ? 'outline' : 'default'} disabled={disabled || busy}>{busy && <LoaderCircle className="animate-spin" />}{children}</Button>
}
// It waits while the pointer or the focus is on it.
export function Said({ message: { text, failed, undo, open }, dismiss }: { message: { text: string; failed?: boolean; undo?: () => void; open?: string }; dismiss: () => void }) {
  const [held, hold] = useState(false)
  const done = useEffectEvent(dismiss)
  useEffect(() => {
    if (held) return
    const timer = setTimeout(done, undo || failed || open ? 8000 : 4000)
    return () => clearTimeout(timer)
  }, [held])
  return createPortal(<div className="toast" role={failed ? 'alert' : 'status'} data-failed={failed || undefined} onPointerEnter={() => hold(true)} onPointerLeave={() => hold(false)} onFocus={() => hold(true)} onBlur={() => hold(false)}>
    {failed ? <CircleAlert aria-hidden /> : <Check aria-hidden />}<span>{text}</span>
    {undo && <Button variant="outline" onClick={() => { dismiss(); undo() }}>Undo</Button>}{open && <Button variant="outline" asChild><a href={open} onClick={dismiss}>Open</a></Button>}<Button variant="ghost" size="icon" aria-label="Dismiss" onClick={dismiss}><X /></Button>
  </div>, document.body)
}
