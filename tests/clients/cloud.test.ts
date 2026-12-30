// Bedrock with a role and without a key: a pretend Amazon hands the machine its keys, and the gateway makes a key for Bedrock.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import type { Provider } from '../../console/src/api/types'
import { Plain } from './plain'

type Call = { method: string; path: string; headers: Headers; body: string }
const calls: Call[] = []
let role = 'gate', denied = false
const amazon = Bun.serve({
  port: 0, hostname: '127.0.0.1',
  async fetch(req) {
    const url = new URL(req.url), body = await req.text(), list = '/latest/meta-data/iam/security-credentials/'
    calls.push({ method: req.method, path: url.pathname, headers: req.headers, body })
    const ends = new Date(Date.now() + 3_600_000).toISOString().replace(/\.\d+/, '')
    if (url.pathname === '/latest/api/token') return new Response(req.method === 'PUT' ? 'pass' : null, { status: req.method === 'PUT' ? 200 : 405 })
    if (url.pathname.startsWith(list)) {
      if (req.headers.get('x-aws-ec2-metadata-token') !== 'pass') return new Response(null, { status: 401 })
      if (url.pathname === list) return role ? new Response(role) : new Response(null, { status: 404 })
      return Response.json({ Code: 'Success', AccessKeyId: 'ASIAMACHINE', SecretAccessKey: 'machine-secret', Token: 'machine-session', Expiration: ends })
    }
    if (url.pathname === '/' && req.method === 'POST') return denied
      ? new Response('<ErrorResponse><Error><Code>AccessDenied</Code><Message>User: arn:aws:sts::1:assumed-role/gate is not authorized to perform: sts:AssumeRole on resource: arn:aws:iam::1:role/models</Message></Error></ErrorResponse>', { status: 403 })
      : new Response(`<R><Credentials><AccessKeyId>ASIAMODELS</AccessKeyId><SecretAccessKey>x</SecretAccessKey><SessionToken>s</SessionToken><Expiration>${ends}</Expiration></Credentials></R>`)
    return new Response(null, { status: 404 })
  },
})
const passes: string[] = []
const bedrock = Bun.serve({
  port: 0, hostname: '127.0.0.1',
  fetch(req) {
    if (req.method === 'GET') return Response.json({ object: 'list', data: [{ id: 'm', object: 'model' }] })
    passes.push(req.headers.get('authorization') ?? '')
    return Response.json({ id: 'c', object: 'chat.completion', created: 1, model: 'm', choices: [{ index: 0, message: { role: 'assistant', content: 'hi' }, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 1, total_tokens: 6 } })
  },
})
let gateway: Plain
beforeAll(async () => {
  const cloud = `http://127.0.0.1:${amazon.port}`
  gateway = await Plain.start({ AWS_EC2_METADATA_SERVICE_ENDPOINT: cloud, AWS_ENDPOINT_URL_STS: cloud })
  await gateway.api('POST', '/providers', { name: 'Local', address: `http://127.0.0.1:${bedrock.port}`, formats: ['chat'], billing: 'free', account: { name: 'Main', secret: 'made-up-secret-0001' } })
}, 60_000)
afterAll(async () => {
  await gateway.stop()
  await Promise.all([amazon.stop(true), bedrock.stop(true)])
})

const account = async () => (await gateway.api<Provider[]>('GET', '/providers')).find(p => p.id === 'local')!.accounts[0]
const enter = async (given: object) => gateway.api('PATCH', `/providers/local/accounts/${(await account()).id}`, { secret: JSON.stringify({ cloud: 'aws', region: 'eu-west-1', ...given }) })
const send = async () => { const r = await gateway.send('/v1/chat/completions', { model: 'local/m', messages: [{ role: 'user', content: 'Hello' }] }); await r.text(); return r.status }
const answers = async () => { for (const end = performance.now() + 20_000; await send() !== 200; await Bun.sleep(100)) if (performance.now() > end) throw new Error('It never answered') }
const shown = () => {
  const value = passes.at(-1)!
  expect(value).toStartWith('Bearer bedrock-api-key-')
  return new URLSearchParams(atob(value.slice('Bearer bedrock-api-key-'.length)).split('?')[1])
}

test('The role of the machine becomes a key for Bedrock', async () => {
  await enter({})
  await answers()
  const key = shown()
  expect(key.get('X-Amz-Credential')).toMatch(/^ASIAMACHINE\/\d{8}\/eu-west-1\/bedrock\/aws4_request$/)
  expect(key.get('X-Amz-Security-Token')).toBe('machine-session')
  // It cannot outlive the keys of the machine.
  expect(Number(key.get('X-Amz-Expires'))).toBeLessThanOrEqual(3600)
  expect((await account()).tail).toBe('machine')
  // The machine is not asked for every request.
  const before = calls.length
  for (let i = 0; i < 20; i++) expect(await send()).toBe(200)
  expect(calls.length).toBe(before)
}, 40_000)

test('With another role on top, and Test says which right is missing', async () => {
  await enter({ role_arn: 'arn:aws:iam::1:role/models' })
  await answers()
  expect(shown().get('X-Amz-Credential')).toStartWith('ASIAMODELS/')
  const asked = calls.findLast(c => c.path === '/')!
  expect(asked.headers.get('authorization')).toContain('Credential=ASIAMACHINE/')
  expect(new URLSearchParams(asked.body).get('RoleArn')).toBe('arn:aws:iam::1:role/models')

  const tried = (given: object) => gateway.api<{ ok: boolean; message: string }>('POST', '/providers/test', { id: 'local', account: { secret: JSON.stringify({ cloud: 'aws', region: 'eu-west-1', ...given }) } })
  denied = true
  expect((await tried({ role_arn: 'arn:aws:iam::1:role/others' })).message).toContain('not authorized to perform: sts:AssumeRole')
  role = ''
  expect((await tried({})).message).toContain('This machine has no role of Amazon')
  expect((await gateway.api<{ message: string }>('POST', '/providers/test', { id: 'local', account: { secret: '{"cloud":"aws"}' } })).message).toContain('does not name a region')
}, 40_000)

test('The places where clouds hand out keys stay closed to providers', async () => {
  for (const address of ['http://169.254.169.254', 'http://169.254.170.2', 'http://[fd00:ec2::23]', 'http://metadata.google.internal']) {
    const tried = await gateway.api<{ ok: boolean }>('POST', '/providers/test', { name: 'Trap', address, billing: 'billed', account: { name: 'Main', secret: 'x', weight: 1 } }).catch((error: Error) => { expect(error.message).toContain(' 400 '); return { ok: false } })
    expect(tried.ok).toBe(false)
  }
}, 60_000)
