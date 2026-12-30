import { Suspense, useEffect, useState } from 'react'
import { useGateway, useSession, useSilent } from '@/api/client'
import { Unopened } from '@/setup/closed'
import { Loading, Said } from '@/ui'
import { ControlContext, type Control, type Message } from './control'
import type { Subject } from './dialogs'
import { Safe } from './later'
import { Dialogs, Join, OneTimeLink, pageOf, RequestSheet, Setup, SetupSteps, SignIn } from './pages'
import { closeRequest, useRoute, useTop, type Route } from './route'
import { Shell } from './shell'

export function App() { return <Safe><Suspense fallback={null}><Entrance /></Suspense></Safe> }
// Who is here decides everything: the first start, the sign-in page or the console.
function Entrance() {
  const route = useRoute()
  const { data: session, error, refetch } = useSession()
  const silent = useSilent()
  useEffect(() => { if (session) document.title = session.name }, [session])
  if (!session) return <Unopened silent={silent} error={error} retry={() => void refetch()} />
  // A link is meant for whoever opens it, even where somebody else is signed in.
  if (route.page === 'join' && route.rest[0]) return <Join code={route.rest[0]} name={session.name} ways={session.ways} />
  if (route.page === 'login' && route.rest[0]) return <OneTimeLink code={route.rest[0]} name={session.name} />
  if (session.me) return <Console route={route} />
  if (session.ways.setup) return <Setup code={route.page === 'setup' ? route.rest[0] : undefined} />
  return <SignIn session={session} route={route} />
}
function Console({ route }: { route: Route }) {
  const { data: state, error, refetch } = useGateway()
  const [message, say] = useState<Message>()
  const [subject, ask] = useState<Subject>()
  const silent = useSilent()
  useTop(route)
  if (!state) return <Unopened silent={silent} error={error} retry={() => void refetch()} />
  const Page = pageOf(route.page)
  const control: Control = { state, zone: state.time_zone, may: what => state.me.may.includes(what), say, ask }
  return <ControlContext value={control}>
    {route.page === 'setup' ? <SetupSteps step={route.rest[0] === 'request' ? 'request' : 'provider'} /> : <Shell page={route.page} silent={silent}>
      <Safe key={route.page}><Suspense fallback={<section><Loading rows={6} /></section>}><Page route={route} /></Suspense></Safe></Shell>}
    {/* Its own page knows more about it: how often it was repeated. */}
    {route.request && route.page !== 'requests' && <Suspense fallback={null}><RequestSheet key={route.request} id={route.request} close={closeRequest} /></Suspense>}
    {subject && <Suspense fallback={null}><Dialogs key={JSON.stringify(subject)} subject={subject} close={() => ask(undefined)} /></Suspense>}
    {route.page === 'connect' && !subject && <Opened run={() => ask({ kind: 'connectMe' })} />}
    {message && <Said key={message.text} message={message} dismiss={() => say(undefined)} />}
  </ControlContext>
}
// `#connect` is a link from the documentation: the window opens and the address goes back to a page.
function Opened({ run }: { run: () => void }) {
  useEffect(() => { run(); location.replace('#overview') }, [])
  return null
}
