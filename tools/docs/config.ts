import { join } from 'node:path'

/** REPO points the engine at another checkout: its docs/ are built, checked and written to its out/. */
const root = process.env.REPO ?? join(import.meta.dir, '../..')

export type Language = 'en' | 'ru'
export type Config = typeof config
export const config = {
  name: 'Intersection',
  /** docs/en and docs/ru hold the same pages. The first language has the short addresses: /docs/limits and /docs/ru/limits. */
  languages: ['en', 'ru'] as Language[],
  base: '/docs',
  /** A public site has no installation behind it: the reader types the address in, and nothing can be sent from a page. */
  public: false,
  /** The whole address of a public site, for example https://docs.example.com. Search engines need it. */
  origin: '',
  root,
  content: join(root, 'docs'),
  out: join(root, 'out/docs'),
  /** The program is asked for its reasons, settings, metrics and API, so the site cannot disagree with the version it ships with. */
  program: join(root, 'out/ix-facts'),
  /** Colours, distances and the mark are the console's own. */
  console: join(root, 'console'),
  presets: join(root, 'config/presets.json'),
  /** What a setup file for `ix apply` may hold. */
  setup: join(root, 'config/apply.schema.json'),
  facts: join(import.meta.dir, 'facts'),
  /** Russian for what the program prints in English. */
  dictionary: join(import.meta.dir, 'words/program.ru.json'),
  /** Where a reader can correct a page, for example https://github.com/OWNER/REPOSITORY/edit/main/docs/. Empty: no such link. */
  edit: '',
  repository: 'https://github.com/CoolThingsInc/intersection',
  /** What a messenger shows next to a link to a public site. */
  social: join(root, '.github/social.png'),
  /** The menu in reading order, titles of the groups are in words/. A page in a subfolder belongs to the index of that folder. */
  menu: {
    start: ['index', 'quick-start', 'compare', 'how-it-works'],
    use: ['connect', 'backend', 'errors/index'],
    recipes: ['recipes/team', 'recipes/products', 'recipes/customers', 'recipes/accounts', 'recipes/local-models'],
    manage: ['providers', 'keys', 'limits', 'usage', 'people', 'sso/index', 'telemetry'],
    run: ['install', 'setup-file', 'proxy', 'upgrade', 'security', 'troubleshoot'],
    reference: ['reference', 'api'],
  } as Record<string, string[]>,
  /** What the pages are written with. The site shows its own address and the reader's own key instead. */
  written: { address: 'https://ix.example.com', secret: 'sk-ix-…' },
  /** Places of the console that the site itself leads to. */
  places: { requests: '/#requests/', keys: '/#keys', start: '/' },
  /** Screens a page may link to: [Keys](https://ix.example.com/#keys) opens the reader's own console. */
  screens: ['overview', 'connect', 'keys', 'requests', 'usage', 'projects', 'people', 'providers', 'providers/models', 'providers/aliases', 'me', 'settings', ...['sign-in', 'members', 'tokens', 'notifications', 'telemetry', 'storage', 'backups', 'audit'].map(part => `settings/${part}`)],
  headers: { project: 'x-ix-project', request: 'x-ix-request-id', reason: 'x-ix-reason' },
}

/** The same pages for a site of their own, `mise run docs-public`. */
export const publicConfig: Config = { ...config, base: process.env.DOCS_BASE ?? '', origin: process.env.DOCS_ORIGIN ?? '', public: true, edit: `${config.repository}/edit/main/docs/`, out: join(root, 'out/docs-public') }
