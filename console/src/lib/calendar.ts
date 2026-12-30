import type { Period } from '@/api/types'

// Days, months and limits follow the clock of the installation, not of the browser. A day may have 23 or 25 hours.
const known = new Map<string, Intl.DateTimeFormat>()
function parts(at: number, zone: string) {
  let format = known.get(zone)
  if (!format) known.set(zone, format = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }))
  const found = Object.fromEntries(format.formatToParts(at).map(p => [p.type, Number(p.value)]))
  return [found.year, found.month - 1, found.day, found.hour, found.minute, found.second] as const
}
const shift = (at: number, zone: string) => Date.UTC(...parts(at, zone)) - Math.floor(at / 1000) * 1000
// The moment a clock on the wall of the installation shows this time.
function moment(shown: number, zone: string) {
  const near = shown - shift(shown, zone)
  return shown - shift(near, zone)
}
const wall = (at: number, zone: string) => new Date(at + shift(at, zone)).toISOString()
export const dayOf = (at: number, zone: string) => wall(at, zone).slice(0, 10)
export const clock = (at: number, zone: string, seconds = false) => wall(at, zone).slice(11, seconds ? 19 : 16)
export const startOf = (date: string, zone: string) => moment(Date.parse(`${date}T00:00:00Z`), zone)
export const plusDays = (date: string, days: number) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10)
export function windowOf(period: Period, now: number, zone: string): [from: number, to: number] {
  if (period === 'minute') { const from = now - now % 60_000; return [from, from + 60_000] }
  const [y, m, d, h] = parts(now, zone)
  const monday = d - (new Date(Date.UTC(y, m, d)).getUTCDay() + 6) % 7
  const [from, to] = {
    hour: [Date.UTC(y, m, d, h), Date.UTC(y, m, d, h + 1)], day: [Date.UTC(y, m, d), Date.UTC(y, m, d + 1)],
    week: [Date.UTC(y, m, monday), Date.UTC(y, m, monday + 7)], month: [Date.UTC(y, m), Date.UTC(y, m + 1)],
  }[period]
  return [moment(from, zone), moment(to, zone)]
}
export const zones = () => ['UTC', ...Intl.supportedValuesOf('timeZone').filter(z => z !== 'UTC')]
export const ownZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
