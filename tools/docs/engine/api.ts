// The reference of the management API, built from the OpenAPI description that the program prints.
import type { Language } from '../config'
import type { Words } from '../words/en'
import { escape } from './code'
import { say, table } from './facts'
import { put, type Site } from './markdown'

export type Schema = {
  $ref?: string; type?: string | string[]; description?: string; example?: unknown; default?: unknown; enum?: unknown[]; const?: unknown
  properties?: Record<string, Schema>; required?: string[]; items?: Schema; additionalProperties?: Schema | boolean
  /** A schema of ours, or null or a word instead. */
  anyOf?: Schema[]
  /** Several shapes that one field tells apart. */
  oneOf?: Schema[]; discriminator?: { propertyName: string; mapping: Record<string, string> }
}
type Media = { schema?: Schema; example?: unknown }
type Content = Record<string, Media>
type Parameter = { name: string; in: string; required?: boolean; description?: string; schema?: Schema; example?: unknown }
type Operation = {
  operationId: string; tags: string[]; summary: string; description?: string; parameters?: Parameter[]
  requestBody?: { content: Content }; responses: Record<string, { description?: string; content?: Content }>
  /** Who may call it. Empty: without signing in. */
  'x-ix-roles'?: string[]
}
export type Api = { tags?: { name: string; description?: string }[]; paths: Record<string, Record<string, Operation>>; components?: { schemas?: Record<string, Schema> } }
type Call = Operation & { method: string; path: string }

export const calls = ({ paths }: Api): Call[] => Object.entries(paths).flatMap(([path, methods]) => Object.entries(methods).map(([method, operation]) => ({ ...operation, method: method.toUpperCase(), path })))

const ROLES = ['owner', 'admin', 'member', 'viewer']
function who({ 'x-ix-roles': roles = ROLES }: Call, { words }: Site, language: Language) {
  const { anyone, everyone, roles: names } = words[language].blocks
  return !roles.length ? anyone : roles.length === ROLES.length ? everyone : roles.map(role => names[role] ?? role).join(', ')
}

/** Groups in the order of the program, each with its calls. */
function groups(site: Site, language: Language, body: (calls: Call[]) => string) {
  const { api } = site.facts
  const all = calls(api)
  const tags = api.tags ?? [...new Set(all.map(({ tags }) => tags[0]!))].map(name => ({ name, description: '' }))
  return tags.map(({ name, description = '' }) => [
    `### ${say(name, language, site)} {#${name.toLowerCase().replace(/\W+/g, '-')}}`, sentence(say(description, language, site)), body(all.filter(({ tags }) => tags[0] === name)),
  ].filter(Boolean).join('\n\n')).join('\n\n')
}

/** What stands in a table has no full stop, a paragraph has. */
export const sentence = (text: string) => /[^.!?:]$/.test(text) ? `${text}.` : text
const cell = (text: string) => text.replace(/(?<!\.)\.$/, '')
const told = (text: string, required: boolean, site: Site, language: Language) => [cell(say(text, language, site)), required && site.words[language].blocks.required].filter(Boolean).join(' · ')

/** Every field of an object and of what is inside it. */
export function fieldTable(schema: Schema, components: Api['components'], site: Site, language: Language) {
  const words = site.words[language].blocks
  return table(words.body, fields(schema, components).map(({ name, schema, required }) => [`\`${name}\``, typeOf(schema, words, components), told(schema.description ?? '', required, site, language)]))
}

/** For GitHub: one line for each call. */
export const apiTable = (site: Site, language: Language) => groups(site, language, calls => table(site.words[language].blocks.api, calls.map(call =>
  [`\`${call.method} ${call.path}\``, say(call.summary, language, site), who(call, site, language)])))

