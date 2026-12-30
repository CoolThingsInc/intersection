import { clock, dayOf, ownZone, plusDays, startOf } from './calendar'

const shortDate = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' })
export const dayName = (date: string) => shortDate.format(new Date(date))
// `15:00` today, `Jan 1` later, by the clock of the installation.
export function until(at: string, zone: string, now = Date.now()) {
  const date = dayOf(Date.parse(at), zone)
  return date === dayOf(now, zone) ? clock(Date.parse(at), zone) : dayName(date)
}
// The same as part of a sentence, with the hour while it matters: `today at 15:00`, `tomorrow at 09:00`, `on Jan 1`.
export function onDay(at: string, zone: string, now = Date.now()) {
  const moment = Date.parse(at), date = dayOf(moment, zone), today = dayOf(now, zone)
  return date === today ? `today at ${clock(moment, zone)}` : date === plusDays(today, 1) ? `tomorrow at ${clock(moment, zone)}` : `on ${dayName(date)}`
}
export function moment(at: string, zone: string) {
  const [when, time] = [until(at, zone), clock(Date.parse(at), zone)]
  return when === time ? `at ${time}` : `${when}, ${time}`
}
const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto', style: 'long' })
export function ago(at: string, zone: string, now = Date.now()) {
  const minutes = Math.round((Date.parse(at) - now) / 60_000)
  if (minutes === 0) return 'just now'
  if (Math.abs(minutes) < 60) return relative.format(minutes, 'minute')
  // Hours belong to today: yesterday is `yesterday`, not 25 hours ago.
  const days = Math.round((Date.parse(dayOf(Date.parse(at), zone)) - Date.parse(dayOf(now, zone))) / 86_400_000)
  return days ? relative.format(days, 'day') : relative.format(Math.round(minutes / 60), 'hour')
}
export const sentence = (text: string) => text[0].toUpperCase() + text.slice(1)
export const periods = { today: 'Today', '7d': '7 days', '30d': '30 days', month: 'This month', 'last-month': 'Last month' } as const
export type PeriodName = keyof typeof periods
// The last hour, moving on every five minutes so that a list does not begin anew at each look.
export const hourAgo = (now = Date.now()) => new Date(Math.floor(now / 300_000) * 300_000 - 3_600_000).toISOString()
export const periodOf = (name?: string) => (Object.keys(periods) as PeriodName[]).find(p => p === name)
export function rangeOf(period: PeriodName, zone: string, now = Date.now()) {
  const to = dayOf(now, zone), first = `${to.slice(0, 7)}-01`
  switch (period) {
    case 'today': return { from: to, to }
    case '7d': return { from: plusDays(to, -6), to }
    case '30d': return { from: plusDays(to, -29), to }
    case 'month': return { from: first, to }
    case 'last-month': return { from: `${plusDays(first, -1).slice(0, 7)}-01`, to: plusDays(first, -1) }
  }
}
// Hours of a day and days of a month still to come hold their place, so a bar never changes its width.
export function axisOf({ series, step, from }: { series: { at: string }[]; step: 'hour' | 'day'; from: string }, zone: string, month = false) {
  const [year, m] = from.split('-').map(Number), days = new Date(Date.UTC(year, m, 0)).getUTCDate()
  return {
    points: series.map(s => { const at = step === 'day' ? dayOf(Date.parse(s.at), zone) : s.at; return { at, label: step === 'day' ? dayName(at) : clock(Date.parse(s.at), zone) } }),
    slots: step === 'hour' ? Math.round((startOf(plusDays(from, 1), zone) - startOf(from, zone)) / 3_600_000) : month ? days : series.length,
    last: step === 'hour' ? '23:00' : month ? dayName(plusDays(from, days - 1)) : undefined,
  }
}
// `05:28:46` today, `Dec 23, 05:28` before.
export function startedAt(at: string, zone: string, now = Date.now()) {
  const moment = Date.parse(at), date = dayOf(moment, zone)
  return date === dayOf(now, zone) ? clock(moment, zone, true) : `${dayName(date)}, ${clock(moment, zone)}`
}
export function fullTime(at: string, zone: string) {
  const date = dayOf(Date.parse(at), zone)
  return `${dayName(date)}, ${date.slice(0, 4)}, ${clock(Date.parse(at), zone, true)}`
}
export const placeOf = (zone: string) => zone.split('/').at(-1)!.replaceAll('_', ' ')
// Whether the clock of the installation shows another time than the one on this desk.
export const elsewhere = (zone: string, own = ownZone(), now = Date.now()) => clock(now, zone) !== clock(now, own) || dayOf(now, zone) !== dayOf(now, own)
