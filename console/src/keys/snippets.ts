import type { Alias, Format, Model } from '@/api/types'
import { named } from '@/lib/access'

export type Part = { label?: string; text: string }
type Sample = { model: string; format: 'chat' | 'messages' }
// A model to ask in the example, and how. Anthropic itself knows only Messages. `null`: the key has none for either.
export function sampleOf(open: Record<string, Format>, models: Model[], aliases: Alias[]): Sample | null {
  for (const format of ['chat', 'messages'] as const) {
    const { models: [first], aliases: [alias] } = named(open, models, aliases, format), model = first?.id ?? alias?.name
    if (model) return { model, format }
  }
  return null
}
// How each library learns the address and the key. Sources: the documentation of each of them.
export const libraries: Record<string, (address: string, key: string, sample: Sample) => Part[]> = {
  curl: (address, key, { model, format }) => [{ text: format === 'chat' ? `curl ${address}/v1/chat/completions \\
  -H "Authorization: Bearer ${key}" \\
  -H "Content-Type: application/json" \\
  -d '{"model": "${model}", "messages": [{"role": "user", "content": "Hello"}]}'` : `curl ${address}/v1/messages \\
  -H "Authorization: Bearer ${key}" \\
  -H "Content-Type: application/json" \\
  -H "anthropic-version: 2023-06-01" \\
  -d '{"model": "${model}", "max_tokens": 300, "messages": [{"role": "user", "content": "Hello"}]}'` }],
  OpenAI: (address, key) => [{ text: `OPENAI_BASE_URL="${address}/v1"\nOPENAI_API_KEY="${key}"` }],
  Anthropic: (address, key) => [{ text: `ANTHROPIC_BASE_URL="${address}"\nANTHROPIC_API_KEY="${key}"` }],
  Gemini: (address, key) => [{ text: `GOOGLE_GEMINI_BASE_URL="${address}"\nGEMINI_API_KEY="${key}"` }],
}
