---
name: add-refusal
description: Add a reason why Intersection refuses a request, or change what a refusal says. Use when a request must fail in a new way or its message is unclear.
---

# Add a reason for a refusal

A refusal is read by a person inside Claude Code or Codex. It says what happened, when it works again, and links to the place where it is fixed.

1. **Look at the existing ones:** `out/ix reasons`. A better text for one of them is often enough.
2. **Decide first:** where in [the order of checks](../../../ARCHITECTURE.md#the-path-of-a-request) it stands, the HTTP status, whether trying again helps.
3. **`Reason` in `ix/src/core/core.blood`.** `blood check` now lists every `match` that has to know it. Answer each one; add no `_`.
4. **The words in `ix/src/refusal`.** Some programs hide the text of some statuses: see `Dialect`.
5. **A case in `tests/vectors/refusals.json`.**
6. **A way to cause it** in `WAYS` of `tests/clients/refusals.test.ts`, so that the real programs are seen showing it.
7. **Pages `docs/en/errors/CODE.md` and `docs/ru/errors/CODE.md`,** with `fix:`, for the one who uses the key and the one who runs the gateway. Then `mise run docs:fill`.

Checks: `mise run check`, `mise run wire`, `mise run docs`, `bun test ./tests/clients/refusals.test.ts`.

The code is a public name in metrics and links. Once released it stays.
