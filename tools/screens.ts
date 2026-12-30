// Every picture of the README and the documentation: `mise run screens`, or `-- keys cover` for some of them.
// The company in them is made up, see console/dev/world.ts. Each is taken in the light and in the dark theme.
import { mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'

type Shot = {
  /** The address after the #, or the reason of a refusal whose window is opened. */
  open: string | { refused: string }
  /** What to press, by the words it begins with. */
  press?: string[]
  /** What of the screen is taken. Beside text the menu would only make everything smaller. */
  part?: 'main' | '[role=dialog]'
  width?: number
  height: number
  /** Words that are there once the screen is ready. */
  ready: string
}

const shots: Record<string, Shot> = {
  overview: { open: 'overview', press: ['30 days'], width: 1280, height: 850, ready: 'Running now' },
  usage: { open: 'usage', press: ['People'], part: 'main', height: 819, ready: 'Chloe Martin' },
  keys: { open: 'keys', part: 'main', width: 1280, height: 761, ready: 'Data labelling' },
  people: { open: 'people', part: 'main', height: 701, ready: 'Farah Aziz' },
  providers: { open: 'providers', part: 'main', height: 640, ready: 'OpenRouter' },
  refusal: { open: { refused: 'token_limited' }, width: 1024, height: 600, ready: 'It works again' },
  limit: { open: 'projects', press: ['92% of $800', '93% of $800'], part: '[role=dialog]', height: 900, ready: 'Save' },
  connect: { open: 'connect', part: '[role=dialog]', height: 900, ready: 'curl' },
}
const extra = ['cover', 'social']
const themes = ['light', 'dark'] as const
type Theme = typeof themes[number]

const root = join(import.meta.dir, '..'), port = 5187, at = `http://localhost:${port}`
const wanted = process.argv.slice(2), all = [...Object.keys(shots), ...extra]
const unknown = wanted.filter(name => !all.includes(name))
if (unknown.length) throw new Error(`No such picture: ${unknown.join(', ')}. There are: ${all.join(', ')}`)
const want = (name: string) => !wanted.length || wanted.includes(name)

const tokens = (await Bun.file(join(root, 'console/src/styles/tokens.css')).text()).replace('@theme {', ':root {')
const font = await Bun.file(join(root, 'console/node_modules/@fontsource-variable/onest/files/onest-latin-wght-normal.woff2')).bytes()
const look = `<style>@font-face { font-family: 'Onest Variable'; font-weight: 100 900; src: url(data:font/woff2;base64,${font.toBase64()}) } ${tokens}</style>`

const gateway = Bun.spawn(['bun', 'dev/server.ts'], { cwd: join(root, 'console'), env: { ...process.env, PORT: String(port), ADDRESS: 'https://ix.example.com' }, stdout: 'ignore', stderr: 'inherit' })
try {
  for (const end = Date.now() + 20_000; !await fetch(at).then(r => r.ok, () => false); await Bun.sleep(100)) if (Date.now() > end) throw new Error('The console did not start')
  // WebP and see-through corners take a Chrome. BUN_CHROME_PATH names one that is not in the usual place.
  await using view = new Bun.WebView({ width: 1160, height: 800, backend: { type: 'chrome', url: false } })
  const until = async (script: string, what: string) => {
    for (const end = Date.now() + 10_000; !await view.evaluate(script); await Bun.sleep(50)) if (Date.now() > end) throw new Error(`Never there: ${what}`)
  }
  const size = (width: number, height: number) => view.cdp('Emulation.setDeviceMetricsOverride', { width: Math.round(width), height: Math.round(height), deviceScaleFactor: 2, mobile: false })
  /** A page of our own, and a picture of it. What it does not paint stays see-through. */
  const draw = async (file: string, html: string, theme: Theme, width: number, height: number) => {
    await view.navigate('about:blank')
    await size(width, height)
    await view.cdp('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } })
    await view.evaluate(`(document.documentElement.dataset.theme = '${theme}', document.documentElement.innerHTML = ${JSON.stringify(look + html)}, 0)`)
    await view.evaluate('Promise.all([document.fonts.load("500 20px Onest Variable"), ...[...document.images].map(i => i.decode())]).then(() => 0)')
    await Bun.sleep(100)
    const png = file.endsWith('.png'), path = join(root, file)
    await mkdir(dirname(path), { recursive: true })
    const bytes = await Bun.write(path, await view.screenshot(png ? { format: 'png' } : { format: 'webp', quality: 84 }))
    await view.cdp('Emulation.setDefaultBackgroundColorOverride')
    console.log(`${file}  ${Math.round(bytes / 1024)} KB`)
  }
  const named = (name: string, theme: Theme) => `${name}${theme === 'dark' ? '-dark' : ''}.webp`

  await view.navigate(`${at}/dev/alarms/limit_near,model_unpriced`)
  await view.navigate(`${at}/dev/as/alice`)
  for (const theme of themes) for (const [name, { open, press = [], part, width = 1160, height, ready }] of Object.entries(shots)) {
    if (!want(name)) continue
    await size(width, height)
    await view.navigate('about:blank')
    await view.navigate(at)
    const hash = typeof open === 'string' ? open : await view.evaluate<string>(`fetch('/api/requests?status=failed&reason=${open.refused}').then(r => r.json()).then(r => 'requests/' + r.items.find(x => x.reason === '${open.refused}').id)`)
    await view.evaluate(`(localStorage.setItem('ix-theme', '${theme}'), 0)`)
    await view.navigate('about:blank')
    await view.navigate(`${at}/#${hash}`)
    if (press.length) {
      const button = `[...document.querySelectorAll('main button')].find(b => ${JSON.stringify(press)}.some(words => b.innerText.trim().startsWith(words)))`
      await until(`!!${button}`, `${name}: ${press.join(' or ')}`)
      await view.evaluate(`(${button}.click(), 0)`)
    }
    await until(`document.body.innerText.includes(${JSON.stringify(ready)})`, `${name}: ${ready}`)
    // Rows, bars and windows slide into their place, and nothing should look pressed.
    await view.evaluate('document.fonts.ready.then(() => 0)')
    await Bun.sleep(900)
    await view.evaluate('(document.activeElement?.blur(), 0)')
    const clip = await view.evaluate<{ x: number; y: number; width: number; height: number }>(`(() => {
      const { left, top, right, bottom } = (${part ? `document.querySelector('${part}')` : 'null'} ?? document.documentElement).getBoundingClientRect()
      // Without its own border: the picture gets one all around.
      const edge = ${part ? 1 : 0}, x = left + edge, y = Math.max(top, 0) + edge
      return { x, y, width: Math.min(right - edge, innerWidth) - x, height: Math.min(bottom - edge, innerHeight) - y }
    })()`)
    const { data } = await view.cdp<{ data: string }>('Page.captureScreenshot', { format: 'png', clip: { ...clip, scale: 1 } })
    await draw(`docs/screens/${named(name, theme)}`, `<style>body { margin: 0 } img { display: block; box-sizing: border-box; width: 100vw; height: 100vh; border: 1px solid var(--color-line); border-radius: 12px }</style><img src="data:image/png;base64,${data}">`, theme, clip.width, clip.height)
  }

  const cover = await Bun.file(join(root, 'tools/cover.html')).text()
  if (want('cover')) for (const theme of themes) await draw(`.github/${named('cover', theme)}`, cover, theme, 1280, 392)
  // What a messenger shows next to a link. It has no theme and takes no see-through.
  if (want('social')) await draw('.github/social.png', `${cover}<style>html { background: var(--color-ground) } body { height: 640px; display: grid; align-content: center }</style>`, 'light', 1280, 640)
} finally { gateway.kill() }
