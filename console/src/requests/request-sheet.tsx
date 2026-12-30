import { useQuery } from '@tanstack/react-query'
import { Check, ChevronDown, ChevronUp, CircleAlert, CircleStop, Download, LoaderCircle, X } from 'lucide-react'
import { Fragment, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Failure, isSilent, readText, useGet, useSend } from '@/api/client'
import { useRequest } from '@/api/requests'
import type { AccessRule, Key, Limit, Overview, Project, Provider, RequestDetail, Role } from '@/api/types'
import { useControl } from '@/app/control'
import { to } from '@/app/route'
import { inDays } from '@/keys/menu'
import { endOf } from '@/keys/status'
import { allowing, isWider } from '@/lib/access'
import { pathOf } from '@/limits/limit'
import { save } from '@/lib/save'
import { fullTime, startedAt, until } from '@/lib/time'
import { count, duration, filled, formatNames, listed } from '@/lib/words'
import { Button, CopyButton, IconButton, Loading, Notice, Segments, Snippet, Status } from '@/ui'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/ui/kit/dialog'
import { useReturnFocus } from '@/ui/modal'
import { useNow } from '@/ui/now'
import { causeFor, causeOf, closedAt, closedTo, costOf, isList, isPage, listName, resultOf, worksAgain, timesOf, type Folded } from './cause'

