import { afterAll, expect, test } from 'bun:test'
import { chmodSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { config } from '../config'
import { build, loadSite } from '../engine/build'
import { pair } from '../engine/languages'

const root = await mkdtemp(join(tmpdir(), 'docs-check-'))
afterAll(() => rm(root, { recursive: true, force: true }))

const api = {
  tags: [{ name: 'Keys' }],
  paths: { '/api/keys': { post: { operationId: 'createKey', tags: ['Keys'], summary: 'Create a key', 'x-ix-roles': ['owner'], requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Key' } } } }, responses: { 201: { description: 'Done' } } } } },
  components: { schemas: { Key: { type: 'object', required: ['name'], properties: { name: { type: 'string', example: 'Support bot' } } } } },
}
const program = join(root, 'ix')
await Bun.write(program, `#!/bin/sh
case $1 in
  version) echo '{"version":"15"}' ;;
  reasons) echo '[{"code":"key_expired","group":"key","by":"gateway","http":403,"text":"Key A expired Dec 20. Extend it: https://gw.example.com/#requests/ixr_1?reason=key_expired"}]' ;;
  config) echo '[{"name":"IX_LISTEN","value":"9000","default":"8080","about":"Port"}]' ;;
  metrics) echo '[{"name":"ix_streams","type":"gauge","labels":[],"about":"Port"}]' ;;
  api) echo '${JSON.stringify(api)}' ;;
  *) printf 'Commands:\\n  serve  Port\\n' ;;
esac
`)
chmodSync(program, 0o755)
await Bun.write(join(root, 'program.ru.json'), JSON.stringify({ Port: 'Порт', Keys: 'Ключи', 'Create a key': 'Создать ключ' }))
await Bun.write(join(root, 'presets.json'), '[]')

const start = (title: string, table: string) => `# ${title}

[1](errors/key_expired.md#owner) [2](api.md#createKey)

\`\`\`json title="a.json" test="grep -c IX a.json" expect="1"
{ "url": "https://ix.example.com", "IX": 1 }
\`\`\`

<!-- gen:settings -->

${table}

<!-- /gen -->`
const good = {
  'en/index.md': start('Start', '| Variable | Default | What it is |\n| --- | --- | --- |\n| `IX_LISTEN` | `8080` | Port |'),
  'ru/index.md': start('Начало', '| Переменная | По умолчанию | Что это |\n| --- | --- | --- |\n| `IX_LISTEN` | `8080` | Порт |'),
  'en/api.md': '# API\n\n<!-- gen:api -->\n\n### Keys {#keys}\n\n| Call | What it does | Who may |\n| --- | --- | --- |\n| `POST /api/keys` | Create a key | Owner |\n\n<!-- /gen -->',
  'ru/api.md': '# API\n\n<!-- gen:api -->\n\n### Ключи {#keys}\n\n| Вызов | Что делает | Кому можно |\n| --- | --- | --- |\n| `POST /api/keys` | Создать ключ | Owner |\n\n<!-- /gen -->',
  'en/errors/key_expired.md': '# Expired\n\n## If you are the owner {#owner}\n\nExtend it.\n\n```http send\nGET https://ix.example.com/v1/models\n```',
  'ru/errors/key_expired.md': '# Срок вышел\n\n## Если вы владелец {#owner}\n\nПродлите.\n\n```http send\nGET https://ix.example.com/v1/models\n```',
}
type File = keyof typeof good

/** Builds the small site above after some of its files have changed. `agreed`: somebody has said that both languages still mean the same. */
async function site(changes: Partial<Record<File, string | undefined>> = {}, agreed = false, options: Partial<typeof config> = {}) {
  const folder = await mkdtemp(join(root, 'site-'))
  const own = { ...config, content: join(folder, 'docs'), out: join(folder, 'out'), program, dictionary: join(root, 'program.ru.json'), menu: { start: ['index', 'api'] }, ...options }
  const write = async (files: typeof changes) => {
    for (const [file, text] of Object.entries(files)) {
      const path = join(own.content, file)
      if (text === undefined) await rm(path)
      else await Bun.write(path, `---\ntitle: ${/^# (.*)/.exec(text)![1]}\ndescription: Check\n${file.includes('errors') ? 'fix: Extend\n' : ''}---\n${text}`)
    }
  }
  await write(good)
  if (!agreed) await pair(await loadSite(own), new Map())
  await write(changes)
  if (agreed) await pair(await loadSite(own), new Map())
  return { problems: [...(await build(own, { release: true })).problems], page: (path: string) => Bun.file(join(own.out, path)).text() }
}
const problems = async (...given: Parameters<typeof site>) => (await site(...given)).problems
/** What the build says when the same thing changes in both languages. */
const both = (path: string, from: string, to: string) => problems(Object.fromEntries(config.languages.map(language => [`${language}/${path}`, good[`${language}/${path}` as File].replace(from, to)])), true)
const twice = (problem: string) => [`en/${problem}`, `ru/${problem.replace(' en/', ' ru/')}`]

test('a sound site is published in both languages', async () => {
  const { problems, page } = await site()
  expect(problems).toEqual([])
  const [english, russian] = [await page('index.html'), await page('ru/index.html')]
  expect(english).toContain('<html lang="en">')
  expect(russian).toContain('<html lang="ru">')
  expect(russian).toContain('<link rel="alternate" hrefLang="en" href="/docs"/>')
  expect(await page('ru/errors/key_expired.md')).toContain('Продлите.')
  expect(await page('ru/api/index.html')).toContain('id="createKey"')
})

test('a change in one language only stops the build', async () => {
  const page = good['en/errors/key_expired.md']
  expect(await problems({ 'en/errors/key_expired.md': page.replace('Extend it.', 'Ask the owner.') })).toEqual([expect.stringContaining('ru/errors/key_expired.md: en/errors/key_expired.md has changed and this page has not')])
  expect(await problems({ 'ru/errors/key_expired.md': undefined })).toContain('ru/errors/key_expired.md: no such page, en/errors/key_expired.md exists')
  expect(await problems({ 'en/errors/key_expired.md': page.replace('Extend it.', 'Ask.'), 'ru/errors/key_expired.md': good['ru/errors/key_expired.md'].replace('Продлите.', 'Спросите.') })).toEqual(['languages.txt is out of date, run "mise run docs:fill". New, gone or changed in both languages: errors/key_expired.md'])
})

test('two languages with different parts stop the build', async () => {
  const ru = good['ru/errors/key_expired.md']
  const parts = (text: string) => problems({ 'ru/errors/key_expired.md': text }, true)
  expect(await parts(ru.replace('/v1/models', '/v1/model'))).toEqual(['ru/errors/key_expired.md:12: en/errors/key_expired.md:12 has ```http send GET https://ix.example.com/v1/models here, this page has ```http send GET https://ix.example.com/v1/model'])
  expect(await parts(ru.replace(/\n\n```[\s\S]*/, ''))).toEqual([expect.stringContaining('this page has nothing')])
  expect(await parts(`${ru}\n\n## Ещё {#more}`)).toEqual(['ru/errors/key_expired.md:16: en/errors/key_expired.md has nothing here, this page has ## {#more}'])
  // Comments and questions are translated, the rest of a sample is not.
  expect(await parts(ru.replace('/v1/models', '/v1/models  # все модели'))).toEqual([])
})

test('a link that leads nowhere stops the build', async () => {
  expect(await both('index.md', '#owner', '#guest')).toEqual(twice('index.md:7: no anchor #guest in en/errors/key_expired.md'))
  expect(await both('index.md', '#createKey', '#deleteKey')).toEqual(twice('index.md:7: no anchor #deleteKey in en/api.md'))
  // Without a link to it nobody can find the page either.
  expect(await both('index.md', 'key_expired.md#', 'key_gone.md#')).toEqual([...twice('index.md:7: dead link errors/key_gone.md#owner'), ...twice('errors/key_expired.md: nobody can find this page, add it to the menu in config.ts or link to it')])
  const [en, ru] = [good['en/errors/key_expired.md'], good['ru/errors/key_expired.md']].map(page => page.replace(' {#owner}', ''))
  expect(await problems({ 'en/index.md': good['en/index.md'].replace('#owner', '#if-you-are-the-owner'), 'en/errors/key_expired.md': en, 'ru/index.md': good['ru/index.md'].replace('#owner', '#если-вы-владелец'), 'ru/errors/key_expired.md': ru }, true))
    .toEqual(['en', 'ru'].map(language => expect.stringContaining(`will change with it, add {#name} in ${language}/errors/key_expired.md:8`)))
})

test('a link leads to a tab, unless a heading has its name', async () => {
  const tabs = '\n\n<!-- tabs:install -->\n\n**Compose**\n\n1\n\n**Owner**\n\n2\n\n<!-- /tabs -->'
  const pages = (anchor: string) => Object.fromEntries(config.languages.flatMap(language => [
    [`${language}/index.md`, good[`${language}/index.md` as File].replace('#owner', anchor)],
    [`${language}/errors/key_expired.md`, good[`${language}/errors/key_expired.md` as File] + tabs],
  ]))
  const { problems, page } = await site(pages('#compose'), true)
  expect(problems).toEqual([])
  const html = await page('errors/key_expired/index.html')
  expect(html).toContain('<span id="compose">Compose</span></button>')
  expect(html.match(/ id="owner"/g)).toHaveLength(1)
  expect((await site(pages('#swarm'), true)).problems).toEqual(twice('index.md:7: no anchor #swarm in en/errors/key_expired.md'))
})

test('an example that does not work stops the build', async () => {
  expect(await both('index.md', '"IX": 1', '"IX": 1,,')).toEqual(['en', 'ru'].map(language => expect.stringContaining(`${language}/index.md:9: broken example`)))
  expect(await both('index.md', 'expect="1"', 'expect="2"')).toEqual(['en/index.md:9: no "2" in the output: 1'])
  expect(await both('index.md', '-c IX', '-c OTHER')).toEqual(['en/index.md:9: grep ended with 1: 0'])
})

test('a command that wraps on the screen is copied as it was written', async () => {
  const command = 'docker run -d --name intersection -p 8080:8080 \\\n  -e IX_PUBLIC_URL=https://ix.example.com -v "$PWD/data:/data" ghcr.io/acme/intersection | tee log && echo done'
  const text = `\n\n\`\`\`sh\n${command}\n\`\`\``
  const { problems, page } = await site({ 'en/errors/key_expired.md': good['en/errors/key_expired.md'] + text, 'ru/errors/key_expired.md': good['ru/errors/key_expired.md'] + text }, true)
  expect(problems).toEqual([])
  const [, shown = ''] = /<div class="code shell">.*?<code>(.*?)<\/code>/s.exec(await page('errors/key_expired/index.html'))!
  expect(shown).toContain('<span class="word">--name intersection</span>')
  expect(shown.replace(/<[^>]*>/g, '').replaceAll('&quot;', '"').replaceAll('&amp;', '&')).toBe(command)
})

test('a page that disagrees with the program stops the build', async () => {
  const stale = 'generated text is stale, run "mise run docs:fill"'
  expect(await problems({ 'ru/index.md': good['ru/index.md'].replace('8080', '9090') })).toEqual([`ru/index.md:13: ${stale}`])
  expect(await both('errors/key_expired.md', '\n\n```http', '\n\n<!-- gen:status key_gone -->\n\n<!-- /gen -->\n\n```http')).toEqual(twice('errors/key_expired.md:12: the program has no code "key_gone"'))
})

test('a file of the repository stands in a page as it is now', async () => {
  const root = await mkdtemp(join(tmpdir(), 'docs-file-'))
  const file = join(root, 'proxy.conf')
  await Bun.write(file, '# For whoever opens the file.\n\nserver_name ix.example.com;\n')
  const block = (text: string) => `\n\n<!-- gen:file proxy.conf /etc/nginx/ix.conf -->\n\n\`\`\`nginx title="/etc/nginx/ix.conf"\n${text}\n\`\`\`\n\n<!-- /gen -->`
  const pages = (text: string) => ({ 'en/errors/key_expired.md': good['en/errors/key_expired.md'] + block(text), 'ru/errors/key_expired.md': good['ru/errors/key_expired.md'] + block(text) })
  const { problems, page } = await site(pages('server_name ix.example.com;'), true, { root })
  expect(problems).toEqual([])
  expect(await page('errors/key_expired/index.html')).toContain('<span data-value="host">ix.example.com</span>')
  await Bun.write(file, 'server_name ix.example.com;\nhttp2 on;\n')
  expect((await site(pages('server_name ix.example.com;'), true, { root })).problems).toEqual(twice('errors/key_expired.md:16: generated text is stale, run "mise run docs:fill"'))
  await rm(root, { recursive: true })
})

test('a public site offers nothing that needs an installation', async () => {
  const text = '\n\n<!-- only:installation -->\nPress Send.\n<!-- /only -->\n<!-- only:public -->\nRun it yourself.\n<!-- /only -->'
  const changes = { 'en/errors/key_expired.md': good['en/errors/key_expired.md'] + text, 'ru/errors/key_expired.md': good['ru/errors/key_expired.md'] + text }
  const own = await (await site(changes, true)).page('errors/key_expired/index.html')
  const open = await (await site(changes, true, { base: '', origin: 'https://docs.example.com', public: true })).page('errors/key_expired/index.html')
  for (const [page, here, gone] of [[own, 'Press Send.', 'Run it yourself.'], [open, 'Run it yourself.', 'Press Send.']] as const) {
    expect(page).toContain(here)
    expect(page).not.toContain(gone)
  }
  expect(own).toContain('data-send')
  expect(open).not.toContain('data-send')
  expect(open).toContain('<link rel="canonical" href="https://docs.example.com/errors/key_expired"/>')
})
