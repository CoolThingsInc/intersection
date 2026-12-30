# Limits and prices

How a limit is checked and charged while requests run, and how the gateway decides whether to believe a new price list. How tokens and cost are read from an answer is in [Usage and cost](usage.md). What an owner can set is in the [documentation](../docs/en/limits.md).

| Part | Code |
|---|---|
| What a limit is, which ones can stand together | `Limit`, `trouble_with` and `parted` in `ix/src/core/core.blood` |
| Checking before a request | `ix/src/desk/checks.blood` |
| Counting in memory | `ix/src/desk/ledger.blood` |
| Hours, days, weeks, months | `ix/src/desk/calendar.blood` |
| Sums in the database | `ix/src/store/totals.blood` |
| What an unknown usage charges | `unreported` in `ix/src/price/price.blood` |
| Fetching the price list, judging it | `ix/src/providers/fresh.blood`, `ix/src/price/renew.blood` |
| Building and publishing the list | `tools/prices.ts`, `tools/publish-prices.ts` |

## What a limit is

A limit belongs to a key, a person or a project. It has a unit, a period and an amount. Each key, person or project can have 20, and all of them hold.

| Unit | Periods | Why |
|---|---|---|
| Money | Hour to month | What an answer costs is known when it is over, and that is too late for a minute |
| Tokens | Minute to month | |
| Requests | Minute | They are there against a program that runs wild |

A limit can also count only some models (`only`) or each person of a project apart (`each`). Two limits on the same key, person or project must differ in unit, period, `only` or `each`. If only the amounts differ, nobody could say which of the two holds.

**A window** is one minute, hour, day, week or month by the clock, such as this Tuesday.

**Raised for once.** `raised_to` holds until the end of the window it was set in, then the old amount is back. The end is stored with it, so nobody has to undo anything.

## Which limits apply

The limits of the key, of its person and of the project that the request works for. The whole cost goes to each of them. The order is fixed: key, person, project, and for each of them money, tokens, requests. Limits on some models come after all of these. The first one that has run out is named in the refusal.

**When a project pays alone,** what people do for it counts only for the project. Their own limits and those of their keys are neither checked nor charged. The limit of requests per minute is less exact: another process that reads this minute from the journal, during an upgrade for example, counts them for the key and the person too. The journal marks each such request, so that adding up after a crash goes by what held then and not by today's setting. Such a project must have a limit in money for all models, because nothing else would hold the request. The project's own keys keep their limits: somebody set them on purpose.

### On some models

`only` is a pattern as in the rules of access.

- **It is checked for each provider and model that the request could go to.** One that has run out is passed over, and an alias goes on to its next model. The request is refused only when none is left.
- **All models that the request names are checked,** also the spare ones that the provider may turn to by itself.
- **The cost goes to the model that the request was sent to.** If the provider called another model as well, the cost is not divided between them.
- **Not by the minute,** because which model answers is known only when it has.

### For each person in a project

- `each: amount` gives everybody the same amount. `each: equal` divides the limit of the project by the number of people on its list, rounded down. That needs both a limit in money for the same period and a list.
- A raised limit of the project raises the equal parts too.
- The project's own keys belong to nobody and have no part.
- There is no notification about a part: only the person concerned is stopped. The API shows the use of whoever has used most.

### The limit that members get from the settings

`member_limit_nusd` is stored once, as a setting. Which people it holds for is worked out when the rules are read, without a row for each. So a change reaches everybody within a second, and a person who becomes an admin and then a member again finds the same limit with everything spent. A person gets a row only when somebody raises the limit for them, and of that row only the raise counts.

A limit in money for all models that was set on the person replaces it, also a higher one. A limit on some models holds beside it. Owners and admins have none, because they could lift it themselves.

### Two tables

The first plain limit of each unit stands in `limits`, everything else in `more_limit`. During an upgrade a version that knows only `limits` runs beside this one, and it would take a limit on one model for a limit on everything.

## From the check to the charge