function Line({ label, children }: { label: string; children: ReactNode }) {
  return children === null || children === false || children === undefined || children === '' ? null : <div className="property"><span>{label}</span><span>{children}</span></div>
}
type Owner = { limits: Limit[]; access: AccessRule | null; blocked: boolean; active?: boolean; role?: Role }
// Whether what stopped the request still stands, and one button that removes exactly that.
function useFix(r: RequestDetail) {
  const { may, ask, say, zone, state: { me } } = useControl()
  const send = useSend(), sees = may('see_all')
  const { fix } = causeFor(r)
  const limit = r.error?.limit, value = r.error?.value, model = value ?? `${r.provider}/${r.model}`
  const all = may('manage_all')
  const { data: key } = useGet<Key>(!!r.key && (['turnOn', 'extend', 'allow', 'price'].includes(fix ?? '') || !sees && fix === 'unblock') && `keys/${r.key.id}`)
  const { data: owner } = useGet<Owner>(!!r.owner && (fix === 'unblock' || fix === 'restore' || (fix === 'price' || fix === 'allow') && r.owner.kind === 'person') && sees && pathOf(r.owner))
  const { data: holder } = useGet<{ limits: Limit[] }>(fix === 'raise' && !!limit && (sees || limit.scope !== 'person') && pathOf({ kind: limit.scope, id: limit.id }))
  // People are closed to a member, and one's own limits are on Overview.
  const { data: mine } = useGet<Overview>(!sees && (fix === 'raise' && limit?.scope === 'person' || fix === 'price' && r.owner?.kind === 'person') && 'overview?period=30d')
  const { data: named } = useGet<{ id: string; name: string; limits: Limit[]; access: AccessRule | null }>((fix === 'price' || fix === 'allow') && !!r.project && `projects/${r.project.id}`)
  const { data: providers } = useGet<Provider[]>(fix === 'allow' && sees && 'providers')
  // In the order in which the gateway looks for a money limit.
  const limited = ([[r.key, key], [r.owner, owner ?? mine?.mine], [r.project, named]] as const).find(([, has]) => has?.limits.some(l => l.unit === 'nusd'))?.[0]?.name
  const project = useGet<unknown>(fix === 'project' && r.owner?.kind === 'person' && !!value && `projects/${encodeURIComponent(value)}`)
  const { data: ended } = useGet<Project>(fix === 'extendProject' && !!r.project && `projects/${r.project.id}`)
  const models = useGet<{ id: string; price: unknown }[]>((fix === 'price' || fix === 'models') && 'models')
  const patch = (path: string, body: object) => () => send.mutate({ method: 'PATCH', path, body })
  const titled = (id?: string) => providers?.find(p => p.id === id)?.name ?? id
  const own = !!key && (all || may('manage_own') && key.owner.id === me.id)
  let stands: boolean | undefined, button: [string, () => void] | undefined, link: [string, string] | undefined, still: string | undefined
  switch (fix) {
    case 'turnOn': stands = key && !key.enabled; if (own) button = ['Turn on', patch(`keys/${key!.id}`, { enabled: true })]; break
    case 'extend': stands = key && key.state === 'expired'; if (own) button = ['Extend for 30 days', patch(`keys/${key!.id}`, { expires_at: inDays(30) })]; break
    case 'extendProject': stands = ended && !!endOf(ended, zone).ended; if (all && ended) button = ['Extend for 30 days', patch(`projects/${ended.id}`, { expires_at: inDays(30) })]; break
    case 'allow': {
      const now = r.error?.now
      if (!now || now.open) { if (now) stands = false; break }
      // Whoever stands in the way now may be somebody else than then.
      const { whose: of, list } = now, then = r.error?.whose, provider = titled(now.value.split('/')[0])
      // What can be done about it is said together with it.
      if (of.kind === 'key' && !key || of.kind === 'project' && !named || of.kind === 'person' && sees && !owner) break
      stands = true
      if (then?.kind !== of.kind || then.id !== of.id || now.value !== value) still = ` ${then ? 'Now ' : ''}${now.reason === 'provider_blocked' ? provider : now.value} is closed to ${closedTo(of)}.`
      const rule = { key, person: owner?.access, project: named?.access, settings: null }[of.kind]
      // Everybody would get what opens in the settings, so there it is not one click.
      if (of.kind === 'settings') {
        if (all && r.owner) { const { kind, id, name } = r.owner; button = [`${list === 'providers' ? 'Providers' : 'Models'} of ${name}`, () => ask({ kind: list, of: { kind, id, name } })] }
        if (may('manage_settings')) link = ['Open settings for members', '#settings/members']
      } else if (of.kind === 'key' ? own : of.kind === 'project' ? all : may('manage_people') && !!owner && (owner.role !== 'owner' || may('manage_settings'))) {
        const some = rule?.providers?.some(p => p.id === now.value.split('/')[0])
        // Without that list the rule has changed since, and the next answer says so.
        const wider = rule?.[list] && isWider(now, { providers: rule.providers, models: rule.models })
        if (wider) button = [`Models of ${of.name}`, () => ask({ kind: 'models', of })]
        else if (rule?.[list]) button = [list === 'providers' ? `Allow ${some ? `all accounts of ${provider}` : provider}` : now.value.includes('/') ? 'Allow this model' : `Allow all models of ${provider}`, patch(pathOf({ kind: of.kind, id: of.id }), allowing(now, { providers: rule.providers, models: rule.models }))]
      }
      else if (sees || of.kind !== 'person') link = [`Open ${of.name}`, `#${pathOf({ kind: of.kind, id: of.id })}`]
      break
    }
    case 'unblock': stands = owner ? owner.blocked : key && key.state === 'owner_blocked'; if (all && r.owner) button = ['Unblock', patch(pathOf(r.owner), { blocked: false })]; break
    case 'restore': stands = owner && owner.active === false; if (may('manage_people') && r.owner) button = ['Open the person', () => { location.hash = pathOf(r.owner!) }]; break
    case 'raise': { const limits = (holder ?? mine?.mine)?.limits, now = limits?.find(l => l.unit === limit?.unit && l.period === limit.period && (l.only ?? null) === (limit.only ?? null) && !!l.each === !!limit.each); stands = limits && !!now && filled(now) >= 1; if (limit && (all || limit.scope === 'key' && may('manage_own') && r.owner?.id === me.id)) button = ['Raise limit', () => ask({ kind: 'limit', of: { kind: limit.scope, id: limit.id, name: limit.name } })]; break }
    case 'price': stands = models.data && !models.data.find(m => m.id === model)?.price; if (may('manage_providers')) button = ['Set a price', () => ask({ kind: 'price', model })]; break
    case 'project': stands = project.data ? false : project.error instanceof Failure && project.error.status === 404 ? true : undefined
      if (all && value) button = ['Create project', () => send.mutate({ method: 'POST', path: 'projects', body: { name: value, id: value } }, { onSuccess: () => say({ text: `${value} is a project now` }) })]; break
    case 'models': { stands = models.data && !models.data.some(m => m.id === model || m.id.endsWith(`/${model}`)); const at = closedAt(r); button = at && may('manage_providers') ? ['Open provider', () => { location.hash = `providers/${at}` }] : ['See the models', () => { location.hash = 'providers/models' }]; break }
    case 'provider': if (may('see_all') && r.provider) button = ['Open provider', () => { location.hash = `providers/${r.provider}` }]; break
  }
  return { stands, button: stands || fix === 'provider' ? button : undefined, link: stands ? link : undefined, still, send, fix, known: { limited, provider: titled(r.provider ?? value?.split('/')[0]) } }
}
function Cause({ of: r }: { of: RequestDetail }) {
  const { zone, state } = useControl()
  const { stands, button, link, still, send, fix, known } = useFix(r)
  const { text, tone } = resultOf(r), cause = causeFor(r), said = r.error?.message, status = r.attempts.at(-1)?.http_status
  // Nothing but the provider's own words tells what was wrong.
  const alone = !!said && !isPage(said) && !cause.found && /^provider_(rejected|failed)$/.test(r.reason ?? '')
  return <div className="cause" data-tone={stands === false ? undefined : tone}>
    {/* Without a model the title says it already. */}
    {(r.model || isList(r)) && <h3>{r.status === 'failed' && stands !== false && <CircleAlert aria-hidden />}{said ? cause.short : text}</h3>}
    {!alone && <p>{cause.say(r, zone, known)}{still}{stands && worksAgain(r, zone)}</p>}
    {said && <div className="answer"><span>{r.provider ?? 'The provider'} answered{status && ` ${status}`}{isPage(said) && ' with a web page instead of a reason'}</span><Snippet block value={said} label="Copy the provider’s message" /></div>}
    {stands === false && <p role="status" className="cause-fixed"><Check aria-hidden />{fix === 'allow' ? 'Access is open now.' : 'This is fixed.'} Send the request again.</p>}
    {stands && !button && fix !== 'provider' && <p>{state.ask.length ? `${listed.format(state.ask)} can change this.` : 'Owners and admins can change this.'}</p>}
    {send.isError && <Notice error={send.error} />}
    {(button || link) && <div className="flex flex-wrap gap-2 max-w-full">{button && <Button className="max-w-full" variant={fix === 'provider' ? 'outline' : 'default'} disabled={send.isPending} onClick={button[1]}>{send.isPending && <LoaderCircle className="animate-spin" />}<span className="truncate">{button[0]}</span></Button>}{link && <Button variant="outline" className="max-w-full" asChild><a href={link[1]}><span className="truncate">{link[0]}</span></a></Button>}</div>}
    {stands && !button && fix !== 'provider' && <CopyLink />}
  </div>
}
function CopyLink() {
  const { say } = useControl()
  return <Button variant="outline" onClick={() => void navigator.clipboard.writeText(location.href).then(() => say({ text: 'The link is copied' }))}>Copy link for them</Button>
}
function RecordedText({ of: { id, text, key } }: { of: RequestDetail }) {
  const { zone, ask } = useControl()
  const [part, show] = useState<'request' | 'answer'>()
  const { data: current } = useGet<Key>(!!key && text.state !== 'recorded' && `keys/${key.id}`)
  // Every opening is written to the audit log, so nothing is read in advance or twice.
  const body = useQuery({ queryKey: ['text', id, part], enabled: !!part, staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false, refetchInterval: false, queryFn: async ({ signal }) => pretty(await readText(`requests/${id}/text/${part}`, { signal })) })
  if (text.state !== 'recorded') return <section className="sheet-section"><Line label="Text">{text.state === 'expired' ? 'Deleted' : 'Not recorded'}</Line>
    {current && !current.recording_until && <Button variant="outline" className="mt-2" onClick={() => ask({ kind: 'record', of: current })}>Record next requests</Button>}</section>
  return <section className="sheet-section">
    <Line label="Text">Recorded{text.expires_at && `, kept until ${until(text.expires_at, zone)}`}</Line>
    <div className="mt-2"><Segments label="Text" options={{ request: 'Show request', answer: 'Show answer' }} value={part ?? '' as 'request'} choose={show} /></div>
    {part && (body.data === undefined ? body.error ? <div className="mt-3"><Notice error={body.error} /></div> : <div className="mt-3"><Loading rows={2} /></div> : <>
      <pre className="recorded" tabIndex={0}>{body.data}</pre>
      <div className="flex justify-end gap-1"><CopyButton value={body.data} label="Copy" /><IconButton label="Download" onClick={() => save(`${id}-${part}.json`, body.data)}><Download /></IconButton></div></>)}
  </section>
}
function pretty(text: string) { try { return JSON.stringify(JSON.parse(text), null, 2) } catch { return text } }
function Id({ label, value }: { label: string; value: string | null }) {
  return value ? <div className="property"><span>{label}</span><span className="copied"><code>{value}</code><CopyButton value={value} label={`Copy ${label}`} /></span></div> : null
}
// An error text leads here even when its request was only counted.
function NotKept({ reason }: { reason: string }) {
  const { may, state } = useControl()
  return <div className="cause" data-tone="danger"><h3><CircleAlert aria-hidden />{causeOf(reason).short}</h3>
    <p>The gateway refused this request, but there is no record of it. Of many refusals in a minute it keeps only the first ones, and nothing longer than {state.retention_days} days.{!may('see_all') && ' It may also belong to somebody else.'}</p>
    <div className="flex flex-wrap gap-2"><Button variant="outline" asChild><a href="#requests?status=failed">Failed requests</a></Button><Button variant="ghost" asChild><a href={`/docs/errors/${reason}`} target="_blank" rel="noreferrer">What it means</a></Button></div></div>
}
// `turn`: to the row above and below in the list that it was opened from.
type Turn = { newer?: string; older?: string; to: (id: string) => void }
export function RequestSheet({ id, run, reason, turn, close }: { id: string; run?: Folded; reason?: string; turn?: Turn; close: () => void }) {
  const { zone, may, ask, say, state } = useControl()
  const send = useSend()
  const { data: r, row, error, refetch } = useRequest(id)
  const now = useNow(row?.status === 'running')
  const restoreFocus = useReturnFocus()
  const step = (to?: string) => to && turn?.to(to)
  // Read before they are asked for, so that the window does not blink on the way.
  useRequest(turn?.newer)
  useRequest(turn?.older)
  const keys = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest('input, textarea, select, [role=menu]')) return
    if (e.key === 'j') step(turn?.older); else if (e.key === 'k') step(turn?.newer)
  }
  const all = may('see_all'), running = r?.status === 'running'
  // The accounts of one model need no name of it: that is the title.
  const several = new Set(r?.attempts.map(a => `${a.provider}/${a.model}`)).size > 1
  const link = (hash: string, name: string) => <a className="link" href={hash}>{name}</a>
  const failed = !!row && row.status !== 'ok' && row.status !== 'running'
  const missing = error instanceof Failure && error.status === 404
  return <Dialog open onOpenChange={open => !open && close()}>
    <DialogContent className="sheet" onKeyDown={keys} onCloseAutoFocus={restoreFocus} onOpenAutoFocus={e => { e.preventDefault(); (e.target as HTMLElement).querySelector<HTMLElement>('[data-heading]')?.focus() }}>
      <div className="sheet-head"><div className="min-w-0 grow"><DialogTitle data-heading tabIndex={-1} className="dialog-title break-words">{row?.model ?? (row && isList(row) ? listName : row && failed ? resultOf(row).text : 'Request')}</DialogTitle>
        <DialogDescription className="text-muted text-label">{row ? fullTime(row.started_at, zone) : id}</DialogDescription></div>
        {turn && <div className="flex"><IconButton label="Previous (K)" aria-disabled={!turn.newer} onClick={() => step(turn.newer)}><ChevronUp /></IconButton><IconButton label="Next (J)" aria-disabled={!turn.older} onClick={() => step(turn.older)}><ChevronDown /></IconButton></div>}
        <DialogClose asChild><IconButton label="Close"><X /></IconButton></DialogClose></div>
      {!r && (missing && reason && /^[a-z_]{3,40}$/.test(reason) ? <NotKept reason={reason} /> : error && !isSilent(error) ? <Notice error={missing ? new Error(`No request with this ID in the last ${state.retention_days} days${all ? '' : ' among yours'}.`) : error} retry={missing ? undefined : () => void refetch()} /> : <Loading rows={5} />)}
      {r && <Fragment key={r.id}>
        {r.status !== 'ok' && !running && <Cause of={r} />}
        <section className="sheet-section">
          {running && <><Line label="Running">{Math.max(0, Math.round((now - Date.parse(r.started_at)) / 1000))} s</Line>
            {(may('manage_all') || may('manage_own') && r.owner?.id === state.me.id) && <Button variant="outline" className="mt-2 mb-2" disabled={send.isPending} onClick={() => send.mutate({ method: 'POST', path: `requests/${r.id}/stop` }, { onSuccess: () => say({ text: 'Stopped' }), onError: e => say({ text: e.message, failed: true }) })}><CircleStop />Stop</Button>}</>}
          <Line label="Key">{r.key ? link(`#keys/${r.key.id}`, r.key.name) : 'Unknown'}</Line>
          {all && r.owner?.kind === 'person' && <Line label="Person">{link(`#people/${r.owner.id}`, r.owner.name)}</Line>}
          {r.project && <Line label="Project">{link(`#projects/${r.project.id}`, r.project.name)}{r.pays_alone && <small className="block">Only its limit was used</small>}</Line>}
          {r.asked && r.asked !== r.model && <Line label="Asked for">{r.asked}</Line>}
          <Line label="Provider">{r.provider && <>{all ? link(`#providers/${r.provider}`, r.provider) : r.provider}{all && r.attempts.length === 1 && `, ${r.attempts[0].account.name}`}</>}{failed && !r.attempts.length && <small className="block">The request did not get there</small>}</Line>
          <Line label="Program">{r.client}</Line>
          <Line label="Session">{r.session && link(to('requests', { group: 'session', of: r.session }), 'All its requests')}</Line>
          <Line label="Request">{`${r.method} ${r.path}`}</Line>
          <Line label="Translated">{r.translated && <>To {formatNames[r.translated.format]}{!!r.translated.dropped.length && <small className="block">Without {listed.format(r.translated.dropped)}</small>}</>}</Line>
          <Line label="Status">{r.http_status}</Line>
          {run && <Line label="Repeated">{count(timesOf(run))} times in a row, first at {startedAt((run.same.at(-1) ?? run.row).started_at, zone)}{timesOf(run) > run.same.length + 1 && <small className="block">{count(timesOf(run) - run.same.length - 1)} of them were only counted</small>}</Line>}
        </section>
        {r.attempts.length > 1 && <section className="sheet-section"><h3>Attempts</h3><ol className="attempts">{r.attempts.map((a, i) => { const at = `${a.provider}/${a.model}`, last = r.attempts[i - 1]; const { text, tone } = a.reason ? resultOf({ status: 'failed', reason: a.reason, http_status: a.http_status }) : { text: running ? 'Running' : 'OK', tone: 'positive' as const }
          return <li key={i}>{several && at !== (last && `${last.provider}/${last.model}`) && <small>{at}</small>}<span className="truncate">{a.account.name}</span><Status tone={tone}>{text}</Status><span className="num text-muted">{a.ms ? duration(a.ms) : ''}</span></li> })}</ol></section>}
        {!running && <section className="sheet-section">
          <Line label="Gateway took">{r.trace.sent !== null && (r.trace.sent < .1 ? '<0.1 ms' : `${r.trace.sent.toFixed(1)} ms`)}</Line>
          <Line label="First token after">{r.trace.first_token !== null ? duration(r.trace.first_token) : r.first_byte_ms !== null && r.status === 'ok' && duration(r.first_byte_ms)}</Line>
          <Line label="Duration">{r.duration_ms !== null && duration(r.duration_ms)}</Line></section>}
        {!running && !isList(r) && (r.tokens || r.price) && <Cost of={r} price={() => ask({ kind: 'price', model: `${r.provider}/${r.model}` })} />}
        <section className="sheet-section"><Id label="ID" value={r.id} /><Id label="Provider ID" value={r.provider_request_id} /></section>
        {may('read_text') && !running && <RecordedText of={r} />}
      </Fragment>}
    </DialogContent>
  </Dialog>
}
function Cost({ of: r, price: ask }: { of: RequestDetail; price: () => void }) {
  const { may } = useControl()
  const { tokens: t, price } = r
  const none = price && !price.match && !price.estimated
  const kinds = t ? [['Input', t.input], ['From cache', t.cache_read], ['Written to cache', t.cache_write], ['Images in', t.image_input], ['Output', t.output], ['Images out', t.image_output], ['Searches', t.searches], ['Sound in', t.audio_input], ['Sound out', t.audio_output], ['Sound', t.audio_ms], ['Letters', t.characters]] as const : []
  return <section className="sheet-section">
    {r.status === 'failed' && !!r.attempts.length && !kinds.some(([, n]) => n) && <Line label="Input">Not counted, the request failed</Line>}
    {kinds.map(([label, n]) => !!n && <Line key={label} label={label}>{label === 'Sound' ? duration(n) : count(n)}{label === 'Output' && !!t?.reasoning && <small className="block">{count(t.reasoning)} for reasoning</small>}</Line>)}
    <Line label="Cost">{r.cost_nusd === null ? none ? <span className="text-warning">No price</span> : 'Unknown' : <>{(price?.temporary || price?.approx) && '≈ '}{costOf(r, true)}{r.billing === 'subscription' && !!r.cost_nusd && ' on subscription'}</>}</Line>
    {none && may('manage_providers') && <Button variant="outline" className="mt-2" onClick={ask}>Set a price</Button>}
  </section>
}
