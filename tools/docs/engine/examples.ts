// Runs the samples marked with `test` against a gateway, so a broken one stops the build.
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { Config } from '../config'
import type { Facts } from './facts'
import { startGateway } from './gateway'
import type { Example } from './markdown'

/**
 * ```sh test               the sample itself is run
 * ```json title="~/file" test="command"   the sample is written to that file, then the command is run
 * expect="text"            the output must contain it
 */
export async function runExamples(examples: Example[], config: Config, facts: Facts) {
  const problems: string[] = []
  const skipped: string[] = []
  // EXAMPLES_URL and EXAMPLES_KEY point the same samples at the real program, for example `ix dev`.
  const gateway = process.env.EXAMPLES_URL ? undefined : startGateway({ config, facts, port: Number(process.env.DOCS_TEST_PORT ?? 0) })
  const url = process.env.EXAMPLES_URL ?? gateway!.url
  const key = process.env.EXAMPLES_KEY ?? 'sk-ix-demo'
  await Promise.all(examples.map(async ({ file, line, language, title, test, expect, code }) => {
    const place = `${file}:${line}`
    const fill = (text: string) => text.replaceAll(config.written.address, url).replaceAll(config.written.secret, key)
    const command = fill(test === true ? code : test!)
    // The first word that is not NAME=value.
    const program = /^(?:\w+=\S*\s+)*(\S+)/.exec(command.trim())![1]!
    if (test === true && language !== 'sh') return problems.push(`${place}: only sh runs by itself, say how to check it: test="command"`)
    if (!Bun.which(program)) return skipped.push(`${place}: ${program} is not installed here`)
    const home = await mkdtemp(join(tmpdir(), 'docs-example-'))
    try {
      if (test !== true) {
        if (!title) return problems.push(`${place}: title="path" is needed to know where the file goes`)
        const path = join(home, title.replace(/^~\//, ''))
        await mkdir(dirname(path), { recursive: true })
        await Bun.write(path, fill(code))
      }
      const run = Bun.spawn(['bash', '-euo', 'pipefail', '-c', command], {
        cwd: home, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe', timeout: 60_000,
        env: { HOME: home, PATH: process.env.PATH, TERM: 'dumb', LANG: 'en_US.UTF-8', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1' },
      })
      const [out, error, exit] = await Promise.all([run.stdout.text(), run.stderr.text(), run.exited])
      const tail = (error || out).trim().split('\n').slice(-3).join(' / ').slice(-400)
      if (exit !== 0) problems.push(`${place}: ${program} ended with ${exit}: ${tail}`)
      else if (expect && !out.includes(expect)) problems.push(`${place}: no "${expect}" in the output: ${tail}`)
    } finally { await rm(home, { recursive: true, force: true }) }
  }))
  gateway?.stop()
  return { passed: examples.length - skipped.length - problems.length, skipped, problems }
}