1. **Before the request** the sum is compared with the amount. `used >= amount` is a refusal.
2. **When the answer ends** its cost is added in memory at once. The next check sees it, written or not.
3. **The scribe writes the end** to the journal. The amount moves from "not written yet" to "stored".
4. **Once a second** the sums go to `spend` and `spend_part`, as [Database](database.md) explains.

- **Nothing is reserved at the start.** The cost of an answer is not known before its end, so requests that are already running can pass the limit. A running answer is not cut off by one: what it has produced is already paid for.
- **A request belongs to the hour in which it was accepted,** also when it ends after midnight.
- **Charges are kept in memory also where no limit is set.** One that is set in the next second has to count them.
- **The parts by model and by person are always written,** whether or not a limit needs them. A new limit on Opus then knows at once what Opus has used this month.
- **One request charges at most $10,000,** and 10<sup>16</sup> tokens. The numbers come from somebody else, and an absurd one must not break the sums of everybody.
- **After a database error the ledger is read anew.** The transaction may have reached the disk all the same, and only the database knows.

A new amount leaves what was spent untouched. A new period is added up from the stored hours, which are kept for 400 days.

## What counts

**Tokens:** everything the provider named: input, cache reads and writes, output with its reasoning, pictures and sound in tokens. A long conversation is read from the cache with every question, so an agent uses up such a limit in a few requests. Minutes of sound and letters read aloud do not count.

**Money:** what a request costs, which depends on how the provider is paid. An own price that the owner has set stands above both the list and what the provider names.

| `billing` | Cost | Counts for a limit |
|---|---|---|
| `billed` | List price, or what the provider itself named | Yes |
| `subscription` | List price | Yes. Otherwise a limit on Claude Code would never be reached |
| `free` | 0 | Its requests and tokens, but no money |

### Picodollars

One dollar is 10<sup>12</sup> picodollars, in `i64`. A price of $1 for a million tokens is 1,000,000 for one token, so prices are whole numbers and so is every sum. No amount is worked out in floats, neither in the gateway nor in `tools/prices.ts`. A product that does not fit becomes "unknown", and sums stop at the top of the range.

| What is rounded | How |
|---|---|
| A cost that the provider names as a decimal number | Halves up |
| Minutes of sound | Halves up, once for each answer |
| A price with a fraction of a picodollar, at a few resellers | Rounded, if that changes it by at most a thousandth. Otherwise the tool stops |
| The API, in nanodollars (`_nusd`) | Fractions are dropped. JavaScript holds these exactly up to nine million dollars |

## Periods and time zones

One time zone holds for the whole installation. A window is worked out from the clock each time, so there is no reset that could be forgotten. When a window ends, the ledger starts from zero by itself, and the database is asked about the new one within a second.

- **Weeks begin on Monday.** Days have 23 or 25 hours when the clocks change.
- **A day begins when the clocks first show its date or a later one.** That settles a midnight that is skipped and one that comes twice.
- **Sums are stored by the hour of this time zone,** not by the hour of UTC. In a zone that is half an hour off, a day would not be a sum of whole UTC hours.

## A limit for a minute

It smooths the flow and does not protect money. The program gets 429 with `retry-after` and goes on by itself. The other limits answer 402, because it can be weeks until they start again. [Codex gets another status](requests.md).

- **A request counts as soon as the desk lets it in,** even if the gate refuses it afterwards. Lists of models and counting tokens do not count.
- **Tokens count in the minute in which the answer ends.** An answer can take longer than a minute, and in the minute of its start nobody would see them any more.
- **Each process counts in memory.** It adds the requests of this minute that other processes let in, from the journal. Tokens it counts alone: their number is known only at the end, and by then the minute is nearly over.
- **It sends no notification** and never marks a key as limited, for the same reason.

## When usage is unknown

The journal keeps "unknown". The limits are charged an estimate, marked `estimated`, or else a client could get around a limit by hanging up before the end.

