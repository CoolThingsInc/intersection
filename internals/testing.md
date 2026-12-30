# Testing

Which mistakes each suite can catch and which it cannot, how to use the gate simulation, and what a test needs before we believe it. The commands for each folder are in [tests/AGENTS.md](../tests/AGENTS.md).

Two mistakes are worse than all others here: one that ends the process, because every running answer goes with it, and one that counts money wrongly, because nobody notices. Most of what follows exists because of these two.

## Which test to write

| You changed | Write | Example to copy |
|---|---|---|
| A calculation or a decision | A table of cases beside the code | `ix/src/desk/checks_tests.blood` |
| Reading of bytes from outside | Random and damaged data, cut at random places, compared with a slow version | `ix/src/wire/json_tests.blood` |
| How we count an answer of a provider | The recorded answer with its exact sum | `tests/vectors/usage.json` |
| What an error of a provider means | The answer with its source and its meaning | `tests/vectors/provider-errors.json` |
| The words of a refusal | Its text, and the whole answer for each kind of client | `tests/vectors/refusals.json` |
| Limits: when something is charged and written | A step in the state model of the ledger, and the mistake it must catch | `ix/src/desk/ledger_model_tests.blood` |
| When something happens in a request | A case for the gate simulation | `ix/src/sim/gate_tests.blood` |
| Bytes on the wire, or `vendor/http` | A test with real sockets | `tests/wire/pass_test.go` |
| What is written to the database, and when | A check after the process was killed | `tests/crash/crash.ts` |
| What somebody reads in Claude Code, Codex, omp or OpenCode | A run of the real program | `tests/clients/refusals.test.ts` |

Take the first row that can show the mistake. A test beside the code runs in milliseconds and names the line. A real program takes seconds and says only that something is wrong.

## What each suite proves

| Suite | How it works | What it cannot see |
|---|---|---|
| `ix/src/usage`, `ix/src/price` | Every recorded answer is read whole, cut at every single byte, and byte by byte. The result must be the same each time, down to the picodollar | A new field that no recording has |
| `ix/src/desk/ledger_model_tests.blood` | The ledger holds what was spent against each limit. The package `verify` tries every order of up to three requests, two at once, two midnights, two changes of the limit and two charges by another process. In a smaller run, with two requests and one such charge, the real ledger must agree with the model at every step | Anything the model leaves out |
| `mise run sim` | The gate simulation: the real gate on a simulated network and clock, see below | The kernel, TLS, the real desk, SQLite |
| `mise run wire` | The real gate between scripted clients and providers on raw sockets, compared byte for byte. At the end it must stop with status 0 and without an error in its log | Limits and the journal: `tests/wire/stand-in` takes the place of the desk |
| `mise run tls` | Real TLS with wrong, expired and foreign certificates, damaged records and broken connections. `tests/tls/fuzz.c` attacks our C code alone, with the sanitizers watching. No byte may arrive that the server did not send | What only a real provider does |
| `mise run crash` | The scribe is killed at a random moment, 250 rounds alone and 250 beside a second process. After that the real `sqlite3` looks for requests that were reported as written and are missing. It adds up the journal and compares: spending by the hour, and requests, cost, tokens and the number of answers with a first-token time by the day | The gate: a loop makes up the requests. The table `spend_part` and the other columns of `day` |
| `mise run ways` | Providers and secrets change 60 times under load, by file and over the API, and the gateway is killed in between. Each answer names the secret that its provider saw | How real providers behave: all are made up |
| `mise run crowd` | Ten thousand keys, people and changes while requests run. Nobody may hold the database for more than 5 seconds, because a scribe that cannot write for 30 stops the gateway. `ix apply` writes everything or nothing, so it may take 12 | A disk slower than yours |
| `mise run memory` | 120,000 requests. After the first 40,000 every cache is full, and from then on the memory may grow by 8 MB at most. A map that nobody empties shows here in a minute, in an installation after months | Growth from requests that are not in its mix |
| `tests/clients` | The real programs, set up by our script, work through `ix dev` with a provider of ours: tools, pictures, Ctrl-C, a summed-up conversation, and each refusal that the program can meet | What a version does that we have not pinned |
| `tests/connect` | The connecting script on a computer made for one case, in every shell found here. Files are compared whole: before, after, and after undoing it. Ctrl-C comes at random moments | The real programs; those are in `tests/clients` |
| `tests/start` | The real supervisor: crashes, upgrades while answers are being written, copies | Docker, systemd and proxies: `mise run deploy-test` |
| `mise run flows` | People's tasks in the console, in a browser against the real gateway, on a computer and on a phone | Whether it looks right. `FLOWS=FOLDER` writes a picture of each step |

