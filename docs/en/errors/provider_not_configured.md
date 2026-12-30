---
title: The provider is not set up
description: The provider exists here, but has no key of its own
keywords: 503 provider credentials missing not configured
fix: Use another provider; an owner has to add the key
---

# The provider is not set up

<!-- gen:status provider_not_configured -->

`provider_not_configured` · HTTP 503 · refused by Intersection, the provider never saw the request

<!-- /gen -->

Intersection knows this provider but has nothing to sign in to it with. The request went nowhere.

## If you use the key

Use a model from another provider and tell an owner. Nothing is wrong with your key.

## If you run the gateway

Open [Providers](https://ix.example.com/#providers), choose the provider and look at its accounts.

- **There is none.** Press **Add account**.
- **It is off.** Turn it on.
- **It says "Needs its key again".** Somebody has changed the provider's address, and that [erases the saved keys](../providers.md#add). Check that the new address is right, then press **Enter key**.

A new key is tried before it is saved. Requests pass at once.

## What it looks like

<!-- gen:look provider_not_configured -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 503 anthropic has no account here that is turned on and has a key. Check its accounts: https://ix.example.com/#requests/ixr_01JFX4?reason=provider_not_configured. This is a server-side issue, usually temporary — try again in a moment. If it persists, check your inference gateway (ix.example.com).
```

**Codex**

```text
ERROR: unexpected status 503 Service Unavailable: anthropic has no account here that is turned on and has a key. Check its accounts: https://ix.example.com/#requests/ixr_01JFX4?reason=provider_not_configured, url: https://ix.example.com/v1/responses, request id: ixr_01JFX4
```

**SDK**

Anthropic’s SDK throws `ServiceUnavailableError`, OpenAI’s `InternalServerError`. The code `provider_not_configured` is in the `x-ix-reason` header of the answer.

<!-- /tabs -->

<!-- /gen -->
