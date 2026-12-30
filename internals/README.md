# Internals

These pages explain the decisions behind the code of Intersection. Start with [ARCHITECTURE.md](../ARCHITECTURE.md), a short map of the gateway. How to install and use it is in the [documentation](../docs/en/index.md).

| You change | Read |
|---|---|
| Reading a request, the checks, refusals, headers, the stream | [requests.md](requests.md) |
| Choosing a provider and an account, trying another one, translation, DNS, TLS, proxies | [providers.md](providers.md) |
| How tokens are read and what they cost | [usage.md](usage.md) |
| Limits, periods, the list of prices | [limits.md](limits.md) |
| The script that sets up a computer, or a program it knows | [connect.md](connect.md) |
| Tables, the journal, recordings, backups | [database.md](database.md) |
| Sign-in, roles, SCIM, sessions, the audit log | [access.md](access.md) |
| The API of the console | [api.md](api.md) |
| Starting, stopping, upgrades, `ix doctor`, metrics, notifications | [running.md](running.md) |
| Anything in Blood | [blood.md](blood.md) |
| Tests | [testing.md](testing.md) |

When you change a rule, change its explanation in the same commit. When you find out why a rule is there, write the reason beside it.
