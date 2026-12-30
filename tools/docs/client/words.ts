// How the search reads words: forms of Russian and English words, code names, pasted error texts, the wrong keyboard layout.

// Snowball's stemmers as regular expressions. Each gives what the original gives on its own list of words:
// Russian 49 785, https://snowballstem.org/algorithms/russian/stemmer.html
// English 42 650, https://snowballstem.org/algorithms/english/stemmer.html
const GERUND = /(?:(?:ив|ыв)(?:ши(?:сь)?)?|(?<=[ая])в(?:ши(?:сь)?)?)$/
const REFLEXIVE = /с[яь]$/
const ADJECTIVE = /(?:[иы]ми|[ео]го|[ео]му|[иы]х|[ео]ю|[ую]ю|[ая]я|[еоиы][ейм])$/
const PARTICIPLE = /(?:ивш|ывш|ующ|(?<=[ая])(?:ем|нн|вш|ющ|щ))$/
const VERB = /(?:[иы]ла|ена|ейте|уйте|ите|[иы]ли|[еу]й|[иы]л|[иы]м|ен|[иы]ло|ено|ят|ует|уют|[иы]т|ены|[иы]ть|ишь|ую|ю|(?<=[ая])(?:ла|на|ете|йте|ли|й|л|ем|н|ло|но|ет|ют|ны|ть|ешь|нно))$/
const NOUN = /(?:а|ев|ов|ие|ье|е|иями|ями|ами|еи|ии|и|ией|ей|ой|ий|й|иям|ям|ием|ем|ам|ом|о|у|ах|иях|ях|ы|ь|ию|ью|ю|ия|ья|я)$/

export function russian(word: string) {
  const parts = /^([^аеиоуыэюя]*[аеиоуыэюя])(.*)$/.exec(word)
  if (!parts) return word
  let rest = parts[2]!
  const cut = (ending: RegExp) => rest !== (rest = rest.replace(ending, ''))
  if (!cut(GERUND)) {
    cut(REFLEXIVE)
    if (cut(ADJECTIVE)) cut(PARTICIPLE)
    else if (!cut(VERB)) cut(NOUN)
  }
  cut(/и$/)
  if (/[^аеиоуыэюя][аеиоуыэюя]+[^аеиоуыэюя].*ость?$/.test(rest)) cut(/ость?$/)
  if (cut(/ейше?$/) || /нн$/.test(rest)) cut(/(?<=н)н$/)
  else cut(/ь$/)
  return parts[1] + rest
}

const FIXED: Record<string, string> = { skis: 'ski', skies: 'sky', idly: 'idl', gently: 'gentl', ugly: 'ugli', early: 'earli', only: 'onli', singly: 'singl', sky: 'sky', news: 'news', howe: 'howe', atlas: 'atlas', cosmos: 'cosmos', bias: 'bias', andes: 'andes' }
const SHORT = /(?:[^aeiouy][aeiouy][^aeiouywxY]|^[aeiouy][^aeiouy]|past)$/
const DERIVED: [RegExp, Record<string, string>][] = [
  [/(?:ational|ization|iveness|fulness|ousness|tional|biliti|lessli|entli|ation|alism|aliti|ousli|iviti|fulli|ogist|enci|anci|abli|izer|ator|alli|bli|(?<=l)ogi|(?<=[cdeghkmnrt])li)$/, { ational: 'ate', ization: 'ize', iveness: 'ive', fulness: 'ful', ousness: 'ous', tional: 'tion', biliti: 'ble', lessli: 'less', entli: 'ent', ation: 'ate', alism: 'al', aliti: 'al', ousli: 'ous', iviti: 'ive', fulli: 'ful', ogist: 'og', enci: 'ence', anci: 'ance', abli: 'able', izer: 'ize', ator: 'ate', alli: 'al', bli: 'ble', ogi: 'og' }],
  [/(?:ational|tional|alize|icate|iciti|ative|ical|ness|ful)$/, { ational: 'ate', tional: 'tion', alize: 'al', icate: 'ic', iciti: 'ic', ical: 'ic' }],
]

