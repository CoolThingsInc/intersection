---
title: The token limit has run out
description: The key, the person or the project has used all its tokens
keywords: 402 token limit tokens used hour quota cache
fix: Wait until it starts again, or have the limit raised
---

# The token limit has run out

<!-- gen:status token_limited -->

`token_limited` · HTTP 402 · refused by Intersection, the provider never saw the request

<!-- /gen -->

All the tokens allowed for this period are used. The message says whose limit it is and when it works again.

Tokens read from cache count too, so agents use up such a limit [in a handful of questions](../limits.md#tokens).

## If you use the key

1. Wait for the time in the message.
2. Start a new conversation. In an old one, every question sends all of it again.
3. Cannot wait? Send an owner the link from the message.

Another computer with the same key will not help. The limit is shared.

## If you run the gateway

Raise the limit, for good or until the count starts again. If the key is used by Claude Code or a similar agent, replace the token limit with [a money limit](../limits.md#tokens).

## What it looks like

<!-- gen:look token_limited -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 402 Support bot used 100,000 of 100,000 tokens this hour. It works again at 19:00 (UTC). Raise the limit: https://ix.example.com/#requests/ixr_01JFX4?reason=token_limited
```

**Codex**

```text
ERROR: Support bot used 100,000 of 100,000 tokens this hour. It works again at 19:00 (UTC). Raise the limit: https://ix.example.com/#requests/ixr_01JFX4?reason=token_limited
```

**SDK**

Anthropic’s SDK throws `PaymentRequiredError`, OpenAI’s `APIError` (TypeScript), `APIStatusError` (Python). The code `token_limited` is in the `x-ix-reason` header of the answer.

<!-- /tabs -->

<!-- /gen -->
