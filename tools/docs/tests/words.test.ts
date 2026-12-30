import { expect, test } from 'bun:test'
import { findRefusal, forms, otherLayout, split } from '../client/words'
import { config } from '../config'
import { loadFacts, shown } from '../engine/facts'

const { reasons, clients } = await loadFacts(config)
const refusals = reasons.map(({ code, text }) => ({ code, text: text.replace('{link}', '') }))

test('any form of a word finds any other', () => {
  for (const line of ['ошибка ошибки ошибок ошибкой ошибками', 'настройка настройки настроек', 'ключ ключа ключей ключами', 'список списка списков', 'лимит лимита лимитов лимитами', 'токен токена токенов токенами', 'режим режима режимов', 'журнал журнала журнале', 'подписка подписок подписками', 'посылка посылок посылку', 'проверить проверит проверили',
    'limit limits limited', 'refuse refused refusal refuses', 'send sending sent', 'account accounts', 'install installed installation installing', 'proxy proxies', 'pay paid paying', 'budget budgets', 'connect connected connecting connection', 'write wrote written', 'recipe recipes', 'price prices priced']) {
    const words = split(line)
    for (const asked of words) for (const written of words) expect([asked, written, forms(asked).some(form => forms(written).includes(form))]).toEqual([asked, written, true])
  }
})

test('a name is found whole and by its parts', () => {
  expect(forms('x-ix-project')).toEqual(['x-ix-project', 'x', 'ix', 'project'])
  expect(split('Ставьте budget_exceeded в ~/.codex/config.toml')).toEqual(['ставьте', 'budget_exceeded', 'в', 'codex', 'config.toml'])
})

test('the wrong keyboard layout is read both ways', () => {
  expect(otherLayout('kbvbn')).toBe('лимит')
  expect(otherLayout('дшьше')).toBe('limit')
})

test('a pasted error leads to its page, whatever names and amounts it carries', () => {
  // The program tells the reasons: mise run docs builds it first.
  expect(reasons.length).toBeGreaterThan(20)
  const others: [RegExp, string][] = [[/Support bot/g, 'Nightly import'], [/Support/g, 'Website'], [/Alice(?: laptop)?/g, 'Bob'], [/\$200/g, '$1,204.50'], [/100,000/g, '2,500,000'], [/this (?:month|hour)/g, 'this week'], [/x7Qp/g, 'k2Lm'], [/openai/g, 'openrouter'], [/suport/g, 'webiste'], [/named twice/g, 'compressed']]
  for (const reason of reasons) {
    const { code, http, text } = reason
    if (!text) continue
    // Without the code in the link: people paste only a part of the message.
    const changed = others.reduce((text, [from, to]) => text.replace(from, to), text.replace('{link}', 'https://ix.example.com/requests'))
    for (const sample of Object.values(shown(reason, String(http), clients)))
      // Claude Code hides our text for one answer, nothing can be recognised there.
      if (sample?.includes('{text}')) expect([code, findRefusal(sample.replace('{text}', changed).replace('{id}', 'ixr_9ZK2'), refusals)]).toEqual([code, code])
  }
})

test('an ordinary question is not taken for an error', () => {
  for (const question of ['как поднять лимит проекта до конца месяца', 'can I use my own key with this gateway at home', 'model']) expect(findRefusal(question, refusals)).toBeUndefined()
})
