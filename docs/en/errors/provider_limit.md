---
title: The provider's limit has run out
description: The provider asks to wait; this is not a limit you set here
keywords: 429 529 rate limit too many requests usage limit retry-after overloaded subscription
fix: Wait, or use another provider
---

# The provider's limit has run out

<!-- gen:status provider_limit -->

`provider_limit` · HTTP 429 · the provider’s answer, passed on unchanged

<!-- /gen -->

Your program got the provider's answer word for word. This code is not in it; you see it only in the console.

The limit belongs to your account at the provider: too many requests a minute, an empty balance, or a subscription that has used up its hours. Raising a limit in Intersection changes nothing. If the provider has several accounts, all of them have run out.

## If you use the key

1. Wait. If the provider said for how long, it is in the `retry-after` header.
2. Use a model from another provider.
3. Run fewer things at once: subagents, background jobs.

Codex shows no error here. If the provider names a time, Codex silently waits for it, even half an hour. You can interrupt it.

## If you run the gateway

In [Usage](https://ix.example.com/#usage), group today by person and by project to see who used up the account. If it is one bot, set a [limit](../limits.md) on it.

If this happens every day, [add another account](../recipes/accounts.md) or ask the provider for a higher limit.

## What it looks like

<!-- gen:look provider_limit -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: Request rejected (429) · ‹the provider’s words›
```

**Codex**

```text
ERROR: exceeded retry limit, last status: 429 Too Many Requests, request id: ‹the provider’s request number›
```

**SDK**

Anthropic’s SDK throws `RateLimitError`, OpenAI’s `RateLimitError`.

<!-- /tabs -->

<!-- /gen -->
