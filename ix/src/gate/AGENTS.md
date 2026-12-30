# The thread that carries every answer

One thread serves all requests. Whatever waits here stops everybody. How a request travels, and why: [internals/requests.md](../../../internals/requests.md).

| You need | Do it this way |
|---|---|
| The disk, the database, a log line | Hand it to `Desk`. `try_send` answers at once when there is no room |
| To look at a piece of an answer | Work on `[u8]` with a small state between pieces and one buffer that is cleared. No allocation, no `str`, no JSON tree |
| To count or record something | Bytes to the client first, everything else after |
| Another way for a request to end | A variant in the outcome. The compiler shows the places; the journal must still get exactly one ending |
| A limit of size, time or number | A constant in `size.blood` with the reason |

That a function allocates nothing is proven by a test: `@budget(max_heap_allocs: 0)` on a wrapper, not on the function itself, or it is no longer inlined.

## Checks

1. `blood test ix/src/gate`
2. `mise run sim`: 300 played runs with torn uploads, slow clients, broken providers. A failure prints its seed; `--seed N` plays exactly that run again.
3. `mise run wire`: real sockets, bytes compared before and after.

A new behaviour of a client or a provider goes into three files of `ix/src/sim`: how likely it is in `script_tests.blood`, what happens in `stage_tests.blood`, how it may end in `judge_tests.blood`.

Think it became slower? `blood bench -k NAME --samples 9 --save base` before the change, `--compare base` after. On a busy computer believe the allocations, not the time.
