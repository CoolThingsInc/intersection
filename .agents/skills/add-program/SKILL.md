---
name: add-program
description: Teach the connecting script of Intersection to set up one more program, or a new version of one it knows.
---

# Add a program to the connecting script

Read [internals/connect.md](../../../internals/connect.md) first. If the script has to work around something in the new program, write it down there with the version you saw.

1. **See how the program really behaves,** in a throwaway home: which file it reads, how it asks for a key, what it does with an unknown model, what an old version does. Write down the version.
2. **`connect/programs/NAME.sh`,** by the pattern of the made-up Quill in `tests/connect/quill.sh`. The key is read from its file whenever the program can do that. Functions go into `NAME.ps1` for Windows too, under the same names; until then the list there says that it cannot be set up. `connect.sh` and `connect.ps1` themselves do not change.
3. **What it can be given** in `ix/src/programs`: ways, formats, which models are offered.
4. **The console** draws it from the answer of the gateway. Its pieces for **By hand** are in `console/src/keys/pieces.ts` and must mean the same as what the script writes.
5. **Tests:** play it in `tests/connect` exactly as it reads its settings; the real one joins `PROGRAMS` in `tests/clients/programs.ts`.
6. **Documentation:** `docs/en/connect.md`, `docs/ru/connect.md`, then `mise run docs:fill`.

Checks: `mise run build` first, because the real programs talk to `out/ix`, then `bun test ./tests/connect ./tests/clients`, `mise run check`, `mise run console-check`, `mise run docs`.

Look for these: undo leaves the file as it was, also when it had comments; a provider of the same name exists already; the program sends work somewhere else when no model is set.
