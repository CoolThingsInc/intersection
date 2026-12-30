// The four formats in which a program talks to a model: how a question is read, and how an answer is said, in pieces or
// at once. `provider.ts` decides what to say.

export type Format = 'messages' | 'responses' | 'chat' | 'gemini'
type Input = Record<string, unknown>
export type Call = { tool: string; namespace?: string; input: Input }
/** What one answer says. */
export type Turn = { text?: string; call?: Call; input: number; output: number }
/** Codex keeps some of its tools in a namespace, and shows it only to a model that has searched for them. */
export type Tool = { name: string; type?: string; namespace?: string }
export type Question = {
  model: string
  stream: boolean
  /** All that a person has said, the words that the program puts around it included. */
  said: string[]
  /** The last turn, whoever has it. */
  last: string
  tools: Tool[]
  /** What the tools have answered so far, in order. */
  results: string[]
  /** How many pictures there are in it. */
  pictures: number
}
/** `word`: it carries one word of the answer. */
export type Event = { name?: string; data: object | string; word?: boolean }

/** The name of the tool with which Codex looks for others. */
export const SEARCH = 'tool_search'

/** What we look at in the bodies of the four. */
type Block = { type?: string; text?: string; output?: unknown; content?: unknown; tools?: Listed[]; functionResponse?: { response: unknown }; functionCall?: unknown; inlineData?: unknown }
type Listed = { name?: string; type?: string; tools?: Listed[]; function?: { name: string }; functionDeclarations?: { name: string }[] }
type Said = { role?: string; type?: string; content?: string | Block[]; parts?: Block[]; output?: unknown; tools?: Listed[] }
type Body = { model?: string; stream?: boolean; messages?: Said[]; input?: string | Said[]; contents?: Said[]; tools?: Listed[] }

const PATHS: [RegExp, Format][] = [[/\/messages$/, 'messages'], [/\/responses$/, 'responses'], [/\/chat\/completions$/, 'chat'], [/\/models\/(.+):(stream)?[gG]enerateContent$/, 'gemini']]
export const formatOf = (path: string) => PATHS.find(([at]) => at.test(path.split('?')[0]))?.[1]

/** Our translation writes a namespace in front of the name. */
const flat = (name: string): Tool => name.includes('__') ? { name: name.split('__')[1], namespace: name.split('__')[0] } : { name, type: name === SEARCH ? SEARCH : undefined }
const full = ({ tool, namespace }: Call) => namespace ? `${namespace}__${tool}` : tool
const named = (tools: Listed[] = [], namespace?: string): Tool[] => tools.flatMap(tool =>
  tool.tools ? named(tool.tools, tool.name) : tool.functionDeclarations ?? [{ type: tool.type, namespace, ...flat(tool.function?.name ?? tool.name ?? tool.type!) }])
const text = (value: unknown) => typeof value === 'string' ? value : JSON.stringify(value)
const PICTURE = /"type":"(image|input_image|image_url)"|"inlineData"/g

export function read(format: Format, path: string, raw: string): Question {
  const body: Body = JSON.parse(raw), turns: Said[] = typeof body.input === 'string' ? [{ role: 'user', content: body.input }] : body.messages ?? body.input ?? body.contents ?? []
  const blocks = turns.flatMap(turn => turn.parts ?? (Array.isArray(turn.content) ? turn.content : []))
  const results = format === 'messages' ? blocks.filter(({ type }) => type === 'tool_result').map(({ content }) => content)
    : format === 'responses' ? turns.filter(({ type }) => type?.endsWith('_call_output')).map(({ output }) => output)
    : format === 'chat' ? turns.filter(({ role }) => role === 'tool').map(({ content }) => content)
    : blocks.filter(({ functionResponse }) => functionResponse).map(({ functionResponse }) => functionResponse!.response)
  return {
    model: format === 'gemini' ? decodeURIComponent(/models\/(.+):/.exec(path)![1]) : body.model!,
    stream: format === 'gemini' ? path.includes(':stream') : body.stream ?? false,
    said: turns.filter(({ role }) => role === 'user').map(turn => JSON.stringify(turn)),
    last: JSON.stringify(turns.at(-1) ?? ''),
    tools: [...named(body.tools), ...named(turns.flatMap(turn => turn.type === 'tool_search_output' ? turn.tools! : []))],
    results: results.map(text), pictures: raw.match(PICTURE)?.length ?? 0,
  }
}

const words = (text: string) => text.match(/\S+\s*/g) ?? []
const id = () => crypto.randomUUID().slice(0, 8)

