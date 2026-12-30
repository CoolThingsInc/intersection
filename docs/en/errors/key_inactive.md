---
title: The key is turned off
description: Someone turned this key off, or it was switched off after a leak
keywords: 403 disabled turned off inactive key paused
fix: Ask to have it turned on
---

# The key is turned off

<!-- gen:status key_inactive -->

`key_inactive` · HTTP 403 · refused by Intersection, the provider never saw the request

<!-- /gen -->

The key exists, but it is off on all computers. Its limits and history are intact.

## If you use the key

If the key is yours, turn it on yourself under [Keys](https://ix.example.com/#keys). If it is not, or if only admins manage keys at your company, ask an admin. Send the link from the message: it opens your request with the key next to it. Connecting again will not help.

In one case your own keys go off without anybody turning them off: you had a password here, and then your company connected its [directory](../people.md#scim). Turn on the keys you know.

## If you run the gateway

The [audit log](https://ix.example.com/#settings/audit) shows who turned it off and when. If the secret leaked, do not turn the key back on as it is. Disconnect the computer it leaked from first, then turn the key on and connect that computer again.

## What it looks like

<!-- gen:look key_inactive -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 403 Key Support bot is turned off. Turn it on: https://ix.example.com/#requests/ixr_01JFX4?reason=key_inactive
```

**Codex**

```text
ERROR: Key Support bot is turned off. Turn it on: https://ix.example.com/#requests/ixr_01JFX4?reason=key_inactive
```

**SDK**

Anthropic’s SDK throws `PermissionDeniedError`, OpenAI’s `PermissionDeniedError`. The code `key_inactive` is in the `x-ix-reason` header of the answer.

<!-- /tabs -->

<!-- /gen -->
