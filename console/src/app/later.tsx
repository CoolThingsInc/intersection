import { Component, lazy, type ComponentType, type ReactNode } from 'react'
import { Button } from '@/ui'

const key = 'ix-reloaded'
// After an update the parts of the old console are gone, so the page is read anew, once.
// While the gateway is silent it waits: a reload would lose what is on screen.
async function missing(error: unknown): Promise<never> {
  if (Date.now() - Number(sessionStorage.getItem(key)) < 60_000) throw error
  while (!await fetch('/api/version').then(r => r.ok, () => false)) await new Promise(done => setTimeout(done, 3000))
  sessionStorage.setItem(key, String(Date.now()))
  location.reload()
  return new Promise(() => {})
}
// A part of the console that is loaded when it is first needed. `ready` begins earlier.
export function later<P extends object>(load: () => Promise<ComponentType<P>>) {
  let found: Promise<ComponentType<P>> | undefined
  const ready = () => found ??= load().catch(missing)
  return Object.assign(lazy(async () => ({ default: await ready() })), { ready })
}
// One broken page must not take the menu with it.
export class Safe extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    return this.state.failed ? <div className="empty" role="alert"><p>This page did not open.</p><Button variant="outline" onClick={() => location.reload()}>Reload</Button></div> : this.props.children
  }
}
