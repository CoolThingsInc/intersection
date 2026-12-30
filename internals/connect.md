# Connecting a computer

How one line in a terminal moves Claude Code, Codex, omp and OpenCode to a gateway, and which habits of these programs the script has to work around. What a person sees and types is in [Connect a program](../docs/en/connect.md). The rules for changing the script are in [connect/AGENTS.md](../connect/AGENTS.md).

| Part | Code |
|---|---|
| The script, and its twin for Windows | `connect/connect.sh`, `connect/connect.ps1` |
| What is special about one program | `connect/programs` |
| What a key has for each program, and what goes into the settings | `ix/src/programs` |
| Putting the programs into the scripts and handing them out | `ix/src/site/files.blood` |
| The calls the script makes | `ix/src/site/connect.blood` |
| The line and the choice in the console | `ix/src/manage/connect.blood`, `console/src/keys` |

The gateway decides, the script edits files. Addresses, names, models and context sizes all come from the gateway, so a new rule for choosing a model needs no change in the two scripts.

A **key** is the record with a name, an owner and limits. Each connected computer has a **secret** of its own under that key, so one computer can be disconnected and the others keep working.

## From the line to the test question

1. **Ask about the code.** `GET /connect/CODE/key` tells the script which key it is for and what was chosen. This does not spend the code, so a chat that opens the link to preview it does no harm. A key that is off, expired or blocked is reported here, before any question. A limit that has run out stops nobody, because it ends by itself.
2. **Find the programs** and their versions, all at once, because some need a second to start.
3. **Plan.** The new text of every file is made in a temporary folder while the person reads the list. The new secret does not exist before the code is claimed, so `sk-ix-…` stands in for it.
4. **Wait for Enter.** Until then nothing has changed.
5. **Claim.** `POST /connect/CODE/claim` spends the code and returns the secret of this computer.
6. **Write.** Copies of the old files first, then the secret, the record of changes, and the settings.
7. **Try** every program with one real question.
8. **Report** what works and how it was set up (`PUT /connect/self`), and disconnect the secret that the computer had before. The old secret stays until the settings are written and a program has worked, so a failure before that breaks nothing.

The code works for ten minutes, and a new one for the same key replaces an unused one. Without a code, `/connect` serves a computer that is connected already: the script presents its secret at `/connect/self`. That address answers for a key that is off too, or its computers could not be disconnected.

Before the code is spent, and again right before writing, the script checks that every file is still the one it made the plan from. If somebody has edited one meanwhile, nothing is written, because our text would erase the edit.

## Where a choice comes from

The gateway stores the choice with the code, and later with the computer. It can be made in the console, but the terminal has the last word, since only there it is known what is installed. A choice opens nothing: every request still passes the checks of the key.

- **A program without a model made for it** stays off until somebody picks one. A connected program that has lost its models gets its old settings back, and is connected again when the models return.
- **Claude Code and Codex ask for models by themselves.** When the key lacks the one they would ask for, the gateway names a stand-in, or the first real question would be refused. Claude Code moves to a new model on its first day. Codex still took `gpt-6.1-sol` a month after `gpt-6.2-sol`, so for Codex the key must have the last three releases.
- **An alias does not count as having the model.** Claude Code and Codex ask for the model by its own name.
- **A main model that somebody chose is written into omp and OpenCode,** and undo brings the old one back. If nobody chose, the script sets the one the gateway offers, but only where the program has no main model and no models from anybody else. Apple's in omp and the free ones in OpenCode do not count. With no main model at all, OpenCode 2.6.7 quietly takes a free model of its makers, and the person's code goes to opencode.ai.

The gateway picks two models by itself: a large one to offer, and a cheap one for the test question. Both come from the best group that the key has:

1. Models under their own name, before any alias. An alias can lead elsewhere tomorrow.
2. Within each of these, models known to lack tools or to hold fewer than 64,000 tokens come last. The instructions of a program alone take some twenty thousand.

**The offer is the model that handled the most tokens here in thirty days.** Counting requests would favour a small one that programs call by themselves. With no traffic it is the newest Opus, then the newest Astra, then the most expensive one up to $60 for a million tokens in and a million out, because price tells a large model from a small one. That last step skips models that came out more than a year before the newest one. If price and age leave nothing, the first model of the group is taken.

**The gateway has one name in all programs,** made from the name of the installation: Acme becomes `acme`. It is `intersection` instead if the name has no Latin letters, if a program uses it for a provider of its own (Codex does not start then, and omp goes to that provider with our settings), or if the person already has a provider with that name. The list of taken names is in `ix/src/programs/name.blood`.

