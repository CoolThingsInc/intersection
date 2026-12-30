import { createContext, use } from 'react'
import { useSend, type Send } from '@/api/client'
import type { Permission, State } from '@/api/types'
import type { Subject } from './dialogs'

// `open`: the address of what was made. The page stays where it is, going there is up to the person.
export type Message = { text: string; failed?: boolean; undo?: () => void; open?: string }
export type Control = { state: State; zone: string; may: (what: Permission) => boolean; say: (message: Message) => void; ask: (subject?: Subject) => void }
export const ControlContext = createContext<Control | undefined>(undefined)
export function useControl() {
  const control = use(ControlContext)
  if (!control) throw new Error('No control around this part')
  return control
}
// A window that has saved closes and says so. What only flips in its place needs no words.
export function useSaved(close: () => void) {
  const { say } = useControl()
  return (text: string) => () => { close(); say({ text }) }
}
// For the items of a menu. It is gone before the answer comes, and `mutate` would then keep silent about it.
export function useMenuSend() {
  const { say } = useControl(), { mutateAsync } = useSend()
  return { mutate: (what: Send, done: () => void = () => {}) => void mutateAsync(what).then(done, (e: Error) => say({ text: e.message, failed: true })) }
}
