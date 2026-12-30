---
title: The key has expired
description: The key had an end date and it has passed
keywords: 403 expired key date extend end
fix: Ask to have it extended
---

# The key has expired

<!-- gen:status key_expired -->

`key_expired` · HTTP 403 · refused by Intersection, the provider never saw the request

<!-- /gen -->

The key was issued until a certain date. The message says which.

## If you use the key

Ask an owner to extend it. After that the program works as before, with no need to connect again.

## If you run the gateway

Move the date or remove it on the key page. For a contractor or a trial, a date is better than remembering to turn the key off.

## What it looks like

<!-- gen:look key_expired -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 403 Key Support bot expired Dec 30, 18:00 (UTC). Extend it: https://ix.example.com/#requests/ixr_01JFX4?reason=key_expired
```

**Codex**

```text
ERROR: Key Support bot expired Dec 30, 18:00 (UTC). Extend it: https://ix.example.com/#requests/ixr_01JFX4?reason=key_expired
```

**SDK**

Anthropic’s SDK throws `PermissionDeniedError`, OpenAI’s `PermissionDeniedError`. The code `key_expired` is in the `x-ix-reason` header of the answer.

<!-- /tabs -->

<!-- /gen -->
