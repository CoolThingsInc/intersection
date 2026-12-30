# Blood

How we write the server, and why. The calls to use for data from outside are listed in [ix/AGENTS.md](../ix/AGENTS.md). This page explains how to choose among them, and what else a reviewer looks for.

If you are new to the language, read `blood guide language`, `ownership` and `effects`, in this order. Blood changes with every version, so believe the compiler that `mise.toml` pins, not an example from the internet.

| To see | Open |
|---|---|
| A value that has to end exactly once | `ix/src/gate/flight.blood` |
| A service, its real layer and one for tests | `ix/src/gate/streams.blood` |
| Where the layers of the program are put together | `ix/src/cli/wiring.blood` |
| A calculation without any service | `ix/src/price/price.blood` |
| Fast code with its proof beside it | `ix/src/wire/json.blood`, `ix/src/wire/json_tests.blood` |

## One mistake ends every answer

An index out of range, an overflow or a division by zero is a **trap**: the process ends with status 101. Nothing can catch it, and `defer` does not run. The supervisor starts the next gateway within milliseconds, but every answer that was being written is cut off. Release builds check all of this too.

So a value from a client, a provider or the disk must not reach an operation that can trap. What to write instead depends on what a missing or too large value means:

| Case | Write | Example |
|---|---|---|
| It is normal that nothing is there | `get_view(i)`, and handle `.None` | A field that a provider leaves out |
| The nearest possible value is right | `saturating_sub`, `saturating_add` | What is left of a limit: 0, even when more was spent |
| Any other number would be wrong | `checked_add(b)`, and handle the overflow | `plus` in `ix/src/price/rates.blood` catches it and answers `.None`, an unknown price |
| It cannot happen, and the lines above show why | The plain operation | `body[i..i + 64]` inside `while i < n`, after `n - i >= 64`, where `n` is `body.len()`. Without the loop's condition the subtraction itself could trap |

- **Keep a plain index next to its check.** If the caller checks, the comment says so, as at `word` in `ix/src/core/core.blood`. Otherwise somebody changes one and forgets the other.
- **`requires` traps as well.** It is for mistakes of our own code. The standard library uses it too: `std.bytes.find` ends the process when the start lies behind the end, so read `blood show --docs` before you pass it a number from outside.
- **`to_u16()` and its relatives cut silently.** No trap, just another number.
- **A `str` is cut by bytes only as `[u8]`.** In a `str` the cut can fall into the middle of a letter.
- **A map that strangers fill needs an end and keys they cannot choose.** Without an end it takes all the memory. With chosen keys everything lands in one place of the map and each look takes longer. `ix/src/desk/conversation.blood` forgets its older half and uses a SHA-256 as the key; `std.SecureMap` solves the second problem alone.
- **`@overflow(wrap)` switches the check off for a whole function.** Only the JSON reader and the matching of model names have it, for positions and bits. Never use it where tokens or money are added.

Tests feed damaged and random data to everything that reads from outside: [testing.md](testing.md).

## What has to end exactly once

A `linear` value must be handed on or ended on every way out of a function. Forgetting it, or ending it twice, does not compile. Make a type linear when losing one would lose a record, memory, or a place: the right to have one request running. Ordinary data stays ordinary.

| Type | What it holds | How it ends |
|---|---|---|
| `Flight`, `ix/src/gate/flight.blood` | A request between its start and its line in the journal | `settle` makes that line |
| `Departure`, `ix/src/gate/front.blood` | A flight and the call to its provider, so that neither goes alone | It is taken apart, and both go on |
| `Errand`, `ix/src/manage/run.blood` | A call to the console's API that waits for a worker | A worker answers it, or `send_away` does |
| `Secret`, `vendor/ossl/stream.blood` | A connection inside OpenSSL | `free`, once |
| `std.os.Fd` | An open file or socket | `close` of the service that opened it |
| `std.sync.Channel`, `std.sync.Sink` | A handle to a queue | `release`. Their `close` only tells the other side that nothing more comes, and you still hold the handle. A channel of linear values ends with `close_drain`, which hands you what is left |

Ending one means taking it apart:

```blood
linear struct Secret { conn: u64 }

fn Secret.free(move s: Secret) needs { Native } {
    let Secret { conn } = move s
    if conn != 0 { Native.conn_free(conn) }
}
```

- **Something between the beginning and the end can fail?** Put `defer` or `errdefer` right behind the beginning. `errdefer` runs only when the function fails, and must not fail itself.
- **The value is in a field?** `std.mem.replace` takes it out and puts another one there.
- **Return what you replace.** If a connection still has an old flight, `Flights.board` returns that flight, so the caller has to finish it. A comment asking for that would be forgotten.
- **A `shareable` layer cannot hold a linear struct of ours.** That is why `Office` in `ix/src/desk/office.blood` is not marked `linear`. It contains a `Shared` handle, so the compiler still insists on its release.

