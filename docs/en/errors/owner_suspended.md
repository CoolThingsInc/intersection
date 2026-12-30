---
title: The person has lost access
description: The owner of the key can no longer sign in, so the key is off too
keywords: 403 suspended person left deactivated sso scim
fix: Restore the person, or give the program a key of its own
---

# The person has lost access

<!-- gen:status owner_suspended -->

`owner_suspended` · HTTP 403 · refused by Intersection, the provider never saw the request

<!-- /gen -->

A personal key works as long as its owner does. This person was suspended here or in your sign-in provider.

## If you use the key

If this is your account, ask an owner to restore access. If a program ran on a key of someone who has left, it needs a key that belongs to its project.

## If you run the gateway

Restore the person where they were suspended: on the People page, or in your sign-in provider if it manages people here.

If a person left and a service went down, that service was using a personal key. [Make a project key](../keys.md) for it, so the next goodbye does not stop anything.

## What it looks like

<!-- gen:look owner_suspended -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 403 Alice is suspended, so key Alice's laptop does not work. Restore access: https://ix.example.com/#requests/ixr_01JFX4?reason=owner_suspended
```

**Codex**

```text
ERROR: Alice is suspended, so key Alice's laptop does not work. Restore access: https://ix.example.com/#requests/ixr_01JFX4?reason=owner_suspended
```

**SDK**

Anthropic’s SDK throws `PermissionDeniedError`, OpenAI’s `PermissionDeniedError`. The code `owner_suspended` is in the `x-ix-reason` header of the answer.

<!-- /tabs -->

<!-- /gen -->
