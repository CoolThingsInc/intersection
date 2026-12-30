type Chosen = { model?: string | null; fast?: string | null; offer?: string | null }
/** One program out of Access, with what stands beside the programs there. `title` is the name of the installation. */
export type Told = Chosen & {
  name: string; title: string; models?: Record<string, string>; gemini_url?: string
  url: string; messages_url?: string; how?: string; context?: number | null; foreign?: boolean; opus?: string | null; sonnet?: string | null; haiku?: string | null
  instead?: Chosen & { providers: string[] } | null
}
export type Piece = { file: string; text: string }
const json = (value: unknown) => JSON.stringify(value, null, 2)
const lines = (...parts: (string | false | null | undefined)[]) => parts.filter(p => typeof p === 'string').join('\n')
// OpenCode talks to a model through the package of its format. Responses is the one of the provider itself.
const packages: Record<string, object> = { messages: { package: '@opencode/ai/providers/anthropic' }, chat: { package: '@opencode/ai/providers/openai-compatible' } }
// What `connect.sh` writes into a file that was empty, with the secret in it. `tests/connect` compares the two.
const writers: Record<string, (t: Told, secret: string) => Piece[]> = {
  'claude-code': (t, secret) => [{ file: '~/.claude/settings.json', text: json({ ...t.model && { model: t.model }, env: {
    ANTHROPIC_BASE_URL: t.url, ANTHROPIC_AUTH_TOKEN: secret,
    ...t.opus && { ANTHROPIC_DEFAULT_OPUS_MODEL: t.opus }, ...t.sonnet && { ANTHROPIC_DEFAULT_SONNET_MODEL: t.sonnet }, ...t.haiku && { ANTHROPIC_DEFAULT_HAIKU_MODEL: t.haiku },
    // Claude Code does not know how much a model of somebody else holds.
    ...t.context && { CLAUDE_CODE_MAX_CONTEXT_TOKENS: String(t.context), ...t.foreign && { CLAUDE_CODE_DISABLE_1M_CONTEXT: '1' } },
  } }) }],
  // `codex -p NAME` reads a file of its own, and refuses a profile inside `config.toml`.
  codex: (t, secret) => [{ file: `~/.codex/${t.how === 'asked' ? `${t.name}.` : ''}config.toml`, text: lines(`model_provider = "${t.name}"`, t.model && `model = ${JSON.stringify(t.model)}`, !!t.context && `model_context_window = ${t.context}`, '', `[model_providers.${t.name}]`, `name = ${JSON.stringify(t.title)}`, `base_url = "${t.url}"`, 'wire_api = "responses"', 'env_key = "INTERSECTION_KEY"') },
    { file: 'shell', text: `export INTERSECTION_KEY="${secret}"` }],
  omp(t, secret) {
    const { instead } = t, usual = t.how === 'instead' && instead, chosen = usual || t, main = chosen.model ?? chosen.offer, at = usual ? '' : `${t.name}/`
    const roles = lines(main && `  default: ${at}${main}`, chosen.fast && `  smol: ${at}${chosen.fast}`)
    return [{ file: '~/.omp/agent/models.yml', text: usual ?
      lines('providers:', usual.providers.includes('anthropic') && `  anthropic:\n    baseUrl: ${t.messages_url}\n    apiKey: ${secret}`, usual.providers.includes('openai') && `  openai:\n    baseUrl: ${t.url}\n    api: openai-responses\n    apiKey: ${secret}`) :
      lines('providers:', `  "${t.name}":`, `    baseUrl: ${t.url}`, `    apiKey: ${secret}`, '    api: openai-responses', '    compat:', '      thinkingFormat: openai', '    discovery:', '      type: proxy') },
    ...roles ? [{ file: '~/.omp/agent/config.yml', text: `modelRoles:\n${roles}` }] : []]
  },
  opencode(t, secret) {
    const file = '~/.config/opencode/opencode.json', usual = t.how === 'instead' && t.instead, chosen = usual || t, main = chosen.model ?? chosen.offer
    // Without a main model OpenCode starts on a free one of its own, and the code goes there.
    if (usual) return [{ file, text: json({ ...main && { model: main }, providers: Object.fromEntries(usual.providers.map(p => [p, { settings: { baseURL: p === 'anthropic' ? t.messages_url : t.url, apiKey: secret } }])) }) }]
    // A model without an entry is not there for OpenCode, and it starts with another one without a word.
    const entry = (format: string) => format === 'gemini' ? { package: '@opencode/ai/providers/google', settings: { baseURL: t.gemini_url } } : packages[format] ?? {}
    return [{ file, text: json({ ...main && { model: `${t.name}/${main}` }, providers: { [t.name]: { name: t.title, package: '@opencode/ai/providers/openai/responses', settings: { baseURL: t.url, apiKey: secret }, discovery: { format: 'openrouter' },
      models: Object.fromEntries(Object.entries(t.models ?? {}).map(([id, format]) => [id, entry(format)])) } } }) }]
  },
}
// By hand works for the programs whose files we know.
export const byHand = (program: string) => program in writers
export const pieces = (program: string, told: Told, secret: string): Piece[] => writers[program](told, secret)