/** The answer as a stream. */
export const stream: Record<Format, (model: string, turn: Turn) => Event[]> = {
  messages(model, { text = '', call, input, output }) {
    const usage = { input_tokens: input, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 1 }
    const event = (name: string, data: object, word?: boolean): Event => ({ name, data: { type: name, ...data }, word })
    return [
      event('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null, usage } }),
      event('content_block_start', { index: 0, content_block: call ? { type: 'tool_use', id: `toolu_${id()}`, name: full(call), input: {} } : { type: 'text', text: '' } }),
      ...(call ? [{ type: 'input_json_delta', partial_json: JSON.stringify(call.input) }] : words(text).map(text => ({ type: 'text_delta', text }))).map(delta => event('content_block_delta', { index: 0, delta }, !call)),
      event('content_block_stop', { index: 0 }),
      event('message_delta', { delta: { stop_reason: call ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: output } }),
      event('message_stop', {}),
    ]
  },
  responses(model, turn) {
    const { text = '', call } = turn, { item, ...response } = inResponses(model, turn), at = { item_id: item.id, output_index: 0 }
    const event = (name: string, data: object, word?: boolean): Event => ({ name, data: { type: name, sequence_number: 0, ...data }, word })
    return [
      event('response.created', { response: { ...response, status: 'in_progress', output: [], usage: null } }),
      event('response.output_item.added', { output_index: 0, item: { ...item, status: 'in_progress', ...(call ? { arguments: '' } : { content: [] }) } }),
      ...(call
        ? [event('response.function_call_arguments.delta', { ...at, delta: JSON.stringify(call.input) })]
        : words(text).map(delta => event('response.output_text.delta', { ...at, content_index: 0, delta }, true))),
      event('response.output_item.done', { output_index: 0, item }),
      event('response.completed', { response }),
    ]
  },
  chat(model, { text = '', call, input, output }) {
    const chunk = (delta: object, more: object = {}, word?: boolean): Event => ({ data: { id: 'chatcmpl-1', object: 'chat.completion.chunk', created: 1, model, choices: [{ index: 0, delta, finish_reason: null, ...more }] }, word })
    return [
      chunk({ role: 'assistant', content: '' }),
      ...(call ? [chunk({ tool_calls: [inChat(call)] })] : words(text).map(content => chunk({ content }, {}, true))),
      chunk({}, { finish_reason: call ? 'tool_calls' : 'stop' }),
      { data: { id: 'chatcmpl-1', object: 'chat.completion.chunk', created: 1, model, choices: [], usage: { prompt_tokens: input, completion_tokens: output, total_tokens: input + output } } },
      { data: '[DONE]' },
    ]
  },
  gemini(model, { text = '', call, input, output }) {
    const usageMetadata = { promptTokenCount: input, candidatesTokenCount: output, totalTokenCount: input + output }
    const chunk = (part: object, more: object = {}, word?: boolean): Event => ({ data: { candidates: [{ index: 0, content: { role: 'model', parts: [part] }, ...more }], modelVersion: model, usageMetadata }, word })
    return [...(call ? [chunk({ functionCall: { name: call.tool, args: call.input } })] : words(text).map(text => chunk({ text }, {}, true))), chunk({ text: '' }, { finishReason: 'STOP' })]
  },
}

/** The same answer in one piece. */
export const whole: Record<Format, (model: string, turn: Turn) => object> = {
  messages: (model, { text, input, output }) => ({ id: 'msg_1', type: 'message', role: 'assistant', model, content: [{ type: 'text', text }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: input, output_tokens: output } }),
  responses(model, turn) { const { item, ...response } = inResponses(model, turn); return response },
  chat: (model, { text, call, input, output }) => ({
    id: 'chatcmpl-1', object: 'chat.completion', created: 1, model, usage: { prompt_tokens: input, completion_tokens: output, total_tokens: input + output },
    choices: [{ index: 0, message: { role: 'assistant', content: text ?? null, ...(call && { tool_calls: [inChat(call)] }) }, finish_reason: call ? 'tool_calls' : 'stop' }],
  }),
  gemini: (model, { text, input, output }) => ({ candidates: [{ index: 0, content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }], modelVersion: model, usageMetadata: { promptTokenCount: input, candidatesTokenCount: output, totalTokenCount: input + output } }),
}

const inChat = (call: Call) => ({ index: 0, id: `call_${id()}`, type: 'function', function: { name: full(call), arguments: JSON.stringify(call.input) } })

function inResponses(model: string, { text = '', call, input, output }: Turn) {
  const at = id()
  const item = call?.tool === SEARCH
    ? { type: 'tool_search_call', id: `ts_${at}`, call_id: `call_${at}`, execution: 'client', arguments: call.input, status: 'completed' }
    : call ? { type: 'function_call', id: `fc_${at}`, call_id: `call_${at}`, name: call.tool, namespace: call.namespace, arguments: JSON.stringify(call.input), status: 'completed' }
    : { type: 'message', id: `msg_${at}`, role: 'assistant', status: 'completed', content: [{ type: 'output_text', text, annotations: [] }] }
  const usage = { input_tokens: input, input_tokens_details: { cached_tokens: 0 }, output_tokens: output, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: input + output }
  return { id: `resp_${at}`, object: 'response', created_at: 1, model, status: 'completed', output: [item], usage, item }
}