## One file for one program

The scripts know no program by name. When the gateway starts, it puts every file of `connect/programs` into both scripts, so restart it after a change. These lines are from the made-up program Quill, whose whole file is `tests/connect/quill.sh`:

```sh
ways='own 1.4 Shows models from {name} as {as}/…'
settings_folder='QUILL_HOME ~/.config/quill'
values='providers.{as}.url={url}
providers.{as}.keyFile={key}
model={as}/{model}'
asks='own ask --model {as}/{try} {question}'
```

- **`ways`** has one way on a line: its word, the first version that can do it (`0` for any), and what the person reads. The first possible one is used unless the gateway names another.
- **`settings_folder`** lists places in order. A variable counts only when it is set.
- **`values`** says what to write. `{as}` is our name inside programs, `{key}` the path of the file with the secret, and the rest are fields that the gateway sends (`ix/src/programs/access.blood`). A line with an empty word is left out, so without a chosen model the last line is not written. In JSON, `@key` puts the secret itself there.
- **`asks`** is how the program answers one question, a line for each way. `{try}` is a cheap model picked by the gateway.

Each of these words starts its line, and its text stands in single quotes, with no single quote inside, not even a curly one: the gateway turns `title='Quill'` into `$title='Quill'` for PowerShell, and PowerShell ends a text at a curly quote too. Quill needs words only, so it works on Windows as it is.

Where words are not enough, the file defines a function in place of a default one: `compose`, `taken`, `settings`, `take_out` and others, listed above `use` in `connect.sh`. The same functions then go into `NAME.ps1`. Without that file the program shows `Cannot be set up on Windows yet`.

## Habits of the programs

| Program | What it does | What we do |
|---|---|---|
| Claude Code | With `apiKeyHelper` it tries a refusal eight times and never shows it | The secret itself stands in its settings |
| Claude Code | `/model` saves the choice as `model`, and a variable would win over it | We write `model`, not `ANTHROPIC_MODEL` |
| Claude Code | Takes an unknown model for one with a million tokens, so the conversation would break in the middle | `CLAUDE_CODE_MAX_CONTEXT_TOKENS` |
| Claude Code | Another model in the place of Opus gets the million all the same | `CLAUDE_CODE_DISABLE_1M_CONTEXT`, but only if no real Claude is in use, because it would lose its million too |
| Codex | Takes an unknown model for one with 272,000 tokens | `model_context_window` |
| Codex | Adds its own tables right after ours | No comment marks the end of our entry, see "Editing somebody's files" |
| Codex | `codex -p NAME` lays `NAME.config.toml` over the main file | "Only when asked" writes that file and leaves `config.toml` alone |
| omp | Has profiles, so its folder varies | We ask `omp config path` |
| omp | Asks paid questions to find out how a model wants to be told to think | `thinkingFormat: openai` |
| omp | YAML reads a name like `on` as something else | Our name is in quotes |
| omp 18 | Throws away the comments of `config.yml` when it changes it | The record keeps the whole old text |
| omp | Keeps the list of models for a day | Tests that change the address delete the kept list |
| OpenCode | Loads our list a moment after the start, and a model missing from the file is not there yet | Every model of the key is written into the file |
| OpenCode | An entry in the new format hides the whole entry of version 1 | An old entry is filled in its own format, `provider.ID.options` |
| OpenCode | Reads `opencode.json` first, then `opencode.jsonc`, which wins | We write `opencode.json`, and stop if `opencode.jsonc` already describes the same provider |
| OpenCode | A running server has read the old settings | The test question uses `--standalone` |

omp and OpenCode can be set up in two ways. As a provider of our own, `acme/…`, the gateway shows everything the key has, each model in its [native format](providers.md). In the place of the makers, under the names `anthropic/…` and `openai/…`, old conversations and settings keep their model names, but a program shows only models it knows itself, so nothing newer than the program.

What an old version cannot do is said in one line above the list, and the script sets up what works:

| Version | What is missing |
|---|---|
| Codex before 0.132 | `codex -p`, so only "always" |
| omp before 16.0 | A provider of our own, so only in the place of the makers |
| omp before 19.1 | It takes only the names from our list of models, not what they can do. A model it does not know gets no pictures, no reasoning effort and short answers |
| OpenCode before 2.6 | It does not ask for our list of models. New ones come when the script is run again |
| OpenCode before 2.0 | It reads other settings. We do not touch it |