/** For the site: each call opens and shows its fields, an example and the answer. */
export function apiFull(site: Site, language: Language) {
  const { api } = site.facts
  const words = site.words[language].blocks
  const about = (text = '', required = false) => told(text, required, site, language)
  return groups(site, language, calls => calls.map(call => {
    const { operationId, method, path, summary, description = '', parameters = [], requestBody } = call
    const body = requestBody && Object.values(requestBody.content)[0]
    const { status, type, schema, value } = answerOf(call, api)
    const shown = parameters.filter(parameter => parameter.in !== 'path' || parameter.description)
    const query = parameters.filter(parameter => parameter.in === 'query' && exampleOf(parameter) !== undefined).map(parameter => `${parameter.name}=${exampleOf(parameter)}`).join('&')
    const address = path.replace(/\{(\w+)\}/g, (whole, name) => String(exampleOf(parameters.find(parameter => parameter.name === name)) ?? whole))
    const parts = [
      `<!-- call:${operationId} -->`,
      `#### ${method} ${path}: ${say(summary, language, site)} {#${operationId}}`,
      sentence(say(description, language, site)),
      put(words.who, { roles: who(call, site, language) }),
      // {id} in the address speaks for itself.
      shown.length && table(words.parameters, shown.map(({ name, schema, description, required }) => [`\`${name}\``, typeOf(schema, words, api.components), about(description ?? schema?.description, required && !path.includes(`{${name}}`))])),
      body?.schema && fieldTable(body.schema, api.components, site, language),
      ['```http send', `${method} ${site.config.written.address}${address}${query && `?${query}`}`, ...method === 'GET' ? [] : ['Content-Type: application/json'], ...body ? ['', json(body.example ?? sample(body.schema, api))] : [], '```'].join('\n'),
      put(words.answer, { status }),
      value !== undefined && (/json/.test(type) ? '```jsonc\n' + explain(value, schema, site, language) : '```text\n' + String(value)) + '\n```',
      '<!-- /call -->',
    ]
    return parts.filter(Boolean).join('\n\n')
  }).join('\n\n'))
}

/** The answer when all is well: its status and an example. */
export function answerOf({ responses }: Call, api: Api) {
  const [status = '200', answer] = Object.entries(responses).find(([status]) => status < '300') ?? []
  const [type = '', media] = Object.entries(answer?.content ?? {})[0] ?? []
  return { status: Number(status), type, schema: media?.schema, value: media && (media.example ?? sample(media.schema, api)) }
}

/** The answer with the meaning of each field after it. A field that comes again, in a list or under another name, is explained once. */
function explain(value: unknown, schema: Schema | undefined, site: Site, language: Language) {
  const { or } = site.words[language].blocks
  const lines: string[] = []
  const explained = new Set<Schema>()
  const walk = (value: unknown, schema: Schema | undefined, start: string, end: string) => {
    const { description = '', enum: values, type, properties, items, additionalProperties } = resolved(schema ?? {}, site.facts.api.components)
    const types = [type].flat()
    // The example shows one of two: a value or null. The note names the other, unless the words do it already.
    const other = types.includes('null') && !description.includes('null') && (value === null ? types.filter(type => type !== 'null').join() : 'null')
    const note = [cell(say(description, language, site)), values?.filter(value => value !== null).join(', '), other && `${or}\u00a0${other}`].filter(Boolean).join(' · ')
    const add = (text: string) => lines.push(start + text + (note && ` // ${note}`))
    const parts = value && typeof value === 'object' ? Object.entries(value) : []
    const list = Array.isArray(value)
    // A list of plain values stays in one line.
    if (list && value.every(item => !item || typeof item !== 'object')) return add(`[${value.map(item => JSON.stringify(item)).join(', ')}]${end}`)
    if (!parts.length) return add(JSON.stringify(value) + end)
    const [indent] = /^ */.exec(start)!
    add(list ? '[' : '{')
    for (const [at, [name, item]] of parts.entries()) {
      const field = properties?.[name]
      const again = field && explained.has(field)
      if (field) explained.add(field)
      const inner = again ? undefined : field ?? (list ? at ? undefined : items : entryOf(additionalProperties, at))
      walk(item, inner, `${indent}  ${list ? '' : `${JSON.stringify(name)}: `}`, at < parts.length - 1 ? ',' : '')
    }
    lines.push(indent + (list ? ']' : '}') + end)
  }
  walk(value, schema, '', '')
  return lines.join('\n')
}

/** What a map holds. Each entry can have fields that the ones before it have not, but what it is as a whole is said at the first. */
const entryOf = (each: Schema['additionalProperties'], at: number) => typeof each !== 'object' ? undefined : at ? { ...each, description: '' } : each

