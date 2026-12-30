# Database

How the gateway writes to its one SQLite file, and which failure stands behind each rule. Two words come up everywhere: the **journal** is the table `request`, one row for each recorded request, and the **scribe** is the task that writes it. The short list to follow while you change something is [ix/src/store/AGENTS.md](../ix/src/store/AGENTS.md); this page gives the reasons.

| Part | Code |
|---|---|
| Tables, one migration after another | `ix/src/store/schema.blood` |
| Opening the file, how long to be patient | `ix/src/store/open.blood` |
| Writing requests | `ix/src/store/write.blood` |
| Sums, and catching up after a killed process | `ix/src/store/totals.blood` |
| Dead processes and old rows | `ix/src/store/upkeep.blood` |
| Questions over a long time | `ix/src/store/pieces.blood` |
| The task that writes the journal | `ix/src/scribe/scribe.blood` |
| Recorded texts | `ix/src/tape` |
| Backups and restoring | `ix/src/backup/backup.blood`, `ix/src/start/start.blood` |

## Two versions write at once

During an upgrade the old gateway finishes its answers for up to an hour while the new one takes requests. Both write to the same file. A migration therefore has to be harmless for a program that has never heard of it.

| Rule | What happens otherwise |
|---|---|
| Columns are only added, with a default | The old version reads or writes a column that is gone |
| `INSERT` names its columns | The old version's `INSERT` has one value too few as soon as a column is added |
| Nothing is added to `request`. A new fact goes into its JSON column `details` | The library reads the whole table to add a column, three seconds for a million requests, and nobody writes meanwhile |
| A row that the old version would misread goes into a table of its own | `limits` holds what every version understands. A limit on some models only is in `more_limit`: the old version would take it for a limit on everything |
| A kind that this version does not know is skipped when the rules are read | A provider or a limit from the newer version would be handled as something it is not |
| A restriction that cannot be read opens nothing | It was written to restrict, so ignoring it would open too much |

In a running gateway only the scribe migrates. Of two processes that start on an empty file, one finds the tables half made; it closes the file and comes back.

## Opening and keeping what was written

- **Open with `ix.store.options()`.** They set `trusted`. Without it Blood's SQLite library reads the whole file whenever another connection has written: 0.3 to 0.9 seconds with 300,000 requests, often with the write lock held. A damaged page is still found when it is read, and the check of the hourly backup reads every page.
- **Call `durable()` before each writing transaction,** not once after opening. The library opens files without `synchronous = FULL`, and after a failed operation it opens the file again without a word. It would then report records as written that a power cut can still take.
- **Open again and again for a while,** with `Opening`. SQLite's own waiting does not cover the moment in which another process opens or recovers the file.
- **Give up after 10 seconds, or 30 when the file is only busy.** An answer that nobody can account for must not go on, so the process ends with one line in the log and the supervisor starts the next. A busy file is not broken, and what is unwritten waits in memory, so that may take longer.

## Whoever writes long stops the gateway

SQLite has one writer at a time. If somebody else writes for 30 seconds, the scribe gives up and the process ends with every running answer. That is why long work is cut up:

- **500 rows in a transaction,** then `let_others_write()`, which sleeps 25 ms. Without the pause nobody else gets in: we look every 10 ms whether the file is free, `sqlite3` every 100 ms, and both miss a gap that short.
- **Work that cannot be divided watches the clock.** `ix apply` is all or nothing. Beside a running gateway it steps back after 10 seconds, a third of what the scribe bears. A limit in rows would prove nothing, because a loaded computer needs three times as long for the same file.
- **A change that concerns thousands of people** only notes them in `unsettled`. The first 500 get their roles in the same transaction, owners first, the others piece by piece. If the process dies, the next scribe goes on with the list.

The library uses an index for `UPDATE` and `DELETE` in two cases only: the condition names the whole primary key, or one indexed column. Anything else reads the whole table with the lock held. Two traps follow from that:

- `SELECT` can do more. Find the rows with it, then change them one by one, as `bury` does with the requests of dead processes.
- For a `DELETE` an index is taken as soon as its first column is named, even if the whole key is. So the primary key of `person_group` begins with the group: with the person first and an index on the group, taking one member out would read everybody in it.

