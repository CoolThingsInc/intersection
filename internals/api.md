# The API

The conventions behind `/api`, the reasons for them, and how one description serves the server, the documentation and the console. The calls themselves are in the [documentation](../docs/en/api.md), sign-in and roles in [access.md](access.md), the steps for a change in [change-api](../.agents/skills/change-api/SKILL.md).

| Part | Code |
|---|---|
| Calls, who may make them, their query parameters | `ix/src/manage/api.blood`, `settings.blood`, `setup.blood`, `supply.blood` beside it, `ix/src/access/api.blood` |
| Shapes of answers | `ix/src/manage/shapes.blood`, `ix/src/manage/setup_shapes.blood` |
| Reading a body | `ix/src/manage/input.blood` |
| Description and examples | `ix/src/manage/describe.blood`, `ix/src/manage/examples.blood`, `ix/src/openapi` |
| The threads that answer | `ix/src/manage/run.blood` |
| The console's side | `console/src/api` |
| Calls of the connecting script | `ix/src/site/connect.blood` |

The console and other people's scripts use the same API, so a field or a call is added, never renamed or removed. A few calls want a person who has signed in and refuse an API token, such as creating another token.

## Values

| Rule | Why |
|---|---|
| Money is a whole number of nanodollars, in a field that ends in `_nusd`. A limit says `unit: "nusd"` instead, for its `amount`, `used` and `raised_to` | The unit cannot be mistaken, and clients need no fractions. Whatever is smaller than a nanodollar is cut off. A limit is at most 2^53 - 1, JavaScript's largest safe integer |
| `null` is "no value", never zero | A request without a known price has the cost `null`. Zero would claim that it was free. `unpriced` beside a sum says how many requests are missing from it |
| Time is RFC 3339 in UTC. A day in `from` and `to` is a day of the installation, both included | Limits and reports count by the same days, so the numbers agree |
| `message` is a sentence for a person, `code` a word for a program | The console shows `message` as it is. A new error needs a good sentence on the server and nothing in the console |
| A secret goes in and does not come out. Answers have `tail`, `source` or a field ending in `_set` in its place | An API token that can read settings must not collect the keys of providers. The secret of a machine added by hand can be copied again, and each time is in the audit log |

## Bodies and parameters

- **An unknown field or query parameter is a 400.** A filter with a typo would otherwise show everything, and a misspelled limit would be accepted and not hold. `stray` compares parameters with the table of the call. `/api/version` and `/api/reasons` are answered from memory, without this check.
- **Two kinds of body may have unknown fields.** To hide an item on Overview or show it again, the console sends back what we gave it. What a computer says about itself while connecting comes from a script that may be older or newer than the gateway.
- **In a `PATCH`, a missing field stays and `null` clears.** `std.FieldPatch` keeps the two apart. A field that cannot be empty goes through `replaced`, which refuses `null`.
- **A list is replaced whole:** `limits`, `members`, `models`. Its items have no ID by which one could be changed.
- **The complaint names the whole path,** `setup.programs.codex.on`. One body can have several fields called `on`.

## 400, 403 or 404

| Case | Answer |
|---|---|
| The role may not make this call at all | 403. The roles are public, so nothing is given away |
| The thing exists, but belongs to somebody else | 404, in the same words as for a thing that does not exist. A 403 would confirm that it is there |
| The body names something wrong | 400 with the path of the field |
| The change is on the disk, but the gateway has not taken it over | 503, and the sentence says that it is saved. Otherwise a script would send it twice |

What a person sees is decided by `ix.store.Sight`, a condition inside the query. A new query takes it as an argument. Filtering afterwards would get totals and pages wrong.

## Pages

- **A cursor names the last row shown, not a number of rows to skip.** New requests arrive all the time and would push rows from one page to the next. In the audit log and in requests by time it holds the row's number. Requests by cost or duration add what they are sorted by and its value. For keys, projects and people it holds the row's position in the order, with the ID last because names repeat.
- **A list sorted by spending can still move:** a row whose sum has grown may come twice or be missed until the list is read again.
- **When the order changes, start again from the first page.** Requests refuse a cursor from another sort field. Keys, projects and people do not notice it, and nobody notices a changed direction.
- **One row more than asked is read** from the journal, to know whether there is a next page without counting.
- **A page has at most 200 rows, a table 10,000.** The table for `Accept: text/csv` is made from the JSON of the same answer, so the two cannot differ.
- **A cell that a spreadsheet would run as a formula gets an apostrophe.** Anybody can name a key `=…`. What follows a `;`, a tab or a line break is guarded too: in half of Europe a spreadsheet starts a new cell at `;`, not at the comma.

