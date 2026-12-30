import { Switch as SwitchPrimitive } from 'radix-ui'
import type { ComponentProps } from 'react'

export function Switch(props: ComponentProps<typeof SwitchPrimitive.Root>) {
  return <SwitchPrimitive.Root className="access-switch" {...props}><span className="track" aria-hidden><SwitchPrimitive.Thumb /></span></SwitchPrimitive.Root>
}
