import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { Failure } from '@/api/client'
import { Unopened } from './closed'

const shown = (silent: boolean, error: Error | null) => renderToStaticMarkup(<Unopened silent={silent} error={error} retry={() => {}} />)
test('a first visit that fails says why and can be tried again', () => {
  const html = shown(false, new Failure('The database did not answer: locked. Try again in a moment.', 503, 'storage_unavailable'))
  expect(html).toContain('The database did not answer: locked. Try again in a moment.')
  expect(html).toContain('>Retry</button>')
  // Silence opens by itself, and the first moment stays empty.
  expect(shown(true, new Failure('The gateway does not answer.', 0, 'silent'))).not.toContain('Retry')
  expect(shown(false, null)).toBe('')
})