## What is written where

| Program | File | How it gets the secret |
|---|---|---|
| Claude Code | `settings.json` | A second copy stands in the file |
| Codex | `config.toml` or `NAME.config.toml` | Runs `cat` on our file, on Windows `cmd /d /c type` |
| omp | `models.yml`, or `models.yaml` if only that exists. The main and the small model are in `config.yml` | Runs `cat` on our file, on Windows too: omp brings its own shell |
| OpenCode | `opencode.json` | Reads our file through `{file:…}` |

Our own folder is `~/.config/intersection`. The file `key` has the secret, `backup/DATE` the settings as they were, and `changes.json` is the record: which gateway this computer belongs to, and for each file whether we created it, what we wrote and what stood there. The address of the gateway is kept because a secret is shown only to the gateway that issued it, even when the computer moves to another one.

Every file that may hold a secret is readable by its user only. The settings of Claude Code get the rights 600 too, because of the second copy.

## Editing somebody's files

- **JSON is edited in the text,** value by value. Parsing and printing it again would lose spacing, order and the spelling of numbers. A value that the person has changed after us is theirs, and undo leaves it.
- **TOML and YAML entries stand under the comment `# intersection`.** An entry ends where its table or indent ends. With a second comment to mark the end, the tables that Codex adds would soon stand between the two, and undo would delete them.
- **A setting of the person at the top of `config.toml`** becomes a comment, `# intersection switched this off: …`, and comes back with undo. Each line at the top is judged alone, because the person may have changed the one before it.
- **`config.yml` is changed by omp itself,** in a copy. Undo restores the old text whole, or takes out only our two roles if the file has changed since.
- **When the choice changes, all our entries come out and the new ones go in.** So undo never depends on how often it changed.
- **A file is replaced in one step,** through symbolic links and with its old rights. Many people keep their settings in a linked folder.

| Found | What happens |
|---|---|
| JSON with comments, `providers` on one line in YAML, `model_providers = {…}` in Codex | The file stays as it is. The script says why and prints the lines to add |
| `opencode.jsonc` with comments | Not a problem, ours goes into `opencode.json` beside it |
| The program is already set up by hand for this gateway | It is left alone and tried |
| A file cannot be written: read-only, or locked by a program on Windows | The files are put back and the new secret is disconnected |
| No program is chosen | Settings go back. The secret stays and the code is not spent |
| An older setup, whose record does not say which TOML and YAML lines are ours | The script knows them from `formerly` in the program's file. omp and OpenCode stay in the place of the makers until somebody chooses otherwise |

## Trying the programs

Each program answers one question through its usual command, in an empty folder, so that no project settings interfere. It works if it ended with 0, printed something, **and the gateway has seen a new request from this computer** (`last_request_ms` moved). The last part matters: Claude Code set to Amazon Bedrock answers well and never comes to us. What the model said is ignored.

The script believes the program alone in two cases: the gateway does not say when it saw the last request, or the program was set up by hand. A program set up by hand may use another secret, and its requests do not count for this computer.

- **Three minutes at most,** because a slow computer can need one of them just to start a program for the first time. After each minute the script asks the gateway, and stops waiting if it already knows of a failure: some programs repeat an error in silence.
- **The script asks the gateway up to three times** whether it saw the request: at once, a second later and two seconds after that. A request is written into the journal a moment after its answer.
- **If a program fails, the script shows the best reason it has:** our refusal, if the program printed it, without the program's own words around it. Otherwise what the gateway knows of the last request, then the last complaint of the program, and if it said nothing, its exit code.

If nothing works, the script offers to put everything back. With `--yes` it does so without asking.

## What a program shows of a refusal

A refusal helps only if the person can read it. Codex and Claude Code hide the text of some statuses, so the gateway [answers them with others](requests.md). This is what people see after that:

| Refusal | Claude Code | Codex | omp and OpenCode |
|---|---|---|---|
| Somebody has to change something, such as `key_expired` | Our text | Our text | Our text |
| `body_too_large` | Its own words, with the advice to compact the conversation | Our text | Our text |
| It may pass by itself, such as `busy` | Tries ten more times without a word, then our text | Tries again, then our text | Our text at once, then more tries for minutes |
| `rate_limited`: the limit of a minute is used up | Waits as long as `retry-after` says and goes on | The same. If it gives up: `exceeded retry limit`, without our text | The same |

