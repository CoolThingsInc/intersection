# Running it

What keeps the gateway up, how one version replaces another without losing a request, how a release is built, and how the program reports about itself. How to install and upgrade is in the [documentation](../docs/en/install.md), the database and its backups in [database.md](database.md).

| Part | Code |
|---|---|
| The supervisor: signals and children | `ix/src/start/start.blood` |
| Its decisions, without system calls | `ix/src/start/crew.blood` |
| Starting and stopping one gateway | `ix/src/cli/serve.blood`, `ix/src/cli/wiring.blood` |
| Files that people copy to install it | `deploy` |
| Building a release | `ops/release`, `ops/image.ts`, `ops/parts.ts`, `tools/openssl` |
| `ix show`, `ix tail` | `ix/src/look`, `ix/src/store/look.blood` |
| `ix doctor`, `ix replay`, `ix dev` | `ix/src/doctor`, `ix/src/tape`, `ix/src/dev` |
| Metrics, log, OpenTelemetry | `ix/src/telemetry` |
| Notifications | `ix/src/notify` |

## The supervisor

`ix start` opens the port, makes sure it is descriptor 3 and starts `ix serve`, which takes connections from it. The variables are those of systemd (`LISTEN_FDS=1`), so a socket from systemd works too. While no gateway runs, new connections wait in the kernel.

| What happens | Reaction | Why |
|---|---|---|
| A gateway ends | The next one starts at once | People are waiting |
| It has lived less than a minute, again and again | Pauses grow from 0.1 to 5 seconds | A crash at every start must not use up the computer |
| Eight failures, and no gateway was ever ready | `ix start` ends with 1 | Docker, Kubernetes and systemd notice a program that ends, not one that only logs its failures |
| Eight failures, but one was ready before | It goes on trying | The trouble may pass |
| Status 2: wrong settings | `ix start` ends with 2 at once | Trying again does not correct a setting. The systemd service does not restart on 2 either |
| A gateway is only paused (`kill -STOP`) | Nothing | It is not dead. `waitpid` is used because `waitid` on macOS reports stopped children too |

Inside the gateway each part has a thread of its own. When the gate, the scribe or the console fails, the whole process ends: a gateway that answers but keeps no journal would look healthy. Exporting traces, sending notifications and fetching prices only write to the log and go on.

The supervisor raises the limit on open files to 65,536. Docker and shells often allow 1,024, which a few hundred answers at once would use up. If the system refuses, the gateway takes fewer requests at once and says so in the log.

The supervisor also starts the hourly backup. While the supervisor runs, `ix restore` leaves the swap of the database to it, because only the supervisor can end every gateway first. Each supervisor holds a shared lock on the data folder. If a second one runs on the same folder, the restore stops with a reason.

## Stopping

| Signal to the gateway | What it does |
|---|---|
| SIGTERM, a balancer is there | Five seconds of notice: `/healthz` answers 503, everybody is still served, every answer closes its connection. Then as below |
| SIGTERM without a balancer, or SIGINT | Closes the port, finishes running answers for up to an hour |
| A second signal | Ends at once |

**Why the notice.** A balancer goes on sending requests until it has asked `/healthz` again. A port that closes on the signal loses them.

**Who counts as a balancer:** somebody who asked for `/healthz` from another address within the last minute, or a trusted proxy that brought a request. The second is for Caddy. As our Compose file sets it up, it does not ask for health, and when a kept connection closes under a POST, it does not repeat the request. Without a balancer nobody needs the notice, and stopping should be quick.

The supervisor closes its own copy of the port as soon as it is asked to end. Otherwise the kernel would go on accepting connections that nobody answers, and clients would hang where they should be refused.

The log always says why a gateway ended: the signal or the part that failed, and `ix: ended` when every answer was finished. A gateway that is gone without a word looks like a crash.

## An upgrade

Two versions run side by side, on the same volume, until the old one has finished its answers. That is why both must be able to write to one database.

| Where | How | What makes it work |
|---|---|---|
| systemd | Move the link, `systemctl reload` | One port, handed over (below) |
| Compose behind Caddy or Traefik | A second container, then SIGTERM to the first | The proxy sees the new copy, and the old one gives notice |
| Kubernetes | A second pod, then SIGTERM to the first | `maxUnavailable: 0`, an hour to stop, and the same node, because the volume is attached to one |
| Docker alone | Stop, then start | New requests are refused meanwhile. An image cannot set its own stop timeout, hence `--stop-timeout` in the line |

With one port, on SIGHUP:

```mermaid
sequenceDiagram
  participant S as Supervisor
  participant O as Old gateway
  participant N as New gateway
  S->>S: try the new program with "ix version"
  S->>S: become it: same process number, port and children
  S->>N: start with the same port
  N->>S: SIGUSR1, ready
  S->>O: SIGINT, finish
  O->>O: answers go on, up to an hour
```

