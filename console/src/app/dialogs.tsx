import type { ComponentProps } from 'react'
import type { Account, Alias, Device, Key, Model, Person, Project, Provider, Whose } from '@/api/types'
import type { What } from '@/lib/access'
import { ShownKey } from '@/keys/copy'
import { DeleteKey, Record, Rename, TurnOff } from '@/keys/ask'
import { Connect, ConnectMe } from '@/keys/connect'
import { NewKey } from '@/keys/new-key'
import { LimitDialog, type Holding } from '@/limits/limit'
import { BlockPerson, InviteDialog, Suspend } from '@/people/people'
import { AccessDialog } from '@/providers/access'
import { AliasDialog } from '@/providers/aliases'
import { AccountDialog, Connection, DeleteProvider } from '@/providers/provider-asks'
import { FormatDialog, Formats } from '@/providers/format'
import { PriceDialog } from '@/providers/price'
import { BlockProject, DeleteProject, Members, NewProject, Payer, Repository } from '@/projects/projects'

export type Subject = { kind: 'connectMe' | 'newProject' | 'invite' } | { kind: 'connect'; id: string; device?: Device } | { kind: 'secret'; name: string; secret: string } | { kind: 'price'; model: string } | { kind: 'format'; of: Model } | { kind: 'formats'; of: Provider } | { kind: 'alias'; of?: Alias; first?: Model[] } | { kind: 'account'; provider: Provider; of?: Account } | { kind: 'connection' | 'deleteProvider' | 'renameProvider'; of: Provider } | { kind: 'newKey'; owner?: ComponentProps<typeof NewKey>['owner'] } | { kind: 'limit'; of: Holding } | { kind: What; of: Whose }
  | { kind: 'renameKey' | 'record' | 'turnOff' | 'deleteKey'; of: Key }
  | { kind: 'renameProject' | 'members' | 'payer' | 'repository' | 'blockProject' | 'deleteProject'; of: Project } | { kind: 'blockPerson' | 'suspend'; of: Person }
// Everything that asks before it changes. Any page can open one.
export function Dialogs({ subject: s, close }: { subject: Subject; close: () => void }) {
  switch (s.kind) {
    case 'connectMe': return <ConnectMe close={close} />
    case 'connect': return <Connect id={s.id} device={s.device} close={close} />
    case 'price': return <PriceDialog model={s.model} close={close} />
    case 'format': return <FormatDialog of={s.of} close={close} />
    case 'formats': return <Formats of={s.of} close={close} />
    case 'alias': return <AliasDialog of={s.of} first={s.first} close={close} />
    case 'account': return <AccountDialog provider={s.provider} of={s.of} close={close} />
    case 'connection': return <Connection of={s.of} close={close} />
    case 'renameProvider': return <Rename path={`providers/${s.of.id}`} name={s.of.name} close={close} />
    case 'deleteProvider': return <DeleteProvider of={s.of} close={close} />
    case 'newKey': return <NewKey owner={s.owner} close={close} />
    case 'limit': return <LimitDialog of={s.of} close={close} />
    case 'providers': case 'models': return <AccessDialog what={s.kind} of={s.of} close={close} />
    case 'renameKey': return <Rename path={`keys/${s.of.id}`} name={s.of.name} close={close} />
    case 'secret': return <ShownKey name={s.name} secret={s.secret} close={close} />
    case 'record': return <Record of={s.of} close={close} />
    case 'turnOff': return <TurnOff of={s.of} close={close} />
    case 'deleteKey': return <DeleteKey of={s.of} close={close} />
    case 'newProject': return <NewProject close={close} />
    case 'renameProject': return <Rename path={`projects/${s.of.id}`} name={s.of.name} close={close} />
    case 'members': return <Members of={s.of} close={close} />
    case 'payer': return <Payer of={s.of} close={close} />
    case 'repository': return <Repository of={s.of} close={close} />
    case 'blockProject': return <BlockProject of={s.of} close={close} />
    case 'deleteProject': return <DeleteProject of={s.of} close={close} />
    case 'invite': return <InviteDialog close={close} />
    case 'blockPerson': return <BlockPerson of={s.of} close={close} />
    case 'suspend': return <Suspend of={s.of} close={close} />
  }
}