| What happened | What the limits are charged |
|---|---|
| The client left, somebody stopped the request, or the gateway shut down, and the input was named (Messages) | What was named, and the output that passed beyond it |
| The client left or was cut off in the same way, and nothing was named (Responses, Chat) | Input from the body of the request, output from what passed |
| It ended in the same way before any answer came | Input from the body of the request. The provider was already reading it |
| A whole answer without usage (Chat without `include_usage`) | Input from the body of the request, output from the text of the answer |
| A compressed answer | Input from the body of the request. Output as if each compressed byte were one byte of text in a stream, or five in a whole body |
| A model that only draws, without usage | Input from the body of the request, and 7,024 output tokens, the dearest picture in OpenAI's table |
| A recording of unknown length | Its size at four kilobytes a second, which is rather too long |
| Speech billed by the token | A quarter of a token in and one and a half out for each letter |
| The provider broke off, or reported an error in the stream | Only what it named. This is not the caller's fault |
| An error status | Nothing |

Four bytes of text make a token, rounded up. Pictures and files inside the body do not count as text. The factor five is an upper bound: prose, code and JSON gave 2.5 to 4.9 for whole bodies, and 0.2 to 0.9 for streams, where every event is packed alone. Hidden reasoning cannot be seen, so the estimate can be too low.

**A model without a price** is refused with `model_unpriced` when a limit in money applies to it, and passes otherwise. This also holds at OpenRouter, which names a price with every answer: an answer that is cut short names none, and there would be nothing to charge.

## Two versions side by side

During an upgrade two processes let requests in. The truth is in the database, and each process adds its own charges that are not written yet.

- Every process notes in the database once a second that it lives. While another one has done so within the last minute, the sums are read again every second. A process that is alone knows every charge itself and reads them once a minute.
- Limits on requests by the minute see the other process through the journal, also after a restart in the middle of a minute.
- Limits on tokens by the minute do not, so more can pass until the old process is gone.
- What a killed process had written to the journal and not added up is added by the next one.

## Where prices come from

`tools/prices.ts` builds `config/prices.json` from [models.dev](https://models.dev) and writes every combination of conditions as a flat row. It stops at a condition or a price it does not know, because leaving one out in silence means counting money wrong. Conditions that the gateway cannot see, such as the hour or the quality of a picture, make the price `approx`.

Corrections go into `config/prices.override.json`, with a link in `why`. They lie above every list, also above one that is fetched later.

A gateway asks for a newer list once a day, and again after an hour if that failed. A list that fails or is refused leaves the prices in force. One that is accepted is saved in the data folder for the next start, and used even if it cannot be saved. The file holds only that list, so a price that was kept from an earlier one can be gone after a restart. `ix doctor` says how old they are and what was not accepted.

## Before a list is believed

`Book.renew` compares it with the prices in force:

| What is odd | What happens |
|---|---|
| It is not newer | Ignored |
| It is dated more than a day ahead | Refused. It would keep out every list after it. One day can be a time zone |
| A row has a field we do not know | Refused. It may be a condition that changes the price |
| A whole list is missing, or more than 5 models and more than a quarter of one | Refused. Models go one by one |
| More than 5 models, and more than 2% of those compared, have a price that jumped tenfold or went away | Refused. That is a mistake in the file |
| One price jumped tenfold, up or down, or went away | This model keeps its old price |
| One price is ten times away from the list that came with the program | The same. Small steps every day could lead anywhere |
| A model is gone | It keeps its last price while the process runs. Somebody may still use it |

Ten times, because that is what a decimal point in the wrong place makes. A free model that begins to cost something is not a jump. Prices that we correct ourselves are not compared.

`.github/workflows/prices.yml` publishes the list every day on the branch `prices`. Before that, `tools/prices` runs the same `Book.renew` with the last published list in the role of a gateway. A list that gateways would refuse is not published. A single price they would not believe is replaced by the old one, and the run turns red so that a person looks. `--accept` publishes such prices after that. A gateway that has the old price goes on refusing the jump, until it is upgraded to a version that ships the new one or its owner sets the price.
