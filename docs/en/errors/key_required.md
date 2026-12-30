---
title: The request has no key
description: The program sent no key, so the gateway does not know who is asking
keywords: 401 no key missing api key unauthorized empty variable
fix: Connect the program again, or set its key
---

# The request has no key

<!-- gen:status key_required -->

`key_required` · HTTP 401 · refused by Intersection, the provider never saw the request

<!-- /gen -->

The key is expected in `Authorization: Bearer`, `x-api-key`, `x-goog-api-key` or `api-key`. None of them had a key of Intersection, which starts with `sk-ix-`. A key of the provider itself does not count.

## If you use the key

**Claude Code, Codex, omp or OpenCode.** [Connect the computer again](../connect.md). That puts the key back where each program looks for it.

**Your own program.** Its variable is probably empty where the program runs. A variable set in your terminal does not reach a service, a container or a scheduled job.

## What it looks like

<!-- gen:look key_required -->

<!-- tabs:client -->

**Claude Code**

```text
Failed to authenticate. API Error: 401 This request has no key. Send one as Authorization: Bearer. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=key_required
```

**Codex**

```text
ERROR: This request has no key. Send one as Authorization: Bearer. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=key_required
```

**SDK**

Anthropic’s SDK throws `AuthenticationError`, OpenAI’s `AuthenticationError`. The code `key_required` is in the `x-ix-reason` header of the answer.

<!-- /tabs -->

<!-- /gen -->
