import { expect, test } from 'bun:test'
import type { RequestRow } from '@/api/types'
import { causeFor, resultOf, wordsOf } from './cause'

const row = (http_status: number, provider_said: string | null, reason = 'provider_rejected') => ({ status: 'failed' as RequestRow['status'], reason, http_status, provider_said })

test('the words of a provider become a cause that a person knows', () => {
  for (const [http, said, cause, reason] of [
    [503, 'internal_server_error: auth_unavailable: no auth available (last upstream error: You have run out of credits or need a subscription.)', 'No money left', 'provider_failed'],
    [402, null, 'No money left'],
    [429, 'insufficient_quota: You exceeded your current quota.', 'No money left', 'provider_limit'],
    [400, 'context_length_exceeded: This request is too long for the model.', 'Too long for the model'],
    [413, 'invalid_request_error: Request Entity Too Large', 'Too large'],
    [410, "about:blank: The model 'acme/m3' has reached its end of life.", 'Model is gone'],
    [400, "unsupported_parameter: Unsupported parameter: 'max_tokens' is not supported with this model.", 'Wrong parameter'],
    [529, 'Overloaded', 'Overloaded', 'provider_failed'],
  ] as [number, string | null, string, string?][]) expect(resultOf(row(http, said, reason)).text).toBe(cause)
})
test('what nobody knows is shown in the words of the provider', () => {
  const signature = row(400, 'invalid_request_error: messages.4.content.0: Invalid `signature` in `thinking` block')
  expect(resultOf(signature).text).toBe('Rejected (400)')
  expect(wordsOf(signature)).toBe('messages.4.content.0: Invalid `signature` in `thinking` block')
  expect(wordsOf(row(404, '404: Provider returned error: {"status":404,"title":"Not Found","detail":"Function 8c55: Not found for account"}'))).toBe('Function 8c55: Not found for account')
  // A web page is no reason, and a known cause is not said twice.
  expect(wordsOf(row(504, '<html><head><title>504</title>', 'provider_failed'))).toBeUndefined()
  expect(wordsOf(row(413, 'Request Entity Too Large'))).toBeUndefined()
})
test('a busy provider is not taken for an empty account, and our own refusals keep their names', () => {
  expect(resultOf(row(429, 'rate_limit_error: Rate limit exceeded. Please try again later.', 'provider_limit')).text).toBe('Provider limit (429)')
  expect(resultOf(row(402, null, 'budget_exceeded')).text).toBe('Limit reached')
  expect(causeFor(row(403, null, 'key_inactive')).fix).toBe('turnOn')
})
