import { Popover as PopoverPrimitive } from 'radix-ui'
import type { ComponentProps } from 'react'

export const Popover = PopoverPrimitive.Root
export const PopoverTrigger = PopoverPrimitive.Trigger
export function PopoverContent({ className = '', ...props }: ComponentProps<typeof PopoverPrimitive.Content>) {
  return <PopoverPrimitive.Portal><PopoverPrimitive.Content sideOffset={4} className={`menu popover ${className}`} {...props} /></PopoverPrimitive.Portal>
}