A trap or a killed process ends nothing in order. What survives then is explained in [database.md](database.md).

## Services and layers

A **service** is a set of calls that a function asks for in `needs`. Some lead out of the program: the clock, the network, the database, random numbers. Others share state inside it, such as the desk with its rules and limits. A **layer** is one implementation of a service.

- **Calculations need no service.** Time and bytes come in as parameters. `Flight.settle` is told `now_ns` and `now_ms`, and working out a price takes no clock. Such code is tested with plain values.
- **`needs` shows what a function can wait for.** Nothing in `ix/src/gate` needs the file system or the database, because its thread must never wait for a disk. A new service in `needs` there is the first thing a reviewer asks about.
- **A layer is called `Service.Behaviour`:** `Desk.Live`, `Desk.Open`, `Disk.Unknown`, `Egress.Nowhere`. The reader of a `provide` sees what this program or test gets.
- **Most layers are provided in `ix/src/cli`.** A function further inside may do it when it decides how long the thing lives: the scribe opens its own database. Such a function must name in its own `needs` every service of the system that the layer uses.
- **A service that several threads call is `shareable`,** and then its layers may hold only state that threads can share. For state that changes, that is mostly a `Mutex`, an atomic or a `Sink`. Handles made for sharing work too, such as the `http.ServerHandle` below.
- **The `defer` of a layer is one direct call,** without another call among its arguments. That is why small functions like `hang_up` below exist.
- **`..` at the end of a layer passes all other calls through.** Tests use it to change a few calls of a service: `NarrowNet` in `ix/src/sim/links_tests.blood` limits how much a socket takes.

```blood
pub shareable service Streams { fn cut(move what: ix.core.Cut) }

pub layer Streams.Live(move cuts: std.sync.Sink<ix.core.Cut>, move data: http.ServerHandle): Streams {
    defer hang_up(move cuts, move data)
    fn cut(move what: ix.core.Cut) {
        let _ = cuts.try_send(move what)
        data.wake()
    }
}
```

**If the service itself gives a call a body, a layer may leave that call out.** `Desk` has many such calls, so a test writes only those it is about. But the compiler then does not tell you when `Desk.Live` lacks a new one.

## Errors

- **An error is a type in `fails { … }`.** One that a person will read carries the sentence, `BadConfig { why }`. One that code decides about is an enum.
- **`match` on a reason, a state or a kind lists every variant.** A new one then stops the build at each place that has to think about it. `_` is for what has no end, such as numbers and words from outside: `Period.from_word` answers `.None` for a word it does not know.
- **In `catch`, name the type with the variant,** `Refused.NotAllowed { .. }`, and hand on the rest with `_ => ?`.
- **`catch { _ => fail Sealed { why: … } }` is fine:** the error becomes one that says more. `_ => ()` is not, and `blood lint` stops it.
- **To lose an error on purpose write `??`,** and say why unless the line shows it. `std.sys.Fs.remove(new) ?? ()` before a new file is made needs no words.
- **`(try f()).ok()`** turns a failure into an `Option` when only success matters.
- **A refusal is a result, not a failure.** The desk returns `Result<…, Refusal>`, because the gate still compares it with what it has found itself: whoever is refused hears the first reason in the fixed order.

## Numbers and units

The compiler adds milliseconds to dollars without a word. The name is what tells them apart.

| What | Type | Name | Why |
|---|---|---|---|
| Money inside | `i64`, picodollars | `cost`, `charge_cost` | One token can cost less than a nanodollar. Whole numbers add up the same in any order |
| Money in the API | `i64`, nanodollars | `…_nusd` | JavaScript keeps them exact |
| A moment that is stored or shown | `i64`, milliseconds since 1970 | `at_ms`, `now_ms` | It means the same to every process |
| A moment to measure from | `u64`, nanoseconds | `t0_ns`, `now_ns` | This clock never steps back, but it means nothing to another process |

**Unknown is `.None`, not 0.** `Bill.cost` is an `Option`, and a sum that contains an unknown has to say so. A few fields do use 0 in this way, so read their comments before you add them up:

| Field in `ix/src/core/core.blood` | 0 means |
|---|---|
| The times in `Marks` | It did not happen. A real time is at least 1 |
| `Finished.http_status` | There was no status. The database stores NULL |
| `Bill.saved` | Nothing was saved, or nobody knows |

## What we take from the language

