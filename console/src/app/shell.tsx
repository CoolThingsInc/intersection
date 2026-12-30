import { BookOpen, Boxes, ChartNoAxesColumn, CloudOff, Ellipsis, FolderOpen, Gauge, KeyRound, List, ScrollText, Search, Settings, UsersRound, type LucideIcon } from 'lucide-react'
import { Suspense, useEffect, useState, type ReactNode } from 'react'
import { cache } from '@/api/client'
import { elsewhere, placeOf } from '@/lib/time'
import { Avatar, Button, mac } from '@/ui'
import { Mark } from '@/ui/mark'
import { viewport } from '@/ui/viewport'
import { Command, MoreMenu, pageOf } from './pages'
import type { PageName } from './route'
import { useControl } from './control'

const useNarrow = viewport('(width < 60rem)')
export type Entry = { to: string; label: string; icon: LucideIcon }
// Everything one may open, in three groups: what happens, what is managed, settings.
export function usePlaces(): Entry[][] {
  const { may } = useControl()
  const all = may('see_all')
  return [
    [{ to: 'overview', label: 'Overview', icon: Gauge }, { to: 'requests', label: 'Requests', icon: List }, { to: 'usage', label: 'Usage', icon: ChartNoAxesColumn }],
    all ? [{ to: 'keys', label: 'Keys', icon: KeyRound }, { to: 'projects', label: 'Projects', icon: FolderOpen }, { to: 'people', label: 'People', icon: UsersRound }, { to: 'providers', label: 'Providers', icon: Boxes }]
      : [{ to: 'keys', label: 'My keys', icon: KeyRound }, { to: 'projects', label: 'Projects', icon: FolderOpen }, { to: 'providers/models', label: 'Models', icon: Boxes }],
    may('manage_telemetry') ? [{ to: 'settings', label: 'Settings', icon: Settings }] : all ? [{ to: 'settings/audit', label: 'Audit log', icon: ScrollText }] : [],
  ]
}
export function Shell({ page, silent, children }: { page: string; silent: boolean; children: ReactNode }) {
  const { zone, state: { name, me, counts } } = useControl()
  const away = elsewhere(zone)
  const places = usePlaces()
  const [finding, find] = useState(false)
  const [early, press] = useState(false)
  useEffect(() => {
    const press = (e: KeyboardEvent) => { if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) { e.preventDefault(); find(on => !on) } }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [])
  const here = (to: string) => to.split('/')[0] === page
  const link = ({ to, label, icon: Icon }: Entry) => <a key={to} href={`#${to}`} aria-current={here(to) ? 'page' : undefined} onPointerEnter={() => void pageOf(to.split('/')[0] as PageName).ready()}><Icon />{label}{to === 'overview' && !!counts.attention && <span className="count" aria-label={`${counts.attention} need attention`}>{Math.min(counts.attention, 99)}</span>}</a>
  const [work, manage, last] = places
  const rest = [...manage.slice(1), ...last], inside = rest.some(e => here(e.to)) || page === 'me'
  const narrow = useNarrow()
  return <div className="shell">
    <a className="skip" href="#content" onClick={e => { e.preventDefault(); document.getElementById('content')?.focus() }}>Skip to content</a>
    <aside className="side">
      <a className="place" href="#overview"><Mark /><span>{name}</span></a>
      <button className="find" onClick={() => find(true)}><Search />Search<kbd>{mac ? '⌘K' : 'Ctrl K'}</kbd></button><hr />
      <nav className="grid gap-1" aria-label="Main">{work.map(link)}<hr />{manage.map(link)}{!!last.length && <hr />}{last.map(link)}</nav>
      <div className="side-end">{away && <small>Times are in {placeOf(zone)}</small>}<a href="/docs" target="_blank" rel="noreferrer"><BookOpen />Documentation</a>
        <a className="self" href="#me" aria-current={page === 'me' ? 'page' : undefined}><Avatar name={me.name} size="sm" /><span>{me.name}</span></a></div>
    </aside>
    <main className="page" id="content" tabIndex={-1}>
      {silent && <div className="silent" role="status"><CloudOff aria-hidden /><p>The gateway does not answer. This is what it said last.</p><Button variant="outline" onClick={() => void cache.invalidateQueries()}>Retry</Button></div>}
      {children}
    </main>
    <nav className="bottom" aria-label="Main">{[...work, manage[0]].map(link)}
      {/* Pressed before the menu is there, it opens as soon as it is. */}
      {narrow && <Suspense fallback={<button aria-current={inside || undefined} aria-expanded={early} onClick={() => press(true)}><Ellipsis />More</button>}><MoreMenu open={early} places={rest} me={me.name} here={inside} clock={away ? placeOf(zone) : undefined} find={() => find(true)} /></Suspense>}</nav>
    {finding && <Suspense fallback={null}><Command places={places.flat()} close={() => find(false)} /></Suspense>}
  </div>
}
