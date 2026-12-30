---
title: Connect Claude Code, Codex, omp or OpenCode
menu: Connect a program
description: One line in the terminal, or by hand
keywords: install setup configure claude code codex omp opencode settings.json config.toml models.yml project repository undo windows powershell cursor
---

# Connect Claude Code, Codex, omp or OpenCode

Open [Connect a computer](https://ix.example.com/#connect) in the console and choose your programs:

![The window that connects a computer: a switch for Claude Code, Codex, omp and OpenCode, and the line to copy](../screens/connect.webp)

Copy the line and paste it into the terminal of the computer you work on. It looks like this:

<!-- tabs:system -->

**macOS, Linux**

```sh
curl -fsS https://ix.example.com/connect/7KQ2M9XWPD4HTR8C | sh
```

**Windows**

```powershell
powershell -c "irm https://ix.example.com/connect/7KQ2M9XWPD4HTR8C.ps1 | iex"
```

<!-- /tabs -->

The script finds the programs you have and shows them in a list. Choose with the arrows and the space bar which of them go through Intersection. Nothing changes until you press Enter. Then it sends a test message through each program and tells you which ones work.

<!-- gen:output connect -->

```text
Intersection: key "Alice laptop"

Which programs should use it?

  [x] Claude Code 2.1.357   Goes through Intersection, not your Claude sign-in
  [x] Codex 0.165.0         Always goes through Intersection
      Not installed: omp and OpenCode

  Claude Code   works, 0.6 s
  Codex         works, 0.5 s

Connected. Restart the programs that are open.
Undo:  curl -fsS https://ix.example.com/connect/undo | sh
```

<!-- /gen -->

Restart any program that was open. The line works once and for 10 minutes. If you are late, copy a new one.

It runs on macOS, Linux and Windows 10 or newer. If your programs live inside WSL, run the Linux line there.

## Choose how {#how}

Three programs can be connected in two ways. The right arrow switches between them:

| Program | At first | After the right arrow |
|---|---|---|
| Codex | Always goes through Intersection | Only when you start it with `codex -p intersection` |
| omp, OpenCode | Your models are called `intersection/…` and stand next to the ones you already have | Your models take the place of `anthropic/…` and `openai/…` |

Which model a program starts with, you choose in the console, before you run the line or later. `d` shows every line that is going to change.

If your installation has a name of its own, such as Acme, the programs call it `acme`.

## Change your choice or add a program {#again}

You do not need a new line. Run the same command without the code:

<!-- tabs:system -->

**macOS, Linux**

```sh
curl -fsS https://ix.example.com/connect | sh
```

**Windows**

```powershell
powershell -c "irm https://ix.example.com/connect.ps1 | iex"
```

<!-- /tabs -->

The list opens with what is connected now. Tick a new program, or untick one you no longer want there: its settings go back to what they were. The command also repairs damaged settings and tests everything again. Start with it, too, when a program suddenly stops working.

## What changes on the computer {#changes}

| Program | File | What is added |
|---|---|---|
| Claude Code | `~/.claude/settings.json` | The address, the key and the models you chose |
| Codex | `~/.codex/config.toml`, or `intersection.config.toml` next to it when you ask for it each time | A provider called `intersection` |
| omp | `~/.omp/agent/models.yml`, and `config.yml` for the main model | A provider called `intersection`, or the addresses of `anthropic` and `openai` |
| OpenCode | `~/.config/opencode/opencode.json` | The same |

The key is in `~/.config/intersection/key`, and copies of your old files are next to it in `backup`. Only your own user can read them. On Windows, `~` is `C:\Users\NAME`.

Claude Code stops using your Claude sign-in. [Remote Control](https://code.claude.com/docs/en/remote-control) and [voice](https://code.claude.com/docs/en/voice-dictation) need that sign-in, so they stop working. Undo brings everything back.

## Undo {#undo}

<!-- tabs:system -->

**macOS, Linux**

```sh
curl -fsS https://ix.example.com/connect/undo | sh
```

**Windows**

```powershell
powershell -c "irm https://ix.example.com/connect/undo.ps1 | iex"
```

<!-- /tabs -->

The script removes only its own lines and puts the old values back. Whatever you changed in those files since then stays. This computer's key stops working.

To take off a single program, name it: `claude-code`, `codex`, `omp` or `opencode`. The others stay connected.

<!-- tabs:system -->

**macOS, Linux**

```sh
curl -fsS https://ix.example.com/connect/undo | sh -s -- omp
```

**Windows**

```powershell
powershell -c "& ([scriptblock]::Create((irm https://ix.example.com/connect/undo.ps1))) omp"
```

<!-- /tabs -->

## Record work for a project {#project}

Without a project, spending is recorded only for you. To have it recorded for a project too, run this in the repository, on a connected computer:

<!-- tabs:system -->

**macOS, Linux**

```sh
curl -fsS https://ix.example.com/connect/project/support | sh
```

**Windows**

```powershell
powershell -c "irm https://ix.example.com/connect/project/support.ps1 | iex"
```

<!-- /tabs -->

Put your project's short name in place of `support`, or copy the finished line from the project's page: **Repositories**, **Connect**. The repository needs a remote called `origin`. The script adds a file for Claude Code and omp and another for OpenCode. Commit them, and everyone's work in this repository is recorded for the project. Codex needs no file: it is recognised by the repository's address.

A repository belongs to one project. If it already has another one, only an owner or admin can move it.

A project key does not need this. It always belongs to its project.

## Connect by hand {#manual}

For programs the script does not know, and if you do not want to run a script. Get the key's secret in the console: [Keys](https://ix.example.com/#keys), the key, **Connect**, **API key**. On the tab **By hand** there are finished pieces for each program, with the way and the models you choose. The shortest ones are here.

<!-- tabs:client -->

**Claude Code**

If the file already exists, add only `env` to it.

```json title="~/.claude/settings.json" test="claude -p ping" expect="pong"
{
  "env": {
    "ANTHROPIC_BASE_URL": "https://ix.example.com",
    "ANTHROPIC_AUTH_TOKEN": "sk-ix-…"
  }
}
```

**Codex**

`model_provider` has to stand above the first line in square brackets.

```toml title="~/.codex/config.toml" test="INTERSECTION_KEY=sk-ix-… codex exec --skip-git-repo-check ping" expect="pong"
model_provider = "intersection"

[model_providers.intersection]
name = "Intersection"
base_url = "https://ix.example.com/v1"
env_key = "INTERSECTION_KEY"
wire_api = "responses"
```

Codex reads the secret from a variable. Add it to `~/.zshrc` or `~/.bashrc`:

```sh
export INTERSECTION_KEY="sk-ix-…"
```

**omp**

Every model your key may use appears as `intersection/…`. This needs omp 19.1 or newer.

```yaml title="~/.omp/agent/models.yml"
providers:
  intersection:
    baseUrl: https://ix.example.com/v1
    api: openai-responses
    apiKey: sk-ix-…
    discovery:
      type: proxy
```

**OpenCode**

Claude and GPT models go through Intersection under their usual names. For all the others, copy the piece from the console: OpenCode wants every model listed.

```json title="~/.config/opencode/opencode.json"
{
  "providers": {
    "anthropic": { "settings": { "baseURL": "https://ix.example.com/v1", "apiKey": "sk-ix-…" } },
    "openai": { "settings": { "baseURL": "https://ix.example.com/v1", "apiKey": "sk-ix-…" } }
  }
}
```

<!-- /tabs -->

In any other program, look for a setting called base URL. If the program speaks to Anthropic, enter `https://ix.example.com`. If it speaks to OpenAI, enter `https://ix.example.com/v1`.

By hand, the project is named in the `x-ix-project` header. For Claude Code that is a file in the repository:

```json title=".claude/settings.json"
{
  "env": {
    "ANTHROPIC_CUSTOM_HEADERS": "x-ix-project: support"
  }
}
```

<!-- only:installation -->

## Test a key {#check}

Enter the secret and press **Send**. The request is real: it costs less than a cent and is recorded for the key.

```http send
POST https://ix.example.com/v1/messages
Authorization: Bearer sk-ix-…
Content-Type: application/json
anthropic-version: 2023-06-01

{
  "model": "claude-haiku-5-5",
  "max_tokens": 300,
  "stream": true,
  "messages": [{ "role": "user", "content": "What is an LLM gateway for? Be brief." }]
}
```

<!-- /only -->

## It does not work {#trouble}

If you get an error, paste its whole text into the search on this site.

If the address does not open at all, the request never reached Intersection. Many installations open only through a company VPN. Check yours first.
