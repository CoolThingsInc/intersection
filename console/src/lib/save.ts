import { readText } from '@/api/client'

export function save(name: string, text: string, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type }))
  Object.assign(document.createElement('a'), { href: url, download: name }).click()
  setTimeout(URL.revokeObjectURL, 1000, url)
}
// The API gives the same rows as a table.
export const saveTable = async (name: string, path: string) => save(`${name}.csv`, await readText(path, { table: true }), 'text/csv')
