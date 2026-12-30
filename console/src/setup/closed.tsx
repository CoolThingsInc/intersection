import { CloudOff } from 'lucide-react'
import { Notice } from '@/ui'

function Closed() {
  return <main className="setup"><section className="setup-card text-center" role="alert"><CloudOff className="mx-auto mb-4 size-6 text-muted" aria-hidden /><h1>The gateway does not answer</h1><p>This page opens by itself as soon as it does.</p></section></main>
}
// Before the first answer: silence, an error, or nothing yet.
export function Unopened({ silent, error, retry }: { silent: boolean; error: Error | null; retry: () => void }) {
  return silent ? <Closed /> : error && <main className="setup"><section className="w-full max-w-md"><Notice error={error} retry={retry} /></section></main>
}