omp before 19 keeps no list of models. When the gateway refuses its secret, it only says that there is no such model.

## Undo

Undo restores old values, removes our entries, and deletes files that we created and that are empty now. Then it disconnects this computer. The key and its other computers keep working. If the gateway does not answer, the settings are back but the file with the secret stays, so that undo can be run again later. If the person names a program, only that one goes back, and the script tells the gateway that it is off.

`undo.sh` and `project.sh` only fetch `connect.sh` and run it with the word `undo` or `project`. So one script edits files, and it knows what it wrote.

## The project of a repository

| Program | How it names the project |
|---|---|
| Claude Code | `x-ix-project` in `ANTHROPIC_CUSTOM_HEADERS`, in the repository's own `settings.json` for Claude Code, beside other headers |
| omp | A command in `models.yml` reads it from that same file |
| OpenCode | A header in the repository's `opencode.json`, for `acme`, `anthropic` and `openai` alike: colleagues may have chosen different ways |
| Codex | No file. It sends the address of the repository, and the gateway knows which project that belongs to |

Codex looks for the repository in the background, so its first requests come without an address. Once a request has led to a project, later ones of the same conversation count for it even if they name none (`ix/src/desk/conversation.blood`).

## A script from the net

- **A download that breaks off does nothing.** `connect.sh` has only functions and one call on the last line. `connect.ps1` is a single block, which is not valid until it is whole.
- **The secret is never in the command, on the screen or in an argument.** Arguments are visible to every user of a computer, so `curl` reads the secret from its standard input.
- **What the gateway fills into the script cannot become a command.** A code that does not look like one is replaced by a fixed word, and the name of the installation loses quotes and control characters.
- **A request for the script is always answered with 200,** if need be with a script that only says what is wrong. With `curl -f`, any other status would show a bare number.
- **Ctrl-C is heard at any moment.** One shell works while another only waits and listens, because bash 5.2 can miss a signal in the middle of a `$(…)` or run in circles. Writing, once begun, is finished: the settings are the old ones or the new ones.
- **JSON is read by `node`, `bun`, `osascript` or `python3`,** the first that works. `python3` is last because on a Mac without developer tools it opens an installer window.

## Windows

`connect.ps1` runs in Windows PowerShell 5.1, which every Windows has, and in PowerShell 7. An address that ends in `.ps1` gets this script, any other gets `connect.sh`. If the gateway guessed the system from the client, the same command could behave differently in two places.

| Windows | What we do |
|---|---|
| The person may be in `cmd` | The line starts PowerShell itself |
| `irm … \| iex` may run in the person's own window | Names stay inside the block, and `exit` is called only where no person sits in front |
| Without a charset, PowerShell 5.1 takes a text for Latin-1 | The scripts are sent with `charset=utf-8` |
| `Get-Command` searches every module for an unknown name, which can take minutes | `where_is` walks `PATH` |
| `ConvertFrom-Json` does not say where a value stands in the text, mixes up names that differ in case, and in version 7 forgives comments | The script has a JSON reader of its own |
| Programs from npm are batch files, which take some signs for commands | Such arguments are refused |
| Codex leaves a `git` running that holds its output open | We wait for the program to end, and two seconds for its output |
| PowerShell hears Ctrl-C only between two steps | Waiting is cut into steps of 15 ms, and `finally` finishes the writing |
| Files have CRLF and a byte order mark | Both are kept |
| Files have no rights like 600 | `icacls` removes inherited rights and leaves access for this user only |
| Programs do not know the paths of Git Bash | `connect.sh` stops there and prints the line for PowerShell |

## Adding a program

1. Write `connect/programs/NAME.sh`, and `NAME.ps1` if it has functions. The gateway treats an unknown program like OpenCode: every format, ways of its own, one main model.
2. Add it to `KNOWN` in `ix/src/programs/programs.blood` only if it speaks a single format or lets people choose more than a way and a main model.
3. Give the console its title in `console/src/lib/words.ts`, and what it shows under **By hand** in `console/src/keys/pieces.ts`.
4. Play it in `tests/connect/tool.ts` the way it really reads its settings, and add the real one to `tests/clients/programs.ts` and `tests/clients/versions.ts`.

`tests/connect` runs the same cases through every shell it finds and through PowerShell, compares whole screens and files, connects and undoes random files, and presses Ctrl-C at random moments. `tests/clients` runs the real programs against a real gateway, in a sandbox without network. `SET=old` takes the older versions that many people still have. See [Testing](testing.md).
