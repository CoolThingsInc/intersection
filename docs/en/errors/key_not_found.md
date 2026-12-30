---
title: The key is unknown
description: There is no such key, or this computer was disconnected
keywords: 401 invalid api key not found disconnected revoked wrong key
fix: Connect the computer again
---

# The key is unknown

<!-- gen:status key_not_found -->

`key_not_found` · HTTP 401 · refused by Intersection, the provider never saw the request

<!-- /gen -->

The message shows the last four characters of the secret that was sent. Nobody has a working key with that ending: the computer was disconnected, the key was deleted, or the secret was copied with a mistake.

## If you use the key

1. Compare the four characters with the secret in your program. If they differ, the program is using another key.
2. If they match, [connect the computer again](../connect.md) with a new code. A lost secret cannot be restored.

## If you run the gateway

Open [Keys](https://ix.example.com/#keys) and find the key. Its computers are listed there. The [audit log](https://ix.example.com/#settings/audit) shows which one was disconnected, when and by whom. If the key was deleted, make a new one.

## What it looks like

<!-- gen:look key_not_found -->

<!-- tabs:client -->

**Claude Code**

```text
Failed to authenticate. API Error: 401 The key ending in x7Qp does not exist or was disconnected. Connect again: https://ix.example.com/#requests/ixr_01JFX4?reason=key_not_found
```

**Codex**

```text
ERROR: The key ending in x7Qp does not exist or was disconnected. Connect again: https://ix.example.com/#requests/ixr_01JFX4?reason=key_not_found
```

**SDK**

Anthropic’s SDK throws `AuthenticationError`, OpenAI’s `AuthenticationError`. The code `key_not_found` is in the `x-ix-reason` header of the answer.

<!-- /tabs -->

<!-- /gen -->
