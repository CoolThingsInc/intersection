---
title: The provider has no free place
description: It is answering as many requests as its owner allows at once
keywords: 429 busy concurrency parallel requests at once queue full places
fix: Wait a second, the program does it by itself
---

# The provider has no free place

<!-- gen:status provider_busy -->

`provider_busy` · HTTP 429 · refused by Intersection, the provider never saw the request

<!-- /gen -->

An owner has said how many requests this provider may get at the same time. All places are taken, and no other provider has the model.

## If you use the key

Nothing is broken. The answer says to come back in a second, and Claude Code, Codex and the SDKs do that by themselves.

## If you run the gateway

The number is at the provider, under **Connection**, **Change**, **More**: [Requests at once](../providers.md#way). Raise it if the server can take more. Or put a second provider behind it with an [alias](../providers.md#alias): when the first is full, requests go there.

During an update two versions work side by side for a while, and each counts its own requests.

## What it looks like

<!-- gen:look provider_busy -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: Request rejected (429) · office-gpu is answering 4 requests already, as many as it may at once. Try again in a moment. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=provider_busy
```

**Codex**

```text
ERROR: exceeded retry limit, last status: 429 Too Many Requests, request id: ixr_01JFX4
```

**SDK**

Anthropic’s SDK throws `RateLimitError`, OpenAI’s `RateLimitError`. The code `provider_busy` is in the `x-ix-reason` header of the answer.

<!-- /tabs -->

<!-- /gen -->
