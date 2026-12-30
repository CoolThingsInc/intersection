import { Ellipsis, type LucideIcon } from 'lucide-react'
import { ContextMenu, DropdownMenu } from 'radix-ui'
import { Fragment, type ReactElement, type ReactNode } from 'react'
import { Hint } from './hint'
import { Button } from './kit/button'
import { useCompact } from './viewport'

// The button and the right click open the same menu.
export type Kit = Pick<typeof DropdownMenu, 'Item' | 'Sub' | 'SubTrigger' | 'SubContent' | 'Portal' | 'Separator'>
type Content = (kit: Kit) => ReactNode
// `open`: from the beginning.
export function Menu({ trigger, content, open, side = 'bottom', align = 'end' }: { trigger: ReactElement; content: Content; open?: boolean; side?: 'top' | 'bottom' | 'left'; align?: 'start' | 'end' }) {
  return <DropdownMenu.Root defaultOpen={open}><DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
    <DropdownMenu.Portal><DropdownMenu.Content className="menu" side={side} align={align} sideOffset={4} collisionPadding={12}>{content(DropdownMenu)}</DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root>
}
export function More({ label, content }: { label: string; content: Content }) {
  const compact = useCompact()
  return <DropdownMenu.Root>
    <Hint label={label}><DropdownMenu.Trigger asChild><Button variant="ghost" size="icon" className="more" aria-label={label}><Ellipsis /></Button></DropdownMenu.Trigger></Hint>
    <DropdownMenu.Portal><DropdownMenu.Content className="menu" side={compact ? 'left' : 'bottom'} align={compact ? 'start' : 'end'} sideOffset={4} collisionPadding={12}>{content(DropdownMenu)}</DropdownMenu.Content></DropdownMenu.Portal>
  </DropdownMenu.Root>
}
export function RightClick({ content, children }: { content: Content; children: ReactElement }) {
  return <ContextMenu.Root>
    <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
    <ContextMenu.Portal><ContextMenu.Content className="menu" collisionPadding={12}>{content(ContextMenu)}</ContextMenu.Content></ContextMenu.Portal>
  </ContextMenu.Root>
}
export type Action = { label: string; icon: LucideIcon; href?: string; run?: () => void; danger?: boolean; disabled?: boolean }
// Dangerous actions stand last, behind a line. `children` go before them.
export function ActionItems({ kit: { Item, Separator }, actions, children }: { kit: Kit; actions: (Action | false | undefined)[]; children?: ReactNode }) {
  const shown = actions.filter(a => !!a)
  const item = ({ label, icon: Icon, href, run, danger, disabled }: Action) => <Item key={label} disabled={disabled} data-danger={danger || undefined} onSelect={run} asChild={!!href}>
    {href ? <a href={href}><Icon />{label}</a> : <Fragment><Icon />{label}</Fragment>}
  </Item>
  const danger = shown.filter(a => a.danger)
  return <>{shown.filter(a => !a.danger).map(item)}{children}{!!danger.length && shown.length > danger.length && <Separator />}{danger.map(item)}</>
}