| What | Do we use it | Why |
|---|---|---|
| `std.Json`, `sql.Row`, `cli.Command` | Yes | One description of a type gives its JSON, its row and its command line |
| Reading JSON with `std.json` | Yes, except where every request passes | `ix/src/wire/json.blood` finds the few places it needs in a body of up to 64 MB in one pass, and `ix/src/usage/scan.blood` reads an answer piece by piece. Neither builds a tree |
| Our own `@derive` | One, `ix.openapi.Described` | The API is described from the same types that it reads and writes, so the description cannot fall behind |
| SIMD by hand | Only in the JSON reader | It reads the largest bodies on the thread that serves everybody. Elsewhere `std.bytes` does the searching |
| The package `verify`, `std.sim` | In tests | They try orders of events that nobody would think of |
| TLS | No, OpenSSL in `vendor/ossl` | Nobody has audited the TLS of the language, and in a trial it cut long answers |
| Cryptography | SHA-256, Argon2id, AES-256-GCM, `ct_eq`, random numbers | The first three are compared with official examples and with OpenSSL or BoringSSL in `ix/src/vault/crypto_tests.blood`. The HMAC that signs requests to Amazon is ours, in `ix/src/egress/aws.blood`, and uses this SHA-256 |

`siphash13` in `ix/src/desk/route.blood` is no cryptography: it spreads conversations over accounts.

## Files and names

- **One folder is one namespace,** and its tests stand beside it in `NAME_tests.blood`. There are no imports: another folder is called by its full name, `ix.price.Book`.
- **A name exists once in a namespace,** whatever file it is in. Two files cannot each have a `priv fn show`.
- **`pub` is what other folders may use.** `priv` hides a function from other folders, but files of the same namespace still see it. A `priv` method, `priv fn T.name`, stays in its file.
- **Something with neither `pub` nor `priv` is meant for its own folder.** That is only our convention: the compiler lets every folder call it. So look for `pub` before you use something from another folder.
- **A comment says why, or what a reader cannot see:** a unit, an order, the program whose odd behaviour needs this line. `///` belongs to the thing below and shows up in `blood show --docs`.

## Did it get slower

Benchmarks stand in `ix/src/usage/usage_bench.blood` and `ix/src/wire/wire_bench.blood`.

```sh
blood bench -k usage --samples 9 --save base       # before the change
blood bench -k usage --samples 9 --compare base    # after it
```

- **Return the last result, not a sum over the rounds.** The number of rounds differs from run to run, and `--compare` refuses results that differ with `CHECKSUM_MISMATCH`.
- **Pass the result through `.black_box()`,** or the compiler leaves out the work.
- **On a busy computer believe the allocations, not the time.**
- **What must not allocate is held by a test:** `@budget(max_heap_allocs: 0)` on a small function that only calls the real one. On the real one it would stop inlining, and the test would make it slower.

The whole gateway is measured by the [benchmark](../bench/README.md).

## What the compiler says

`blood check` and `blood build` find different mistakes, so a green `check` alone is not enough: `check` reads all code, `build` only what the program reaches, but it goes on to machine code.

| Message | What happened | What to do |
|---|---|---|
| `linear_not_consumed` at a `?` | The function can leave here while it still holds the value | `defer` or `errdefer` before this line, or make the value later |
| `linear_not_consumed` at an assignment | The old value in that field would be lost | `std.mem.replace`, then end the old one |
| `live_view` | Something you borrowed from this value is still in use below | Use it up first, or keep a position instead of the piece |
| `view_escapes` | You keep or return a piece of something that ends here | `.clone()` where it is kept |
| `move_from_index` | `v[i]` lends, it does not give away | `.clone()`, `swap_remove`, or `std.Vec.replace` |
| `moved_read_param` | A parameter is only lent unless it says `move` | `move` in the signature and at the call, or `.clone()` |
| `call_aliases` | One call changes a value and reads it at the same time | Put what you read into a `let` first |
| `second_class_closure` | A closure was stored or passed on | Write it right where it is called |
| `unhandled_failure` | A call can fail, and `fails` does not name that | `catch` it or add the type |
| `a catch arm must name its error type` | `catch { .NotAllowed { .. } => … }` | Write the type: `Refused.NotAllowed { .. }` |
| `the operand of ? is a call that can fail` | Nothing is left to fail here, often because a `?` further inside has already left the function | Remove this `?` |
| `service_wiring` | A function provides a layer that needs a service which the function does not hold | Add the service to its `needs`, or provide the layer further out |
| `missing_provider` | A layer in this `provide` needs a service that nobody provides | Add that layer to the same `provide` |
| `layer_service_mismatch` | A `shareable` service got state that threads cannot share | `Mutex`, an atomic, or a `Sink` instead of a `Channel` |
| `no trait impl providing …` | Often a `priv fn T.name` called from another file | Remove `priv` |
| `untyped_literal` | Nothing tells the type of a number | `503u16`, or a type at the `let` |
| `expected a newline or ';'` | The braces of a struct or a closure stand in the head of an `if` or `for` | Put it in parentheses |
| `heap_budget_exceeded` in a test | Something allocates that must not | The trap lies at the line that did it |

Something else? `blood guide traps` and `blood guide effects` list more. A wrong answer of the compiler itself starts with `invalid_bir`: write the line another way.
