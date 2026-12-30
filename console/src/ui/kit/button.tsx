import { Slot } from 'radix-ui'
import type { ComponentProps } from 'react'

const variants = { default: 'primary', outline: 'outline-button', ghost: 'ghost', destructive: 'danger' }
export function Button({ className = '', variant = 'default', size, asChild, ...props }: ComponentProps<'button'> & { variant?: keyof typeof variants; size?: 'icon'; asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : 'button'
  return <Comp type={asChild ? undefined : 'button'} className={`button ${variants[variant]} ${size ?? ''} ${className}`} {...props} />
}
