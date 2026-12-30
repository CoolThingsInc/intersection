---
title: The person or project is blocked
description: All keys of this owner have been stopped at once
keywords: 403 blocked project person stop all keys
fix: Ask why, then have it unblocked
---

# The person or project is blocked

<!-- gen:status owner_blocked -->

`owner_blocked` · HTTP 403 · refused by Intersection, the provider never saw the request

<!-- /gen -->

Someone blocked the person or the project the request belongs to. All of its keys stopped together. The message says who is blocked.

## If you use the key

If a project is blocked, your personal key still works for other projects. Otherwise, ask an owner.

## If you run the gateway

The [audit log](https://ix.example.com/#settings/audit) shows who blocked it and when. Ask them why. Before you unblock it, look at the latest requests: if a program was looping, it will start again where it stopped.

## What it looks like

<!-- gen:look owner_blocked -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 403 Support is blocked with all its keys. Unblock it: https://ix.example.com/#requests/ixr_01JFX4?reason=owner_blocked
```

**Codex**

```text
ERROR: Support is blocked with all its keys. Unblock it: https://ix.example.com/#requests/ixr_01JFX4?reason=owner_blocked
```

**SDK**

Anthropic’s SDK throws `PermissionDeniedError`, OpenAI’s `PermissionDeniedError`. The code `owner_blocked` is in the `x-ix-reason` header of the answer.

<!-- /tabs -->

<!-- /gen -->
