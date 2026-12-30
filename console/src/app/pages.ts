import type { PageName } from './route'
import { later } from './later'

export const Setup = later(async () => (await import('@/setup/setup')).SetupAccount)
export const SetupSteps = later(async () => (await import('@/setup/setup')).SetupSteps)
export const SignIn = later(async () => (await import('@/setup/sign-in')).SignIn)
export const Join = later(async () => (await import('@/setup/sign-in')).Join)
export const OneTimeLink = later(async () => (await import('@/setup/sign-in')).OneTimeLink)
export const Dialogs = later(async () => (await import('./dialogs')).Dialogs)
export const Command = later(async () => (await import('./command')).Command)
export const MoreMenu = later(async () => (await import('./more')).MoreMenu)
export const RequestSheet = later(async () => (await import('@/requests/request-sheet')).RequestSheet)
const Overview = later(async () => (await import('@/overview/overview')).Overview)
export const pages = {
  overview: Overview, connect: Overview,
  requests: later(async () => (await import('@/requests/requests')).Requests), usage: later(async () => (await import('@/usage/usage')).Usage), keys: later(async () => (await import('@/keys/keys')).KeysPage),
  projects: later(async () => (await import('@/projects/projects')).ProjectsPage), people: later(async () => (await import('@/people/people')).PeoplePage), providers: later(async () => (await import('@/providers/providers')).Providers),
  settings: later(async () => (await import('@/settings/settings')).Settings), me: later(async () => (await import('@/me/me')).Me),
} satisfies Partial<Record<PageName, unknown>>
export const pageOf = (page: PageName) => page in pages ? pages[page as keyof typeof pages] : pages.overview
