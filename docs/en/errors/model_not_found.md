---
title: No provider has this model
description: Nothing here serves a model by that name
keywords: 404 model not found unknown name typo alias
fix: Correct the name, or have the provider added
---

# No provider has this model

<!-- gen:status model_not_found -->

`model_not_found` · HTTP 404 · refused by Intersection, the provider never saw the request

<!-- /gen -->

The message says which of two things happened:

- **"No provider here serves …".** None of the providers set up here has this model. It is a typo, an alias that was deleted, or a model of a provider nobody has added. If a name here is much like it, the message suggests it. [A date, capitals, a dot or a dash](../providers.md#names) make no difference.
- **"… has no account here that may use …".** The provider is set up here, but its accounts are open only for other models.

## If you use the key

1. Compare the name with the list. This prints everything your key can use:

```sh
curl -fsS https://ix.example.com/v1/models -H "Authorization: Bearer sk-ix-…"
```

2. If the message says that no account may use the model, ask an owner to allow it, or take another one from the list.

Claude Code shows 403 here instead of 404. We send it that number because at a 404 it would replace our text with its own.

## If you run the gateway

If no account may use the model, open the provider and press **Change** in the menu of an account. Add the model to [its list](../recipes/accounts.md#models).

If the model came out today, it may not be in the list yet: Intersection fetches the lists every six hours. Until then, a request that names the provider in the address gets through: `https://ix.example.com/openai/v1`.

If people keep asking for a name that has gone, create [an alias](../providers.md#alias) with that name.

## What it looks like

<!-- gen:look model_not_found -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 403 No provider here serves claude-opus-56. Did you mean anthropic/claude-opus-5-6? Details: https://ix.example.com/#requests/ixr_01JFX4?reason=model_not_found
```

**Codex**

```text
ERROR: No provider here serves claude-opus-56. Did you mean anthropic/claude-opus-5-6? Details: https://ix.example.com/#requests/ixr_01JFX4?reason=model_not_found
```

**SDK**

Anthropic’s SDK throws `NotFoundError`, OpenAI’s `NotFoundError`. The code `model_not_found` is in the `x-ix-reason` header of the answer.

<!-- /tabs -->

<!-- /gen -->
