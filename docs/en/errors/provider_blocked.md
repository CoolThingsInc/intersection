---
title: This provider is closed to the key
description: The key, its owner or the project may use only some providers, and this is not one of them
keywords: 403 provider not allowed restricted access
fix: Use an allowed provider or ask to have it opened
---

# This provider is closed to the key

<!-- gen:status provider_blocked -->

`provider_blocked` · HTTP 403 · refused by Intersection, the provider never saw the request

<!-- /gen -->

The key works, but not with this provider. The message begins with whose rule closes it, and lists what is open:

| It begins with | Who is restricted |
|---|---|
| `Key Support bot` | This key |
| `Alice` | Alice, with all her keys |
| `Members` | Everybody with the role member or viewer who has no rule of their own |
| `Project Support` | Everything that counts towards this project |

If it speaks of an account, the provider itself is open, but not the account that could have answered. A rule that names single accounts stays closed to all others, even after the ones it names are turned off or deleted.

## If you use the key

Pick a model from an allowed provider, or ask an owner to open this one. Send them the link from the message.

## If you run the gateway

Open the request by the link. It says whose rule it was. Then press **Change** next to Providers on that key, person or project, or for all members in [Settings, Members](https://ix.example.com/#settings/members).

All rules hold at once. So after you have opened the provider in one place, another one can still close it, and the next message names that one. [How they work together](../keys.md#rules)

A provider that you have only now added is closed to everyone who has a list.

## What it looks like

<!-- gen:look provider_blocked -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 403 Key Support bot cannot use anthropic. It can use openai. Allow it: https://ix.example.com/#requests/ixr_01JFX4?reason=provider_blocked
```

**Codex**

```text
ERROR: Key Support bot cannot use anthropic. It can use openai. Allow it: https://ix.example.com/#requests/ixr_01JFX4?reason=provider_blocked
```

**SDK**

Anthropic’s SDK throws `PermissionDeniedError`, OpenAI’s `PermissionDeniedError`. The code `provider_blocked` is in the `x-ix-reason` header of the answer.

<!-- /tabs -->

<!-- /gen -->