Three suites bring a desk of their own: `tests/wire/stand-in`, `tests/tls/src/main.blood` and `ix/src/sim/desk_tests.blood`. A new call of the service `Desk` has to be added there too, unless the service gives it a body.

## The gate simulation

`ix/src/sim` runs the real gate, with the real HTTP code and the real reading of usage, on a simulated network and clock. Clients, providers and the desk are simulated too. Everything happens in one thread and depends on one number, the **seed**. The same seed gives the same run, so a rare failure can be watched as often as you like. Fifteen minutes of silence take no time.

```mermaid
flowchart LR
  seed[Seed] --> script[Script: who does what, and when]
  script --> stage[Stage: plays clients, providers, console and disk]
  stage <--> gate[The real gate]
  stage --> judge[Judge: could it rightly end like this?]
  gate -- "what it told the desk" --> judge
```

| Part | File | What it does |
|---|---|---|
| Script | `script_tests.blood` | Draws up to five requests, the keys, a moment when a key is turned off, a slow disk, a leaving gateway, faults of the network |
| Stage | `stage_tests.blood` | Acts as everybody else, between two waits of the gate, and notes when each thing really happened |
| Narrow network | `links_tests.blood` | Gives each connection limited room. The simulated one takes any amount at once, and the hard cases begin when a client stops reading |
| Desk | `desk_tests.blood` | Plays the desk and writes down what the gate says to it |
| Judge | `judge_tests.blood` | Compares all this with the rules |
| Crowd | `crowd_tests.blood` | Sends many requests after the run and expects every place (the right to have one request running) and all the room for bodies to be free again. That finds a request that gave something back too late or never. Left out when the gateway was told to stop, and after a run with a lobby |
| Lobby | `lobby_tests.blood` | Takes all connections and lets more clients come. A few lines of obvious code work out which connection the gate has to close, or whether the newcomer has to go |

**The judge does not know the settings of the gate.** Its numbers are the promises, written down a second time. If it read the constants of `ix/src/gate`, a wrong constant would be right by definition. When you change a promise, change both.

**The judge accepts several ends,** because a client can leave in the same millisecond in which the provider breaks off. `endings_of` lists each end that something in the run could have caused, with the time from which and until which it is allowed. Anything else is a mistake.

**The simulation never wakes the gate without a reason.** The stage acts while the gate waits in `Poll.wait`. If that brings no event for the gate, it goes on waiting, as it would on a real system. So a forgotten wake-up shows as a request that never ends.

### When it fails

The output has the seed, each broken rule in words, and for each request what happened at which millisecond. Then:

```sh
blood test ix/src/sim/gate_tests.blood --seed 624
```

Read the times of the request that is named first. The rule was broken there, but the cause is often in another request of the same run.

### Adding a behaviour

1. **Script.** A field of `Scene`, or a variant of `Leaves`, `Fate` or `Word`, whose default is the ordinary case. Then its chance in `pick_scene` or `Script.draw`. Draw it often enough to meet the other behaviours, and rarely enough that most requests still get far.
2. **Stage.** What the client does in `act_client`, the provider in `act_server`. If the judge has to know when it happened, add the time to `ClientTruth` or `ServerTruth`.
3. **Judge.** How such a request may end, in `endings_of` or `push_provider_endings`, and from when to when.
4. **Break the gate on purpose,** so that only the new behaviour can show it, and run 300 seeds.

One more random choice in the script changes what every old seed does. If one case must stay, write it out as a `Script` of its own in `gate_tests.blood`, as the tests below the first one do. Do not keep a seed for it.

## When we believe a test

**It has been red.** Put the mistake into the code that the test is about, see it fail, take the mistake out. Where that is worth keeping, the mistake stays in the test: `ledger_model_tests.blood` has a list `Planted` of six ways to get a limit wrong, and `verify.assert_all_break` demands that the model finds each.

**It counts what it reached.** Random data can miss the one case that matters, thousands of times, and stay green. `ix/src/desk/access_random_tests.blood` counts 17 situations by name and fails when one makes up less than half a percent of the runs. `ix/src/usage/stories_tests.blood` counts the cuts that fell inside an escape, a number or a letter. At least assert that both good and bad input came up, as in `assert read_well > 1000 && refused > 500`.

