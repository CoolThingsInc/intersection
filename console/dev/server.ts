import { createServer } from 'vite'
import { answer } from './api'
import { World, type Scene } from './world'

// The console next to a made-up gateway: `mise run console`. Nothing leaves this computer.
// `GATEWAY=http://localhost:8080` puts a real one behind it. Its IX_PUBLIC_URL must be the address printed here.
const port = Number(process.env.PORT ?? 5173), gateway = process.env.GATEWAY
const scenes: Scene[] = ['team', 'customers', 'empty']
// What the console calls its own address, in the line that connects a computer for one.
let world = new World(scenes.find(s => s === process.argv[2]), process.env.ADDRESS ?? `http://localhost:${port}`)
let silent = false
setInterval(() => world.tick(), 1000)
const vite = await createServer({
  root: `${import.meta.dirname}/..`, server: { port, strictPort: true, host: '127.0.0.1', ...gateway && { proxy: { '^/(?!$|\\?|@|src/|node_modules/|(theme\\.js|mark\\.svg)$)': { target: gateway, changeOrigin: false } } } },
  plugins: gateway ? [] : [{ name: 'made-up-gateway', configureServer: ({ middlewares }) => { middlewares.use(async (req, res, next) => {
    const url = new URL(req.url!, `http://${req.headers.host}`)
    const [, dev, what, value] = url.pathname.split('/')
    if (dev === 'dev' && what) {
      if (what === 'scene') world = new World(value as Scene, world.address)
      if (what === 'silent') silent = value !== 'off'
      if (what === 'claim') world.claim()
      if (what === 'quiet') world.busy = false
      if (what === 'alarms') world.alarms = value.split(',')
      const p = what === 'as' && world.people.find(p => p.email.startsWith(`${value}@`))
      if (p) { const token = world.letters(43); world.sessions.push({ token, id: world.mint('ses', 6), person: p.id, browser: 'Chrome', system: 'macOS', created: Date.now(), seen: Date.now() }); res.setHeader('set-cookie', `ix_session=${token}; Path=/; HttpOnly; SameSite=Lax`) }
      res.writeHead(302, { location: `/${url.hash}` }).end()
      return
    }
    if (silent && dev === 'api') { res.writeHead(502).end(); return }
    const chunks: Buffer[] = []
    if (dev === 'api' && req.method !== 'GET') for await (const chunk of req) chunks.push(chunk)
    const answered = await answer(world, new Request(url, { method: req.method, headers: req.headers as Record<string, string>, body: chunks.length ? Buffer.concat(chunks) : undefined }))
    if (!answered) { next(); return }
    res.writeHead(answered.status, { 'cache-control': 'no-store', ...Object.fromEntries(answered.headers) }).end(Buffer.from(await answered.arrayBuffer()))
  }) } }],
})
await vite.listen()
const at = `http://localhost:${port}`
console.log(gateway ? `${at}, in front of ${gateway}` : `${at}
  sign in   alice@example.com  owner     (also ben: admin, dina: member, farah: viewer), password: crossroads at noon
  or open   ${at}/dev/as/alice
  scenes    ${scenes.map(s => `/dev/scene/${s}`).join('  ')}     first start: ${at}/#setup/7KQ2M9XWPD4HTR8C
  play      /dev/claim (a computer connects)  /dev/silent, /dev/silent/off (the gateway stops answering)`)
