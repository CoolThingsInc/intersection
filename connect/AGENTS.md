# The script that sets up somebody's computer

`curl … | sh` on a computer we have never seen, in files that belong to its owner. What it does for people: [docs/en/connect.md](../docs/en/connect.md). How it works and the habits of each program: [internals/connect.md](../internals/connect.md).

- **There are two of it:** `connect.sh`, and `connect.ps1` for Windows PowerShell 5.1 and PowerShell 7. Functions with the same name do the same and say the same, so change both. The words about a program stand once, in `programs/NAME.sh`, and `NAME.ps1` has only the functions.
- **`connect.sh` runs in any `sh`:** dash, bash 3.2 and 5, busybox; macOS, Debian, Alpine. No arrays, no `local`, no `[[`, no options that only GNU tools have. The commands it may call are listed as `UTILITIES` in `tests/connect/world.ts`.
- **Undo gives back every file byte for byte,** except for what the owner has changed since. Test both directions.
- **Nothing changes before Enter,** and the one-time code is not spent before it.
- **Whatever comes from the gateway or from a file is data.** Quote it with `quote` for TOML and JSON; never let it reach `eval` or an unquoted word.
- **The key stays in its file,** readable by its owner only. Never in an argument, in a message or in `d`.
- **Neither knows a program by name.** What is special about one is in `programs/NAME.sh`; a whole example is `tests/connect/quill.sh`.
- **The terminal is as it was** after every way out: Enter, `q`, Ctrl-C at any moment, a closed window.

## Checks

```sh
bun test ./tests/connect                    # every shell found here, PowerShell too, on a played computer
SHELLS=/bin/dash bun test ./tests/connect   # one of them
mise run build && bun test ./tests/clients  # the real programs in a sandbox, fetches them the first time
```

A push that changes `connect/` also runs them on Windows, in both PowerShells and with the real programs: `.github/workflows/connect-windows.yml`.

The tests never touch your own settings; keep it that way and use their sandbox to try something out. The words on screen also stand in `tools/docs/facts/output/connect.txt`, and a test compares them.
