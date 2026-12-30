---
title: The provider cannot be reached
description: There was no connection to the provider, or it closed without an answer
keywords: 502 bad gateway connection refused dns tls unreachable network
fix: Try again in a minute
---

# The provider cannot be reached

<!-- gen:status provider_unreachable -->

`provider_unreachable` · HTTP 502 · Intersection’s own message, because the provider gave no answer

<!-- /gen -->

Intersection could not connect to the provider, or the provider closed the connection without a word. If the provider has several accounts, the ones that could be tried safely were tried.

Most likely the model never saw the request. But if the connection closed after the request was sent, the provider may have worked on it and charged for it.

## If you use the key

Wait a minute and try again. If that fails, use another provider and tell an owner.

## If you run the gateway

See whether one provider is silent or all of them.

- **One you run yourself.** Check that it is up and that its address opens from the server, not only from your laptop.
- **One outside.** Look at its status page.
- **All of them.** The server has lost its way out: check its network, DNS and firewall.

## What it looks like

<!-- gen:look provider_unreachable -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 502 anthropic could not be reached: it refuses connections. Try again in a moment. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=provider_unreachable. This is a server-side issue, usually temporary — try again in a moment. If it persists, check your inference gateway (ix.example.com).
```

**Codex**

```text
ERROR: unexpected status 502 Bad Gateway: anthropic could not be reached: it refuses connections. Try again in a moment. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=provider_unreachable, url: https://ix.example.com/v1/responses, request id: ixr_01JFX4
```

**SDK**

Anthropic’s SDK throws `InternalServerError`, OpenAI’s `InternalServerError`. The code `provider_unreachable` is in the `x-ix-reason` header of the answer.

<!-- /tabs -->

<!-- /gen -->
