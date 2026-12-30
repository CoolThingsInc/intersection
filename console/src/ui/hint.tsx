import type { ReactElement } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from './kit/tooltip'

export function Hint({ label, children }: { label: string; children: ReactElement }) {
  return <Tooltip><TooltipTrigger asChild>{children}</TooltipTrigger><TooltipContent>{label}</TooltipContent></Tooltip>
}
