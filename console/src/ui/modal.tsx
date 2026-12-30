import { X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button, IconButton, Notice, Submit } from '.'
import { Dialog, DialogClose, DialogContent, DialogTitle } from './kit/dialog'

// A menu closes before its dialog does: return to the button that opened the menu.
function origin() {
  let element = document.activeElement
  for (let menu = element?.closest('[role=menu]'); menu; menu = element?.closest('[role=menu]')) element = document.querySelector(`[aria-controls="${menu.id}"]`)
  return element
}
export function useReturnFocus() {
  const [opener] = useState(origin)
  return (e: Event) => { if (opener instanceof HTMLElement && opener.isConnected) { e.preventDefault(); opener.focus({ preventScroll: true }) } }
}
// `hold`: what is inside will not be shown again, so only a button closes it.
export function Modal({ title, close, busy, hold, children }: { title: string; close: () => void; busy?: boolean; hold?: boolean; children: ReactNode }) {
  const returnFocus = useReturnFocus()
  const stay = (e: Event) => { if (hold) e.preventDefault() }
  return <Dialog open onOpenChange={open => { if (!open && !busy) close() }}><DialogContent aria-describedby={undefined} onCloseAutoFocus={returnFocus} onEscapeKeyDown={stay} onInteractOutside={stay} onOpenAutoFocus={e => {
    const panel = e.target as HTMLElement
    const first = panel.querySelector<HTMLElement>('input:not([readonly],[type=checkbox],[type=radio]:not(:checked)),select:not(:disabled)') ?? panel.querySelector<HTMLElement>('[data-heading]')
    if (first) { e.preventDefault(); first.focus() }
  }}>
    <div className="dialog-head"><DialogTitle data-heading tabIndex={-1} className="dialog-title">{title}</DialogTitle><DialogClose asChild><IconButton label="Close" disabled={busy}><X /></IconButton></DialogClose></div>
    {children}
  </DialogContent></Dialog>
}
// What a press has brought is seen, however long the window is.
export const intoView = (e: HTMLElement | null) => e?.scrollIntoView({ block: 'nearest' })
// A question with one button that does it. The error of the change stays next to that button.
export function Ask({ title, button, ready = true, danger, busy, error, submit, close, children }: { title: string; button: string; ready?: boolean; danger?: boolean; busy: boolean; error?: Error | null; submit: () => void; close: () => void; children?: ReactNode }) {
  return <Modal title={title} busy={busy} close={close}><form className="grid gap-4" onSubmit={e => { e.preventDefault(); if (ready && !busy) submit() }}>
    {children}{error && <div ref={intoView}><Notice error={error} /></div>}
    <div className="actions"><Button variant="ghost" disabled={busy} onClick={close}>Cancel</Button><Submit busy={busy} danger={danger} disabled={!ready}>{button}</Submit></div>
  </form></Modal>
}
