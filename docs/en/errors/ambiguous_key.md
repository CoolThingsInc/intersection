---
title: The request has two different keys
description: The program sent two keys at once, and the gateway will not guess
keywords: 401 two keys x-api-key authorization both anthropic_api_key
fix: Leave only one key
---

# The request has two different keys

<!-- gen:status ambiguous_key -->

`ambiguous_key` · HTTP 401 · refused by Intersection, the provider never saw the request

<!-- /gen -->

One key came in one header and a different one in another. They can belong to different people, so the gateway does not choose.

## If you use the key

Usually an old key is left in the environment. Look for it:

```sh
env | grep -E 'ANTHROPIC_(API_KEY|AUTH_TOKEN)|OPENAI_API_KEY'
```

Both are keys of Intersection and start with `sk-ix-`: a provider's key beside ours would do no harm. Keep the one you want, by its last four characters in [Keys](https://ix.example.com/#keys), and remove the other. Check `~/.zshrc` and `~/.bashrc` too, or it will be back in the next terminal.

## What it looks like

<!-- gen:look ambiguous_key -->

<!-- tabs:client -->

**Claude Code**

```text
Failed to authenticate. API Error: 401 This request carries two different keys. Send only one. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=ambiguous_key
```

**Codex**

```text
ERROR: This request carries two different keys. Send only one. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=ambiguous_key
```

**SDK**

Anthropic’s SDK throws `AuthenticationError`, OpenAI’s `AuthenticationError`. The code `ambiguous_key` is in the `x-ix-reason` header of the answer.

<!-- /tabs -->

<!-- /gen -->