## A write

1. Read the body, before anything is touched.
2. In one transaction: read the present state, check, write, and add the line to the audit log. The state is read inside, or a call would put back what somebody else has just changed in another field.
3. Call `put_in_force`: the scribe reads the rules again, and the call waits for it.
4. Answer with the state after the change.

So when the answer comes, new requests already follow the new rule. `changed` in `ix/src/store/audit.blood` writes the audit line and raises the revision number, by which other processes notice the change. `audit` writes only the line, for changes that the gate does not have to know.

Three changes leave no line there. [Access](access.md) names them and says why.

Deleting a project with keys needs `?keys=` with their exact number. That is the number the person saw when they agreed; if a key has been added since, nothing is deleted.

A changing call with a cookie needs our `Origin`, and JSON if it has a body: another site can make a browser send the cookie, but not these. A call with a token needs neither, because a browser never adds a token by itself.

Every answer forbids guessing its type, running and framing. A recorded text goes out as a plain text file to save: somebody else wrote it, and as a page it would run on the address where an owner is signed in. `ix/src/manage/guard_tests.blood` tries every route and fails when a new one is not in its list.

## Described once

The OpenAPI text that `ix api` prints is put together from what the server itself uses:

| Part of the description | Comes from |
|---|---|
| Path, parameters, roles | The tables that the router uses |
| Fields, types, what may be missing | The types that are read and written, by `@derive(ix.openapi.Described)` |
| Text of a field | The comment above it |
| Name and summary of a call, an example of its body | `describe.blood`. Its `match` has no `_`, so a call without them does not compile |
| Examples of fields | `examples.blood`: one small company everywhere, so that one call leads to the next |

**Comments of these types are part of the contract.** A comment that begins with ``One of `a` or `b`.`` becomes the list of allowed words. A field of a change may be `null` only if its comment mentions `null`.

`describe_tests.blood` sends the examples to a real server on a real database and compares each answer with its schema. A field in the answer that the description lacks is an error too. It skips three calls, because it has neither the program that makes backups nor a recorded request: `listBackups`, `createBackup` and `getRequestText`. The calls of `ix/src/access` are tested beside their code.

The names of calls (`listKeys`) and schemas become names in generated clients. Renaming a type in the code must not change them: `names()` maps one to the other.

## The console

- `console/src/api/types.ts` is written by hand, and nothing compares it with the description. The made-up gateway in `console/dev` uses the same types, so a changed type shows there. The real gateway is tried by `mise run flows`.
- There is no live stream. The console asks again: every 30 seconds for the state, every 10 for the list of requests, every 5 for running requests and for one that is open. Any order but newest first is read only every 30 seconds: for cost and duration the gateway goes through all requests. `GET /api/state` gives counts and not the rows behind them, because it is asked for all the time.
- After a change that worked, `useSend` reads everything on screen again except the session and recorded texts, because one limit shows in several places.
- What to show follows from `me.may` in the state, never from the name of a role. The server decides in any case.
- An error 5xx that is not JSON comes from a proxy in front of a dead gateway. One line above the page says so, not every block on it.

## The threads

One thread moves bytes and answers what lies in memory. The other calls wait in two queues, so that a stranger who guesses passwords does not hold up the rest:

| Calls | Threads | Length of the queue |
|---|---:|---:|
| Ordinary ones | 3 | 64 |
| Passwords, sign-in, and whatever waits for another server or for a backup | 2 | 16 |

When a queue is full, the caller is told to come again in a second. Checking one password takes 46 MiB, so two threads are also a bound for memory. Mark a call that waits for another server as `.Slow` in its table.

## What the connecting script asks

The [connecting script](connect.md) uses paths under `/connect`, not `/api`, and no session. The script identifies itself by a code that works once, and later by the secret that its computer was given. These paths answer with the same errors as the API, so a sentence for people comes with every code.
