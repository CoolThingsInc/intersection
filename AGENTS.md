# Working on Intersection

A self-hosted gateway to language models: one address and one key for people, bots and products. It checks the key and the limits, passes bytes through unchanged, and counts what they cost. The server is written in Blood, the console in React, the connecting script in POSIX shell, with a twin in PowerShell for Windows.

Read the guide of the folder you change before you edit. Skip the rest.

| You change | Read first | Check with |
|---|---|---|
| Anything in `ix/` | [ix/AGENTS.md](ix/AGENTS.md), then the page of that part in [internals](internals/README.md) | `blood test ix/src/FOLDER`, then `mise run check` |
| The path of a request: `ix/src/gate`, `wire`, `usage`, `desk` | [ix/src/gate/AGENTS.md](ix/src/gate/AGENTS.md) | also `mise run sim` and `mise run wire` |
| Tables and queries: `ix/src/store`, `scribe` | [ix/src/store/AGENTS.md](ix/src/store/AGENTS.md) | also `mise run crash` |
| `console/` | [console/AGENTS.md](console/AGENTS.md) | `mise run console-check`, and look at it in a browser |
| `connect/`: the script that sets up somebody's computer | [connect/AGENTS.md](connect/AGENTS.md) | `bun test ./tests/connect` |
| `docs/`, `tools/docs/` | [docs/AGENTS.md](docs/AGENTS.md) | `mise run docs` |
| `vendor/` | [vendor/AGENTS.md](vendor/AGENTS.md) | `mise run wire`, `mise run tls` |
| `deploy/`, `ops/` | [deploy/AGENTS.md](deploy/AGENTS.md) | `mise run release try`, `mise run deploy-test` |
| Tests | [tests/AGENTS.md](tests/AGENTS.md) | the suite itself |

`config/prices.json` is written by `mise run prices` and goes out with a release. Corrections go into `config/prices.override.json`, each with a link in `why`. What gateways fetch every day is on the branch `prices`, written by `.github/workflows/prices.yml` alone.

## Start

```sh
mise trust && mise install
mise run build        # the first one takes minutes, later ones seconds
out/ix dev            # a gateway with a fake provider, a made-up company and a ready key
```

What the system has to bring is in [CONTRIBUTING.md](CONTRIBUTING.md#set-up). `mise tasks` lists everything else.

## Rules that hold everywhere

Breaking one of these is a bug even when all checks are green.

- **Bytes pass unchanged.** Read a body, never rewrite it. The few exceptions are in [ARCHITECTURE.md](ARCHITECTURE.md#what-must-stay-true); do not add one.
- **Nothing is paid for twice.** Try another account only while the provider cannot have started and the client has not received a byte. After that, report the failure.
- **Unknown is not zero.** Keep a missing price or missing usage as unknown, in the database, the API and on screen.
- **Secrets are never kept or printed.** For our keys store the SHA-256 and the last four characters. Providers' secrets go through `ix.vault`.
- **One bad request must not stop the process.** Out of range, overflow or a failed `assert` ends every answer at once. Read data from outside with the calls named in [ix/AGENTS.md](ix/AGENTS.md).
- **Everybody can install it.** Use `example.com`, Alice and Acme in code, texts, tests and examples, never a real person, company or server.

## How to work

1. Find the first wrong decision and fix it in the layer that owns it. A symptom patched further out comes back.
2. Behaviour and its page in `docs/`, in both languages, change in the same commit. So do [ARCHITECTURE.md](ARCHITECTURE.md) and the page in [internals](internals/README.md) when they are no longer true.
3. Make the smallest change that solves the whole task. Reuse what is there; delete what your change makes useless.
4. Run the narrow check while you work and the check from the table at the end. Report what you ran and what you did not.
5. For a bug, write the test that fails first. One that catches it is enough.

Leave alone what the task does not need: other files, dependencies, formatting. Ask before adding a dependency, a setting, a database column or a new public name.

## Commits and pull requests

- Say what changes for whoever uses it, in the imperative and in plain words: `Keep the last bytes of an answer that the provider broke off`. No `feat:`, no emoji. A commit that changes what other parts rely on starts with `Contract:`.
- One logical change per pull request, against `main`. Follow [open-pr](.agents/skills/open-pr/SKILL.md) before you push.
- Push, open or comment only when the person you work for has asked for it. [CONTRIBUTING.md](CONTRIBUTING.md) has the rules for people.

## Step by step

Longer jobs have instructions in `.agents/skills`: [change-api](.agents/skills/change-api/SKILL.md), [add-refusal](.agents/skills/add-refusal/SKILL.md), [add-provider](.agents/skills/add-provider/SKILL.md), [add-program](.agents/skills/add-program/SKILL.md), [find-cause](.agents/skills/find-cause/SKILL.md), [open-pr](.agents/skills/open-pr/SKILL.md).

## These files

Everything here is in English, except the Russian half of the documentation, `docs/ru` with its words in `tools/docs/words`, and data of tests.

Add a rule here only if an agent got it wrong more than once and no test can catch it. Put it into the guide nearest to the code, say what to do instead, and remove one that is no longer true. Every `AGENTS.md` has a `CLAUDE.md` beside it that only imports it. `mise run guides` checks links, commands and sizes.
