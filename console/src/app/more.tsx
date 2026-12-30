import { BookOpen, Ellipsis, Search } from 'lucide-react'
import { Avatar } from '@/ui'
import { Menu } from '@/ui/menu'
import type { Entry } from './shell'

// What has no room at the bottom of a phone.
export function MoreMenu({ open, places, me, here, clock, find }: { open: boolean; places: Entry[]; me: string; here: boolean; clock?: string; find: () => void }) {
  return <Menu open={open} side="top" trigger={<button aria-current={here || undefined}><Ellipsis />More</button>} content={({ Item, Separator }) => <>
    {places.map(({ to, label, icon: Icon }) => <Item key={to} asChild><a href={`#${to}`}><Icon />{label}</a></Item>)}<Separator />
    <Item onSelect={find}><Search />Search</Item><Item asChild><a href="/docs"><BookOpen />Documentation</a></Item><Item asChild><a href="#me"><Avatar name={me} size="sm" />{me}</a></Item>{clock && <small className="menu-note">Times are in {clock}</small>}</>} />
}
