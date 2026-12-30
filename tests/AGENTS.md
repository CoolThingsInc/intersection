# Tests from outside

Tests of one part stand beside it in `ix/src`. Here the whole program is run. Which suite catches what: [internals/testing.md](../internals/testing.md).

| Folder | Runs | Command |
|---|---|---|
| `vectors` | Recorded answers, refusals and sign-ins with the expected result. Data only | `mise run check` |
| `wire` | Real sockets against a scripted provider, bytes compared | `mise run wire` |
| `tls` | Real TLS, broken certificates, damaged records | `mise run tls` |
| `crash` | Killing it, crowds, memory over time | `mise run crash`, `ways`, `memory`, `crowd` |
| `start`, `debug` | Upgrades without Docker; `ix show`, `tail`, `doctor`, `replay` | `bun test ./tests/start ./tests/debug` |
| `connect` | The connecting script on played computers | `bun test ./tests/connect` |
| `clients` | Real Claude Code, Codex, omp and OpenCode in a sandbox | `bun test ./tests/clients` |
| `flows` | Everything that people come to the console for, step by step in a browser, on a computer and on a phone | `mise run flows` |
| `deploy` | Docker, systemd; Kubernetes in `helm.test.ts`, which needs a cluster. `careful.test.ts` needs none of them | `mise run deploy-test`; the second by hand |
| `guides` | Links, commands and sizes of the guides for agents | `mise run guides` |

- **Put a test where the mistake would be seen,** at the lowest place that can show it.
- **Break the code on purpose once** and see the new test fail. A test that has never been red proves nothing.
- **Count how often the case came up** when data are random. Thousands of runs can miss it.
- **Compare a fast parser with a slow, obvious one,** cut at random places.
- **No sleeping until something is probably done.** Wait for the event, with a limit.
- **Suites run at the same time.** Take ports, folders and keys of your own.
- **Expected values come from the vendor's manual or a calculation by hand,** not from what our code printed.

Answers recorded from a provider lose their text before they get here: `ix replay NUMBER --save FOLDER` does that. It keeps the request line, some headers and short words, so read the files for private data before you commit them.
