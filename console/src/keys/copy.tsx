import { Check, Copy } from 'lucide-react'
import { useState } from 'react'
import { call } from '@/api/client'
import type { Device, Key } from '@/api/types'
import { useControl } from '@/app/control'
import { IconButton, Snippet } from '@/ui'
import { Button } from '@/ui/kit/button'
import { Modal } from '@/ui/modal'
import { useMayChange } from './menu'

// Computers that connected with a line are not kept: nobody needs to copy those.
export const keptOf = (k: Pick<Key, 'devices'>) => k.devices.findLast(d => d.kept)
export const readKey = async (key: string, device: string) => (await call<{ secret: string }>('POST', `keys/${key}/devices/${device}/secret`)).secret
// The browser takes a promise only while the press still counts, so the key is asked for inside of it.
async function toClipboard(secret: Promise<string>) {
  if (typeof ClipboardItem === 'undefined') return navigator.clipboard.writeText(await secret)
  return navigator.clipboard.write([new ClipboardItem({ 'text/plain': secret.then(text => new Blob([text], { type: 'text/plain' })) })])
}
export function useCopyKey() {
  const { say, ask } = useControl()
  return async ({ id, name }: Pick<Key, 'id' | 'name'>, device: Device) => {
    const secret = readKey(id, device.id)
    try { await toClipboard(secret) } catch {
      // The browser refused, or there is no key to be had.
      await secret.then(text => ask({ kind: 'secret', name, secret: text }), (e: Error) => say({ text: e.message, failed: true }))
      return false
    }
    say({ text: `The key of ${name} is copied` })
    return true
  }
}
export function CopyKey({ of, device = keptOf(of) }: { of: Key; device?: Device }) {
  const copy = useCopyKey(), [copied, setCopied] = useState(false), mayChange = useMayChange()
  if (!device || !mayChange(of)) return
  return <IconButton label={copied ? 'Copied' : 'Copy key'} onClick={e => { e.stopPropagation(); void copy(of, device).then(ok => { if (ok) { setCopied(true); setTimeout(setCopied, 1600, false) } }) }}>{copied ? <Check className="text-positive" /> : <Copy />}</IconButton>
}
export function ShownKey({ name, secret, close }: { name: string; secret: string; close: () => void }) {
  return <Modal title={`Key of ${name}`} close={close}><Snippet block value={secret} label="Copy key" /><div className="actions"><Button onClick={close}>Done</Button></div></Modal>
}
