import type { ReactNode } from 'react'

export function Figure({ label, value, note }: { label: string; value?: string; note?: ReactNode }) {
  return <div><span>{label}</span><strong className="num">{value ?? '…'}</strong><small>{note ?? '\u00a0'}</small></div>
}
