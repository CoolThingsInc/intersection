# Architecture

How Intersection works inside, for whoever wants to change it. How to use it is in the [documentation](docs/en/index.md), and [How it works](docs/en/how-it-works.md) follows one request without any code. The reasons behind each part are in [internals](internals/README.md).

## One container

```mermaid
flowchart LR
  world[Programs and browsers] -- "8080" --> gate
  subgraph container[One container]
    start["ix start: the supervisor"] -. watches .-> gate["Gate: the thread of requests"]
    gate <--> desk["Desk: rules and limits in memory"]
    gate --> manage["Console, API, documentation"]
    desk --> scribe["Scribe: writes the journal"]
    scribe --> db[(SQLite)]
    manage --> db
  end
  gate -- "TLS by OpenSSL" --> providers[Providers]
```

- **The supervisor** holds the listening port and hands it to the gateway as descriptor 3, the way systemd does. When the gateway falls, the next one starts on the same port within milliseconds, and new connections wait instead of being refused.
- **One thread carries all requests to models.** Everything else, the console and its API, is served by its neighbour in the same process.
- **One volume, `/data`:** the database, recorded texts, backups and the key that seals the secrets of providers.
- **HTTPS is accepted by the proxy in front.** The gateway speaks TLS outwards only: to providers, sign-in and notifications that the owner has set up, and once a day for fresh prices, which can be turned off.

## What must stay true

A change that breaks one of these is a bug, whatever else it brings.

1. **Bytes pass unchanged** while the model speaks the format of the program. There are three exceptions, all in `ix/src/wire` and `ix/src/translate`: the name of the model on the shared address, what Vertex AI wants in another place, and reasoning that we translated ourselves and take out again when the conversation returns to its own provider.
2. **Translate only when it is needed.** For a bare name, providers that speak the program's format come first; a provider or an alias that was asked for by name is used even if it means translating. What was lost is named in the journal. What the answer would be wrong without is refused.
3. **Nothing is paid for twice.** The next account is tried only while the provider cannot have started and the client has not received a byte.
4. **A refusal explains itself:** what happened, when it works again, and a link to where it is fixed. People read it inside Claude Code, Codex, omp and OpenCode.
5. **Unknown is not zero.** No price, no usage in the answer, no answer at all: that is what is stored and shown.
6. **What is written is never lost.** Once the end of a request is in the journal, its cost survives a killed process: the next one adds up what the sums do not have yet.
7. **Off means stopped.** Turning off a key, a person or a project cuts running answers within a second.
8. **Requests and answers are not kept,** unless somebody turns on recording for one key. When a provider returns an error, its words are kept, up to 2 KB, because nothing else explains the failure.

## The path of a request

| Step | Where |
|---|---|
| Read the head: path, key, project | `ix/src/wire`, `ix/src/gate/front.blood` |
| Check identity, then access, then money | `ix/src/desk/checks.blood` |
| Choose a provider and an account | `ix/src/desk/route.blood` |
| Translate, if no provider speaks the format | `ix/src/translate` |
| Send it, pass the answer on piece by piece | `ix/src/gate` |
| Read what it used, beside the stream | `ix/src/usage` |
| Work out what it cost | `ix/src/price` |
| Write it down | `ix/src/scribe`, `ix/src/store` |

**The checks run in a fixed order,** and the first one that fails is the answer. A dead key learns nothing about limits.

1. The path exists and is no WebSocket.
2. There is one key, it is known, on and not expired. Its owner is neither suspended nor blocked, and a project that owns the key has not expired.
3. A place is free for this person or key.
4. The project that the request names exists, is open to them and has not expired.
5. The provider is open to them.
6. The body is at most 64 MB and does not ask for work in the background.
7. The model can be read where a rule or the choice of a provider needs it; somebody serves it, and it is open to them.
8. The model has a price if a limit in dollars applies, and no limit has run out.

Once the body is in, the key and its owner are looked at again: an upload can take minutes, and somebody may have turned the key off. Lists of models and counting tokens cost nothing, so they answer also when a limit has run out.

`out/ix reasons` lists every reason with its status. Each has a page in `docs/en/errors`.

**The answer** goes to the client as it comes. Reading the usage runs beside it: if that fails, only the count suffers. When the provider breaks an answer off, so do we, because a clean end would look like success. When the client leaves, the provider is closed at once.

## The thread that must not wait

One thread carries every answer, so it waits for nothing: no disk, no database, no log, no host name.

- It reaches the rest only through `Desk`, which answers from memory, and hands over what has to be written without waiting for it.
- A request may wait, the thread may not. When 10,000 records wait for the disk, new requests are held back for up to five seconds and then refused with `busy`. The answers already running go on.
- Reading the usage of an ordinary answer costs no allocation; `@budget(max_heap_allocs: 0)` in the tests proves it. Recording and translating do copy.
- The client gets the bytes first, everything else comes after.
- A request in flight is `linear`: the compiler refuses code that forgets it or ends it twice. See `ix/src/gate/flight.blood`.

