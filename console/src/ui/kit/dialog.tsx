import { Dialog as DialogPrimitive } from 'radix-ui'
import type { ComponentProps } from 'react'

export const Dialog = DialogPrimitive.Root
export const DialogTitle = DialogPrimitive.Title
export const DialogDescription = DialogPrimitive.Description
export const DialogClose = DialogPrimitive.Close
// Dialogs opened by row actions have no persistent DialogTrigger.
export function DialogContent({ className = 'modal', ...props }: ComponentProps<typeof DialogPrimitive.Content>) {
  return <DialogPrimitive.Portal><DialogPrimitive.Overlay className="scrim" /><DialogPrimitive.Content className={className} {...props} /></DialogPrimitive.Portal>
}
