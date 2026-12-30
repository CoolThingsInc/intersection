---
title: This model is closed to the key
description: The key, its owner or the project may use only some models, and this is not one of them
keywords: 403 model not allowed restricted allowlist
fix: Use an allowed model or ask to have it opened
---

# This model is closed to the key

<!-- gen:status model_blocked -->

`model_blocked` · HTTP 403 · refused by Intersection, the provider never saw the request

<!-- /gen -->

The key works, but not with this model. The message begins with [whose rule closes it](provider_blocked.md): the key, a person, all members or a project. Then it lists what is open.

## If you use the key

Switch the model in your program, or ask an owner to open this one.

If you did not choose this model, the program did: Claude Code uses a small model for side jobs such as titles. Ask for that one to be opened too.

A request can also name a second model: a fallback, an adviser, one that draws. The message says which one is closed.

## If you run the gateway

Open the request by the link. It says whose rule it was. On that key, person or project, or for all members in [Settings, Members](https://ix.example.com/#settings/members), press **Change** next to Models. A name opens the model at every open provider, and `*` stands for any characters: `*haiku*`, `openai/*`. [How the list works](../keys.md#models)

If the message says that an account is closed, press **Change** next to Providers instead. The model is on the list, but only that account can serve it.

When you allow a large Claude model for people on Claude Code, allow a Haiku as well, or parts of the program will not work.

## What it looks like

<!-- gen:look model_blocked -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 403 Key Support bot cannot use anthropic/claude-opus-5-6. It can use anthropic/claude-haiku-*, openai/gpt-6.3-mini and 1 more. Allow it: https://ix.example.com/#requests/ixr_01JFX4?reason=model_blocked
```

**Codex**

```text
ERROR: Key Support bot cannot use anthropic/claude-opus-5-6. It can use anthropic/claude-haiku-*, openai/gpt-6.3-mini and 1 more. Allow it: https://ix.example.com/#requests/ixr_01JFX4?reason=model_blocked
```

**SDK**

Anthropic’s SDK throws `PermissionDeniedError`, OpenAI’s `PermissionDeniedError`. The code `model_blocked` is in the `x-ix-reason` header of the answer.

<!-- /tabs -->

<!-- /gen -->