/** What the reader presses to open a call. */
export function summary(id: string, site: Site, language: Language) {
  const call = calls(site.facts.api).find(({ operationId }) => operationId === id)!
  return `<summary><span class="verb">${call.method}</span><code>${escape(call.path).replace(/\/(?=[\w{])/g, '/<wbr>')}</code><span>${escape(say(call.summary, language, site))}</span></summary>`
}

const json = (value: unknown) => JSON.stringify(value, null, 2)
const exampleOf = (parameter: Parameter | undefined) => parameter?.example ?? parameter?.schema?.example

/** What stands behind a reference or a choice. Words next to a reference say more than those of the schema itself. */
function resolved(schema: Schema, components: Api['components']): Schema {
  const { $ref, anyOf, oneOf, discriminator, ...own } = schema
  if ($ref) {
    const name = $ref.split('/').at(-1)!
    const found = components?.schemas?.[name]
    if (!found) throw new Error(`there is no schema "${name}"`)
    return { ...resolved(found, components), ...own }
  }
  if (anyOf) {
    // The other choice is nothing, or a word that is written instead.
    const word = anyOf.find(shape => shape.const !== undefined)?.const
    const found = resolved(anyOf.find(shape => shape.type !== 'null' && shape.const === undefined)!, components)
    return { ...found, ...own, type: [found.type ?? 'object', word === undefined ? 'null' : `\`${JSON.stringify(word)}\``].flat() }
  }
  if (oneOf && discriminator) {
    // The richest shape shows the most, and the field that tells them apart names them all.
    const size = ({ properties = {} }: Schema) => Object.keys(properties).length
    const found = oneOf.map(shape => resolved(shape, components)).reduce((most, shape) => size(shape) > size(most) ? shape : most)
    const { propertyName: name, mapping } = discriminator
    return { ...found, ...own, properties: { ...found.properties, [name]: { enum: Object.keys(mapping), example: found.properties![name]!.const } } }
  }
  return schema
}

/** All fields in one list, inner ones by their whole name: limits[].amount, programs.*.on */
function fields(schema: Schema, components: Api['components'], prefix = '', depth = 0): { name: string; schema: Schema; required: boolean }[] {
  const { properties = {}, required = [] } = resolved(schema, components)
  return Object.entries(properties).flatMap(([name, inner]) => {
    const field = resolved(inner, components)
    const list = [field.type].flat().includes('array') && field.items ? resolved(field.items, components) : undefined
    const map = typeof field.additionalProperties === 'object' ? resolved(field.additionalProperties, components) : undefined
    const own = { name: prefix + name, schema: field, required: required.includes(name) }
    return depth < 2 ? [own, ...fields(list ?? map ?? field, components, `${prefix}${name}${list ? '[]' : map ? '.*' : ''}.`, depth + 1)] : [own]
  })
}

function typeOf(schema: Schema | undefined, words: Words['blocks'], components: Api['components']): string {
  if (!schema) return ''
  const { type = 'object', enum: values, items = {} } = resolved(schema, components)
  if (values) return values.map(value => `\`${value}\``).join(', ')
  const inner = () => typeOf(items, words, components)
  if (type === 'array' && resolved(items, components).enum) return put(words.several, { values: inner() })
  return [type].flat().map(type => type === 'array' ? `${inner()}[]` : type).join(` ${words.or} `)
}

/** An example nobody has written: the shape filled with the plainest values. */
function sample(schema: Schema | undefined, api: Api, depth = 0): unknown {
  if (!schema || depth > 6) return null
  const { example, default: value, const: only, enum: values, type, properties = {}, items } = resolved(schema, api.components)
  const known = example ?? only ?? value ?? values?.[0]
  if (known !== undefined) return known
  // Nobody has said what it looks like, so the honest example is none.
  if ([type].flat().includes('null') && !Object.keys(properties).length) return null
  const kind = [type].flat()[0] ?? (Object.keys(properties).length ? 'object' : 'null')
  if (kind === 'object') return Object.fromEntries(Object.entries(properties).map(([name, inner]) => [name, sample(inner, api, depth + 1)]))
  if (kind === 'array') return [sample(items, api, depth + 1)]
  return { string: '', integer: 0, number: 0, boolean: false }[kind] ?? null
}