export function english(word: string) {
  if (FIXED[word]) return FIXED[word]
  if (word.length < 3) return word
  // A capital Y is a consonant.
  let stem = word.replace(/^'/, '').replace(/^y/, 'Y').replace(/([aeiouy])y/g, '$1Y')
  const past = (from: number) => from + (/^.*?[aeiouy][^aeiouy]/.exec(stem.slice(from))?.[0].length ?? stem.length - from)
  const first = /^(?:gener|commun|arsen|past|univers|later|emerg|organ|inter)/.exec(stem)?.[0].length ?? past(0)
  const second = past(first)

  stem = stem.replace(/'(?:s'?)?$/, '')
  if (/sses$/.test(stem)) stem = stem.slice(0, -2)
  else if (/ie[ds]$/.test(stem)) stem = stem.slice(0, stem.length > 4 ? -2 : -1)
  else if (/[aeiouy].+(?<![us])s$/.test(stem)) stem = stem.slice(0, -1)

  const tense = /(?:eed|ed|ing)(?:ly)?$/.exec(stem)
  const head = stem.slice(0, tense?.index)
  if (tense?.[0].startsWith('eed')) { if (tense.index >= first && !/^(?:proc|exc|succ)$/.test(head)) stem = head + 'ee' }
  else if (tense?.[0] === 'ing' && /^[^aeiouy]y$/.test(head)) stem = head[0] + 'ie'
  else if (tense && /[aeiouy]/.test(head) && !(tense[0] === 'ing' && /^(?:inn|out|cann|herr|earr|even)$/.test(head))) {
    stem = head
    if (/(?:at|bl|iz)$/.test(stem)) stem += 'e'
    else if (/([bdfgmnprt])\1$/.test(stem)) { if (!/^[aeo]..$/.test(stem)) stem = stem.slice(0, -1) }
    else if (stem.length === first && SHORT.test(stem)) stem += 'e'
  }
  stem = stem.replace(/(?<=.[^aeiouy])[yY]$/, 'i')

  for (const [endings, table] of DERIVED) {
    const found = endings.exec(stem)
    if (found && found.index >= (found[0] === 'ative' ? second : first)) stem = stem.slice(0, found.index) + (table[found[0]] ?? '')
  }
  const last = /(?:ement|ance|ence|able|ible|ment|ant|ent|ism|ate|iti|ous|ive|ize|(?<=[st])ion|al|er|ic)$/.exec(stem)
  if (last && last.index >= second) stem = stem.slice(0, last.index)
  const end = stem.length - 1
  if (stem.endsWith('e') ? end >= second || end >= first && !SHORT.test(stem.slice(0, -1)) : stem.endsWith('ll') && end >= second) stem = stem.slice(0, -1)
  return stem.replaceAll('Y', 'y')
}

/** The stemmer leaves a fleeting vowel apart: ошибка → ошибк, but ошибок → ошибок. Documentation is full of such words. */
const steady = (word: string) => word.replace(/(?<=[аеиоуыэюя].*[^аеиоуыэюя])[ое]к$/, 'к').replace(/(?<=[аеиоуыэюя])ек$/, 'йк')
/** Verbs whose past no rule can find. */
const irregular = Object.fromEntries('break broke broken|bring brought|build built|buy bought|choose chose chosen|come came|cut cuts|find found|forget forgot forgotten|get got|give gave given|go went gone|hide hid hidden|hold held|keep kept|know knew known|leave left|lose lost|make made|mean meant|pay paid|read reads|run ran|say said|see saw seen|sell sold|send sent|show shown|speak spoke spoken|spend spent|split splits|stand stood|take took taken|tell told|think thought|throw threw thrown|understand understood|wake woke woken|write wrote written'.split('|').flatMap(line => {
  const [verb, ...forms] = line.split(' ')
  return forms.map(form => [form, verb!])
}))

/** What a word is known by. Russian has two readings: the stemmer alone takes лимит and токен for verbs, leaves лим and ток, and never meets them with лимитов and токенов. */
export function roots(word: string) {
  if (/^[a-z']+$/.test(word)) return [english(irregular[word] ?? word)]
  const [, head = word, tail = ''] = /^([^аеиоуыэюя]*[аеиоуыэюя])(.*)$/.exec(word) ?? []
  return [...new Set([russian(word), head + tail.replace(NOUN, '')].map(steady))]
}

export const split = (text: string) => text.toLowerCase().replaceAll('ё', 'е').match(/[\p{L}\p{N}$]+(?:[_.-]+[\p{L}\p{N}]+)*/gu) ?? []
export const parts = (word: string) => word.split(/[_.-]+/)

/** Everything under which a word is kept in the index: x-ix-project is there whole and by each part. */
export const forms = (word: string) => /[_.-]/.test(word) ? [word, ...parts(word).flatMap(roots)] : roots(word)

const keys = '`qwertyuiop[]asdfghjkl;\'zxcvbnm,.'
const letters = 'ёйцукенгшщзхъфывапролджэячсмитьбю'
/** What the reader meant when the keyboard was in the other language. */
export function otherLayout(text: string) {
  const [from, to] = /[а-яё]/i.test(text) ? [letters, keys] : [keys, letters]
  return [...text.toLowerCase()].map(sign => to[from.indexOf(sign)] ?? sign).join('')
}

export type Refusal = { code: string; text?: string }
/** Addresses are left out: every refusal carries one, and the words in it mean nothing. */
const marks = (text: string) => new Set(text.toLowerCase().replace(/https?:\S+/g, '').match(/[a-z_]+|\$/g))

/** Recognises a whole pasted error by its code or by its words. Names and amounts in it are always different. */
export function findRefusal(query: string, refusals: Refusal[]) {
  const named = refusals.find(({ code }) => new RegExp(`(?<!\\w)${code}(?!\\w)`).test(query))
  if (named) return named.code
  if (query.length < 20) return
  const seen = marks(query)
  const known = refusals.filter(refusal => refusal.text).map(({ code, text }) => ({ code, words: marks(text!) }))
  const weight = (word: string) => Math.log(known.length / known.filter(({ words }) => words.has(word)).length)
  const scored = known.map(({ code, words }) => {
    let all = 0
    let met = 0
    for (const word of words) {
      all += weight(word)
      if (seen.has(word)) met += weight(word)
    }
    return { code, score: met / all }
  }).sort((a, b) => b.score - a.score)
  return scored[0]!.score > 0.5 ? scored[0]!.code : undefined
}