An index out of range or an overflow ends the whole process with every answer in it. So everything that comes from outside is read with calls that cannot fail that way, [listed here](ix/AGENTS.md), and the tests feed it damaged and random data.

## When a provider fails

The same number means different things: a wrong key is a 401 with most providers, a 400 with Google and a 403 with NVIDIA. So the words in the body decide, in `ix/src/providers/fault.blood`, against real answers in `tests/vectors/provider-errors.json`.

| The error is about | Try the next account | What rests |
|---|---|---|
| The key, the region or an empty balance | Yes | The account, five minutes |
| No connection | Yes | The account, 10 seconds |
| Too many requests | Yes | This model on this account, as long as the provider asks, or 30 seconds |
| Overload | Yes | This model on this account, as long as the provider asks, or 10 seconds |
| No such model here | Yes | This model on this account, for requests of the same kind, an hour. Nothing, if the request names several models |
| Only this request, on this account: it is larger than the account's limit for a minute, for example | Yes | Nothing |
| The request itself, or anything we do not recognise | No, the client gets the answer as it is | Nothing |

An account that rests is not shut out: it stands behind all healthy ones, of every provider, and is asked when none of them is left. When a rest is over, one request tries it. A provider can ask for a rest of at most 24 hours. If everybody has said that there is no such model, only one is asked again. A connection that closed without an answer is not tried again, because the provider may already be counting. After the accounts come other providers with the same model, or the spare models of an alias. Access, price and limits are checked for all of them before the first one is called.

## Limits and money

Limits are held in memory and take effect at once. After a start the sums come from the database; only the tokens of the current minute live in the process alone. Money is whole picodollars inside, `i64`, and nanodollars in the API. When an answer does not say what it used, that stays unknown in the journal, and the limits may be charged an estimate: [Limits](docs/en/limits.md), [Usage](docs/en/usage.md).

Prices come from `config/prices.json`, corrected by `config/prices.override.json`, and a gateway fetches fresh ones once a day from the branch `prices`.

## The database

One SQLite file. SQLite because an upgrade without a break means that the old and the new version live side by side for up to an hour, and both write.

- **One task writes the journal,** the scribe, on a thread of its own. It takes what has gathered, up to 2,000 operations, and writes it in one transaction, so a hundred requests cost about three times as much as one.
- **The journal comes first, the sums once a second.** Refusals that repeat may share an entry. Every end has a number, and the last counted one is stored in the same transaction as the sums. Whatever ended after it is counted by the next process, from the journal.
- **Changes made in the console** are written with their line in the audit log in one transaction. A revision number tells every process to read the rules again.
- **Columns are only added.** One can go a release after nobody reads it.
- **Upkeep comes in small pieces** with a pause between them: 500 old requests at a time, for example. A scribe that cannot write for too long stops the gateway.
- **Backups** are made and checked every hour by the real `sqlite3`.

The rules for changing it: [ix/src/store/AGENTS.md](ix/src/store/AGENTS.md).

## Connecting a computer

The console gives out one line for a terminal. It loads `connect/connect.sh`, or `connect.ps1` on Windows, filled in with the address and a code that works once. The script knows no program by name: each one is described by a file in `connect/programs`. It shows what it will change, asks, writes, tries every program, and can take it all back byte for byte.

## Trust in the language

Blood is young, and its makers say so. That is why:

- the compiler is pinned, and its HTTP package lies in `vendor/http` with our fixes and a test for each;
- TLS is OpenSSL 3.5, in `vendor/ossl`;
- of its cryptography we use SHA-256, Argon2id, AES-256-GCM, a comparison in constant time and random numbers. The first three are compared with official vectors and with OpenSSL or BoringSSL;
- the contract with the world is HTTP, SQLite and fingerprints of keys, none of which depend on the language.

## How it is tested

| What could break | What catches it |
|---|---|
| Usage or cost read wrongly | Recorded answers of every format with exact sums, cut at every byte: `tests/vectors` |
| Bytes from the network stop the process | Random and damaged data, beside the code |
| Events in an unlucky order | The real thread against played clients and providers with a played clock: `mise run sim` |
| Bytes changed on the way | Real sockets, compared before and after: `mise run wire` |
| Records lost in a crash | The process is killed hundreds of times: `mise run crash` |
| TLS accepts a stranger | Real TLS with every kind of wrong certificate: `mise run tls` |
| A program does not work or hides our words | The real Claude Code, Codex, omp and OpenCode in a sandbox: `tests/clients` |
| Connecting damages somebody's file | Files compared before, after and after undoing it: `tests/connect` |
| An upgrade loses requests | Upgrades under load: `tests/start`, `mise run deploy-test` |
| The documentation is wrong | Its examples are run: `mise run docs` |
| It got slower | The [benchmark](bench/README.md) |