- **The old gateway is asked to finish only when the new one is ready.** If the new one ends or is not ready within two minutes, the old one simply goes on.
- **It gets SIGINT, not SIGTERM.** A 503 from the shared port would turn the balancer away from the new gateway too.
- **A connection that was just accepted has two seconds for its first request.** Counted as idle, it would be closed while the request is on its way. This is a change of ours in `vendor/http`.
- **The program is found by the path it was called by,** not by the file that runs. After the link has moved, that path leads to the new version.
- **The console's server takes a free port on this computer,** because two versions run at once.

Before a new version runs for the first time, `ix start` backs up the database and then writes the version to a file in the data folder. The scribe of the new gateway updates the tables. `ix serve` started by hand looks for that file and refuses older tables without it, because nobody has made the backup.

| Command | Tables of an older version | Of a newer version |
|---|---|---|
| `ix start` | Makes a backup, then the gateway updates them | Works |
| `ix serve` by hand | Refuses, unless the backup has been made | Works |
| `ix show`, `tail`, `replay` | Refuse: a column may be missing | Work, and say that something may not be shown |
| `ix apply` and others that write | Refuse | Work: a newer version only adds |
| `ix backup`, `ix restore` | Take the file as it is | The same |

The commands in the comments of `deploy` are run by `tests/deploy` as they stand, under load. Change a signal, a port, a health check or the volume there, and run `mise run deploy-test`. The Helm chart is not in it: `tests/deploy/helm.test.ts` needs a cluster.

## User, file rights and data beside the program

- **User 10001, never root.** A new Docker volume gets the owner that `/data` has in the image. A folder from outside belongs to somebody else, so the start tries to write there and prints the `chown` command. Failing later would look like a damaged database.
- **`umask 077` before anything else.** The database holds what people wrote.
- **On systemd the user exists only while the service runs.** `deploy/systemd/ix` therefore has systemd run each command. Started by root directly, a command would leave files that the service cannot read.
- **Time zones and certificate authorities come with the program,** in `/app/zoneinfo` and `/app/ca.pem`, because the image has no system to bring them. For time zones the system's folder is the second choice.
- **A time zone whose rules are missing does not stop the start.** Days go on by the last known zone, UTC after a start, and the log says so. An owner must be able to open the settings and correct it.
- **Only this computer reaches the port,** unless `IX_ANY_ADDRESS=1`. The image sets it, because inside a container "this computer" is the container.

## The image and a release

The image holds the program, `sqlite3` and the folder `app`, and nothing below them: no system, no shell, nothing to update but ourselves. `ops/image.ts` writes it as an OCI layout, which needs no Docker. The program changes with every release and the files less often, so they are separate layers.

`mise run release 1.2.3` runs on the maintainer's computer:

1. Only a commit is released. `mise run check-all` runs first. `mise run deploy-test` is run by hand before a release. If the folder or the commit has changed meanwhile, it stops, because something else was checked.
2. The sources are copied, and version, commit and time are written into the copy. The time is that of the commit.
3. Both platforms are built, then the image, the archives, the Helm chart, the list of parts and the checksums.
4. With `IX_REGISTRY` it publishes. The draft on GitHub comes first, because only maintainers see it: if that fails, nothing is out. The last two steps, sending the tag and showing the draft to everybody, are left to a person.

`mise run release try` builds what is in the folder now, without checks, and never publishes.

| Rule | Why |
|---|---|
| Everything from others has a hash, and comes from a place where versions do not disappear | The same release can be built again later |
| `amd64` is built without AVX2 | Many virtual machines hide it, and the program would crash without a word |
| One build is split into program and debug lines | A second build would have other addresses, and `ops/trace` could not read a crash |
| The builder's home folder is overwritten in the debug file | It holds a person's name |
| Links among the time zones become files | The library that reads them does not follow links |
| A part without the text of its license stops the release | Its terms have to go out with it |

The image has no list of packages, so a scanner does not see which OpenSSL is in the program. `ops/advisories` compares our version with the newest one and with the published vulnerabilities. Run it once a week and before a release.

## Commands that only look

`ix show`, `ix tail` and `ix doctor` read the database and need no gateway for it.

- **`ix.store.Look` refuses every statement but a query.** A new command that looks uses it too.
- **`ix tail` asks twice a second** for rows after the last number it saw, and for those that were still running. It opens the file anew every half minute, because `ix restore` puts another one in its place.
- **It also watches its output.** `ix tail | head` would otherwise stay until the next request.
- **`ix show` takes whatever people paste:** our number or its beginning, a link, the provider's number, a whole error. Without a number it looks for the provider's words among the last 2,000 failures.