**Its expected value comes from somewhere else.** From the provider's manual, a calculation by hand, or a second version that is slow and obvious. Copying what our code printed proves only that it still prints it.

| Fast | Slow and obvious |
|---|---|
| The JSON reader, 64 bytes at a time | A tree of the whole body, `slow_read` in `ix/src/wire/json_tests.blood` |
| Matching names of models | Recursion over the pattern, `slow_match` in `ix/src/wire/models_tests.blood` |
| Remembered conversations, in two halves | A plain list, `ix/src/desk/conversation_tests.blood` |
| The table of running requests | A list of pairs, `ix/src/gate/flight_tests.blood` |
| Editing settings with `awk` and `sh` | The parsers of Bun, `tests/connect/settings.test.ts` |

The slow version must not share code with the fast one, or both have the same mistake.

**Damaged data has one rule:** the reader may understand nothing, but it may not trap, and it must say the same however the data was cut. `verify.property` shrinks a failure to a small case and prints what you pass to `t.show`.

## The big commands

| Command | Contains | When |
|---|---|---|
| `mise run check` | `blood check`, lint, all tests beside the code, the guides, a release build. The gate simulation runs with a few seeds | Before every pull request |
| `mise run sim` | 300 runs of the gate simulation, always with the same seeds | After a change in the path of a request |
| `mise run sim-long` | 5,000 runs that nobody has seen, because the time is the first seed | After a large change there |
| `mise run check-all` | `check`, `console-check`, `sim`, `crash`, `ways`, `memory`, `crowd`, `wire` with its long part, `tls`, `silence`, and `tests/start`, `tests/debug`, `tests/connect`, `tests/clients` and `tests/deploy/careful.test.ts` | Before a release, which starts it by itself |
| `mise run deploy-test` | Docker, Compose behind Traefik and Caddy, the examples for proxies, systemd in a Debian | Before a release, by hand |

`check-all` takes a quarter of an hour, because the longest silence that we promise lasts that long. So `silence` runs beside everything else, on copies of its programs and on other ports. The suites that load the computer run one after the other, because each would slow the others down.

Not in `check-all`: `mise run flows` and `mise run docs`, `deploy-test`, which needs what `mise run release try` has built, and `tests/deploy/helm.test.ts`, which needs a cluster. The Helm test works only in the cluster named in `IX_KUBE_CONTEXT`. It never takes the current one, because that may be somebody's production, and it stops if the namespace `ix-test` exists.

### What Linux needs

| For | Needs |
|---|---|
| `check` | The packages from the [contributing guide](../CONTRIBUTING.md#set-up) |
| `check-all` | Also `ps`, `ip`, and `unshare`, `nsenter` and `findmnt` from util-linux. An empty container lacks some of them. The first run downloads the real programs |
| `flows` | Chrome |
| `deploy-test` | Docker on this computer, `mise run release try` before it, and the ports 443 and 8080 free |
| Names that appear, vanish and move | `tests/tls/linux`: it builds the TLS suite as a folder for a container without a network, where the suite answers DNS itself |

**The real programs run in a sandbox:** `sandbox-exec` on macOS, namespaces on Linux. They see an empty home, no internet and none of your own settings. Where a sandbox cannot be made, `tests/clients` refuses to run. `UNGUARDED=1` allows it on a computer where there is nothing to lose.

Shells and `python3` that are missing are skipped in `tests/connect`, and the output names the shells. A green run on your computer may have tried fewer than you think.

## Upgrading from the previous release

`tests/start` always upgrades this build to itself. That cannot show whether the last release still works with a database that this build has changed. For this, name the archive of the last release for your computer:

```sh
mise run build
IX_PREVIOUS=/path/to/intersection-1.2.3-linux-amd64.tar.gz bun test ./tests/start
```

1. The old version starts, gets a setup file and answers requests.
2. This build takes over while an answer is being written. The answer must arrive whole, and every request must be in the journal and in the sums.
3. The old version takes over again, on the same database and without a copy put back. The settings must read the same to the letter, and the rows of the journal must all be there.

Step 3 is why columns are only added: [database.md](database.md). Without `IX_PREVIOUS` the test is skipped and says so. The connecting script has the same problem with settings that an older version wrote. Its test keeps them in `tests/connect/version-0.1.0.json`.