`mise run crowd` puts ten thousand people, keys and changes through a real gateway under load and measures how long nobody else could write.

## Reading has limits too

- **A partial index** such as `request_running` is used only if the query says `INDEXED BY` and repeats its condition word for word.
- **Counting, summing or sorting over an index** first collects the rows, and the library takes at most 1,048,576 of them. A busy gateway has that many in a day. Such questions go through `Pieces`, about 250,000 requests at a time; larger blocks of memory stay with the process.
- **Do not add an index to `request` whose neighbours are different requests,** by key for example. Each request would then touch a database page of its own, which costs more than its row. The journal walks back from the newest row instead.

## The scribe

The scribe has a thread of its own. The gate puts records into its queue and does not wait for the disk, so a slow write never holds up an answer that is already running.

It takes up to 2,000 records at once and writes them in one transaction. Then it rests 10 ms, unless another 2,000 are waiting. More at once would keep the other version waiting longer than some 50 ms. Fewer would cost more, because every transaction waits for the disk and only a request that begins and ends in the same batch is written as one row.

The queue has no fixed length: a full one would lose a record, and that is money. Two things bound it. At 10,000 waiting records new requests are held back, see [requests.md](requests.md), and a scribe that cannot write ends the process.

The scribe is also the only one who reads the rules and the sums for the limits. With two tasks, a sum could be read after a transaction but before the limits in memory know of it, and the same request would count twice. Metrics, log and recordings hear of a record only after it is written.

## Sums once a second

A request goes into `request` at once and into the sums, `spend`, `spend_part` and `day`, with the next second. One request touches about six rows of sums, mostly on a database page each; writing them with every batch cost more than the request itself.

Once the end of a request is in the journal, a killed process cannot lose its cost:

1. When a request that went to a provider ends, the scribe writes a number that counts up within its process, `request.nth`. A request that the desk refuses gets none, because it is in no sum.
2. `instance.counted` says up to which number the sums are complete. It changes in the same transaction as the sums.
3. The next process, when it starts and then once a minute, adds from the journal what ended after that number. `instance.open_ms` says that none of those requests began earlier, so it need not read the whole journal.

Three cases need the same care, and the journal decides in all of them:

| Case | What happens |
|---|---|
| A transaction is reported as failed but reached the disk | The records are written again and change nothing: a row that has ended is not completed twice. The sums are then read from the database |
| A process slept or its disk hung, and others took it for dead | It signs once a second. After 30 seconds of silence it settles before it writes again, sees that somebody has moved `counted`, and goes by the journal |
| A request was marked `interrupted` and ends after all | The row is still completed and its money counted, once. It was spent |

A process that has not signed for a minute counts as dead, and its running requests become `interrupted`. The next process adds nothing before it knows the settings, because the time zone says where a day begins. The limits do not wait for the sums, they count in memory: [limits.md](limits.md).

## Changes and the revision

A change of the rules, its line in the audit log and the new revision are one transaction. The revision is one number in `meta`; `changed()` raises it, `audit()` does not. Use `changed()` for whatever the gate goes by.

- **Every process compares the number once a second** and reads all rules again when it differs. So a key that was turned off stops in the old version too.
- **The console's own call does not wait for that second.** It asks the scribe to read the rules and answers when they are in force.
- **The number is remembered last,** after the rules have been put in force. If reading breaks off half way, the next second tries again. A process that noted the number first would keep the old rules for good.

## What is kept, and for how long

The comments in `ix/src/store/schema.blood` say what each table holds.

| What | Tables | Kept |
|---|---|---|
| Requests | `request` | 30 days, or what the owner has chosen |
| Sums for the limits, by the hour | `spend`, `spend_part` | 400 days |
| Sums for the reports, by the day | `day` | Always |
| Who changed what | `audit` | Always |
| People, keys, projects, providers | `person`, `key`, `device`, `project`, `provider`, `account` | Always, with a date when deleted. Deleting a key erases its secrets and fingerprints. Deleting a provider erases the keys of its accounts, but not the encrypted password of its own proxy |
| Sessions, connection lines | `session`, `connect` | Until they expire |
| What was already notified | `notice` | 50 days after it was last true |
| Processes | `instance` | Until a clean exit. After a crash, until a day has passed and the sums are complete |

