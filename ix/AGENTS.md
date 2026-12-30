# The server, in Blood

The compiler is pinned in `mise.toml`. Blood is young and changes fast, so what you remember about it is often wrong. Ask the compiler instead of guessing:

| Question | Command |
|---|---|
| What is it called | `blood map --sig 'std.*hex*'` |
| What does it do, when does it stop the process | `blood show --docs std.Vec.get_view` |
| Who calls it | `blood show --callers ix.gate.run` |
| What does this message of the compiler mean | [internals/blood.md](../internals/blood.md), "What the compiler says" |
| How does the language work | `blood guide list`; start with `language`, `ownership`, `effects` |

A mistake here stops the whole process, with every answer in it:

| Data from a client, a provider or the disk | Write |
|---|---|
| `v[i]`, `d[a..b]` | `v.get_view(i)`, `v.get_cloned(i) ?? 0` |
| `a + b`, `a - b`, `a * b` | `a.checked_add(b)?`, `limit.saturating_sub(used)` |
| `a / b` | check `b` first |
| `s[a..b]` on a `str` | cut `[u8]` |
| `n.to_u16()` | check the range first, it drops the high bits silently |
| `Map` with keys that a stranger chooses | `std.SecureMap` |
| `assert`, `requires` | an error in `fails { … }` |

- **`match` on a reason, a state or a kind has no `_`.** A new variant must make the compiler show every place that has to think about it.
- **Losing an error is written `??` with a comment that says why.** `blood lint` refuses a `_ => …` that swallows one.
- **What has to end exactly once is `linear`.** `Flight` in `src/gate/flight.blood` is the example to copy.
- **Units are in the name:** `at_ms`, `t0_ns`. Money is `i64` picodollars inside and nanodollars, `…_nusd`, in the API.
- **Of the language's cryptography only SHA-256, random numbers, Argon2id and AES-256-GCM.** TLS to the outside is `vendor/ossl`.

## Where things are

| Folder of `src` | What it owns |
|---|---|
| `core` | The words everybody shares: keys, limits, reasons, records |
| `gate`, `wire`, `usage` | The thread that carries requests; reading a request; reading what an answer cost |
| `desk` | Checks and limits, in memory |
| `refusal` | What a refusal says, for each program that shows it |
| `store`, `scribe` | The database; the only task that writes to it |
| `manage`, `access`, `openapi`, `site` | The console's API; sign-in, roles, SCIM; its description; static files and connecting |
| `providers`, `price`, `egress`, `vault` | Providers, prices, the way out, sealed secrets |
| `programs` | What each program can be given by the connecting script |
| `sim`, `fake`, `dev`, `tape` | A played gateway, a fake provider, `ix dev`, recordings |

Tests stand beside the code in `NAME_tests.blood`.

## Checks

```sh
blood test ix/src/usage -k 'torn'                     # one folder, part of a name
blood test ix/src/sim/gate_tests.blood --seed 624     # one played run again
mise run check                                        # before you are done
```

`blood check` reads all code, `blood build` only what is reached, but down to the machine. They find different mistakes, and `mise run check` runs both.
