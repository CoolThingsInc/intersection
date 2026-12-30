// What the scripts say, in the language of the page. In one place, because the build puts the whole object wherever its name stands.
import type { Words } from '../words/en'

declare const SAID: Words['client']
export const WORDS = SAID