- **Deleted rows stay** because old requests hold only IDs. The name is looked up, so the history can always tell whose key it was.
- **`day` counts requests that the desk has let in,** without lists of models and token counts. `COUNTED` in `write.blood` is the same condition for `request`; a report has to use it, or its numbers differ.
- **After 500 rows for one key on one day,** a new combination is written with `other` as model and program. The client makes up both names, and the rows stay for ever. A few more can still come, one `other` for each project and provider.
- **Speeds in `day` are counts on a scale** with steps of ten percent. Medians cannot be added up, counts can.

## Refusals

A refusal costs its caller nothing, and neither does our own list of models. Anybody could ask without end, even with a key that is off, and a full disk stops the gateway. So the journal keeps some of these answers and only counts the rest:

| How many are kept | Reason |
|---|---|
| 60 a minute for each key and reason | One reason must not hide another |
| Without a key: 60 for each address and reason, 300 for all strangers together | Whoever has one address often has thousands |
| None while the disk is low: less than 500 MB free, or 5% on a disk under 10 GB. Checked once a minute | The space is for requests that cost money |
| None while 10,000 records wait | Memory has an end too |

The last one kept says in its column `more` how many like it followed. The scribe writes the whole number each time, so writing it twice adds nothing. The metrics count every refusal. A request that the desk has let in is always written, also when the gate refuses it afterwards.

## Recorded texts

While recording is on for a key, the scribe writes a folder per request below `/data/captures`: `request`, `answer`, and `cuts`, which says how many bytes came at which microsecond. With `cuts` an answer can be played again exactly as it arrived.

- **Credentials are left out of the headers and the address:** the fields in `SECRETS` of `ix/src/tape/recording.blood`, and `key` and `auth_token` in the query. Bodies are written as they are, with any secret that somebody put there.
- **64 MB for one recording, 5 GB for all.** A recording that meets a limit or a full disk is renamed to end in `.cut`, because a rename needs no space. The request itself goes on.
- **Kept for 3 days,** or 1 to 30 as set. A shorter time takes effect within a minute.
- **The console hands a text out as a plain file to save.** Whoever sent it also chose its type. Opened as a page at our address, it would act with the rights of the owner who reads it.

## Backups

The supervisor starts `ix backup --hourly` once an hour, and the real `sqlite3` does the copying.

- **Never copy the file yourself while the gateway runs.** That damaged about one copy in ten.
- **`.backup` runs inside a reading transaction.** Alone it starts over whenever another process writes, and the gateway writes every second, so a large database never got a backup.
- **The copy is checked whole before it takes its name,** and an earlier one stays until then.
- **It is readable only for the gateway's user.** Fingerprints of sessions and everybody's email addresses are inside. Recorded texts and `secret.key` are not.
- **Before a new version starts for the first time,** a backup is made. If that fails, the new version does not start: a failed upgrade could not be undone.

Hourly backups stay for a day, the first of each day and those before an upgrade for a month, those made by hand until somebody deletes them.

Restoring moves `ix.db`, `ix.db-wal` and `ix.db-shm` aside together. A write-ahead log left behind from the old database would spoil the new one. What happens next depends on whether `ix start` is running:

- **It is running:** it tries the backup and puts the old files back if the gateway does not start. If even that fails, it starts nothing, because a gateway without `ix.db` would begin with an empty one.
- **It is not:** `ix restore` moves the files and prints where the old ones are. Nobody tries the backup, and nothing comes back by itself.

## Checks

| Changed | Run |
|---|---|
| Anything in the store | `blood test ix/src/store` |
| Writing, sums, the scribe | `mise run crash`: 250 rounds of killing with one process and 250 with two. No request reported as written may be missing, and `spend` and the main sums of `day` have to match the journal. It does not look at `spend_part` |
| A write that can touch many rows | `mise run crowd` |
| How changes take effect | `mise run ways`: changes providers and secrets under load and kills the gateway after them |