**`ix doctor`** changes nothing in the database. It tries every account that is turned on by its list of models. If the list does not prove that the key works, it asks up to three models for a short answer, and that can cost money.

A check is two functions. One gathers facts, the other judges them and asks nobody, so a test can show it every defect. The name of a check stays, because scripts read it.

To find a proxy that collects answers, the doctor asks for `/healthz/stream`: five events, 200 ms apart, that look like the answer of a provider. If they come all at once, something is buffering. Each carries a random number that the gateway chose at its start. The doctor compares the numbers from this computer and from the public address, to see whether both lead to the same gateway. An address that answers 401, 403 or 407 is `unknown`, not `broken`: a proxy may let in only a VPN.

**`ix replay`** plays a recording through a gateway of this version, started for it alone, with a provider made from the recording.

- A recording that stopped in the middle is refused, because there is nothing whole to compare with.
- `--save` replaces most texts in JSON and event streams by as many `x`, so the answer is still cut at the same bytes. The request line, some headers, names of fields, numbers and short words such as the model stay. **Look through the files for private data before you commit them.**
- `--real` asks the provider through the running gateway and costs money, so it asks first. It lends itself a key of the same owner and deletes it afterwards. The key also expires within an hour, in case the command is killed.

**`ix dev`** is this program again as `ix serve`, in a folder among the temporary files. Anybody can make a folder or a link there under a name that is easy to guess, and the file `env` in it is run by your shell. So a folder that is not ours, is a link or is open to others is refused. None of your own `IX_` variables reach that gateway: they belong to another installation.

## Metrics, log and OpenTelemetry

The scribe calls `ix.telemetry` after the client has been answered. Nothing waits for a reader: what does not fit is dropped and counted.

**Metrics.**

- Dashboards and alerts are built on the names, so a released name stays. `METRICS` in `meters.blood` is the only list; `/metrics`, `ix metrics` and the documentation follow it.
- A token is counted under one kind, so kinds can be added up.
- There is no label for keys, people or models. Those numbers are in `/api/usage`.
- Refusals and lists of models that are too many for the journal and the log are still counted here.

**The log** has one line of JSON for each request that the journal keeps, without texts, secrets or addresses of people. If nobody reads the output, lines are lost, and the next one that gets through begins with `{"lost_lines":12}`.

**OpenTelemetry** uses the names of the GenAI conventions, because receivers know them, and `ix.…` where there are none.

| Rule | Why |
|---|---|
| What the provider did not say is left out | A zero would look like an answer |
| Input tokens include cached ones, unlike in our metrics | The convention counts them so |
| `gen_ai.usage.cost` is sent, though it is not in the conventions | Without it receivers calculate with prices of their own |
| The span ID is made from the number of the request, and so is the trace ID, unless the program sent a valid `traceparent` | A batch that is sent twice is not two traces, and a request joins the trace of its program |
| Only 429, 502, 503, 504 and silence are tried again | The [OTLP rules](https://opentelemetry.io/docs/specs/otlp/#otlphttp-response) say so. Any other error would be the same tomorrow |
| A 404, 405 or 501 for the audit log is no error | Langfuse and others take traces only |
| 10,000 requests wait at most, then the oldest go | Memory has to end somewhere. The audit log is not lost: it stays in the database, and the last line sent is remembered |

Texts leave only when the key is being recorded and an owner has allowed it. When somebody who may not read texts changes the receiver, that permission goes off, or they could read there what they may not read here. A new host, port or scheme also erases the headers, which were entered for the old place.

## Notifications

Once a minute the scribe reports every condition that somebody should know about, for as long as it lasts. `ix.notify` writes into the table `notice` what has been told, so neither a restart nor a second gateway during an upgrade repeats a message.

| Event | Told again |
|---|---|
| A limit is near or reached | In its next period, or when it has been raised |
| A provider is in trouble | After it has worked again, which is told too |
| A provider does not accept an account's key, or the account is out of money | When it happens again after 15 minutes without the trouble |
| A key or a project ends | When its date changes |
| The last backup is more than two hours old | When it happens again after 15 minutes without the trouble |
| The disk is nearly full | After a day with enough space, and once more below 100 MB. The hourly backup makes free space dip, so a shorter time would repeat it |

- **"Works again" needs an answer.** A provider that nobody asks any more has not recovered.
- **An event that no channel has asked for is not marked as told,** so a channel added later still gets it.
- **A message is tried up to four times,** with pauses of 5, 30 and 120 seconds. After the fourth failure the console shows the reason beside the channel, and `notice` remembers that this channel has missed the event. While the trouble lasts, the message goes to this channel alone, so a broken webhook does not repeat everything in the others. If it was the only channel, the event counts as not told, and one that is added in its place hears of it.
- **A process on its way out says nothing.** The one that takes over does.
