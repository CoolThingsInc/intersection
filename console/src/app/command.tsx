import { Command as Menu } from 'cmdk'
import { BookOpen, FolderOpen, KeyRound, Plug, ScrollText, Search, UserRound, type LucideIcon } from 'lucide-react'
import { useDeferredValue, useState } from 'react'
import { query, useGet } from '@/api/client'
import type { Key, Page, Person, Project } from '@/api/types'
import { requestIn } from '@/lib/words'
import { Dialog, DialogContent, DialogTitle } from '@/ui/kit/dialog'
import { useMarked } from '@/ui/marked'
import { useControl } from './control'
import type { Entry } from './shell'

// One field for every page, key, project and person, and for a request out of a pasted error.
export function Command({ places, close }: { places: Entry[]; close: () => void }) {
  const { may, ask } = useControl()
  const [text, setText] = useState('')
  const search = useDeferredValue(text.trim()), marked = useMarked(search)
  const found = requestIn(text)
  const wanted = search.length > 1 && !found
  const look = (from: string) => wanted && `${from}${query({ search, limit: 5 })}` as const
  const keys = useGet<Page<Key>>(look('keys'), { keep: true }), projects = useGet<Page<Project>>(look('projects'), { keep: true }), people = useGet<Page<Person>>(may('see_all') && look('people'), { keep: true })
  const go = (hash: string) => () => { close(); location.hash = hash }
  const pages = places.filter(p => p.label.toLowerCase().includes(search.toLowerCase()))
  const row = (id: string, Icon: LucideIcon, label: string, about: string | undefined, run: () => void) => <Menu.Item key={id} value={id} onSelect={run}><Icon /><span className="grow truncate">{label}</span>{about && <small>{about}</small>}</Menu.Item>
  return <Dialog open onOpenChange={open => { if (!open) close() }}><DialogContent className="modal command" aria-describedby={undefined}><DialogTitle className="sr-only">Search</DialogTitle>
    <Menu {...marked} shouldFilter={false} loop label="Search">
      <div className="command-field"><Search aria-hidden /><Menu.Input autoFocus value={text} onValueChange={setText} placeholder="Search or paste an error" /></div>
      <Menu.List>
        <Menu.Empty>{wanted && keys.isFetching ? 'Searching…' : 'Nothing found.'}</Menu.Empty>
        {found && row(found, ScrollText, 'Open the request', found, go(`requests/${found}`))}
        {!found && pages.map(({ to, label, icon }) => row(`page ${to}`, icon, label, undefined, go(to)))}
        {!found && 'connect a computer'.includes(search.toLowerCase()) && may('manage_own') && row('connect', Plug, 'Connect a computer', undefined, () => { close(); ask({ kind: 'connectMe' }) })}
        {!found && 'documentation'.includes(search.toLowerCase()) && row('docs', BookOpen, 'Documentation', undefined, () => { close(); window.open('/docs', '_blank', 'noreferrer') })}
        {wanted && <>
          {keys.data?.items.map(k => row(k.id, KeyRound, k.name, k.owner.name === k.name ? 'Key' : k.owner.name, go(`keys/${k.id}`)))}
          {projects.data?.items.map(p => row(`project ${p.id}`, FolderOpen, p.name, 'Project', go(`projects/${p.id}`)))}
          {people.data?.items.map(p => row(p.id, UserRound, p.name, p.active ? p.email : 'Suspended', go(`people/${p.id}`)))}</>}
      </Menu.List>
    </Menu>
  </DialogContent></Dialog>
}
