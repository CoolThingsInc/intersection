---
title: The limit for this minute has run out
description: The key, the person or the project has used its requests or tokens for this minute
keywords: 429 rate limit too many requests per minute rpm tpm retry-after throttle
fix: Usually nothing, the program waits for the next minute by itself
---

# The limit for this minute has run out

<!-- gen:status rate_limited -->

`rate_limited` · HTTP 429 · refused by Intersection, the provider never saw the request

<!-- /gen -->

All the requests or tokens allowed for one minute are used. The next minute has room again. The message says whose limit it is, and the `retry-after` header says how many seconds are left.

## If you use the key

Usually there is nothing to do. Claude Code, Codex, omp and OpenCode wait for the next minute and go on by themselves.

If others use up every new minute first, a program gives up in the end. Codex does so after six refusals in a row and hides our message. It is in [Requests](https://ix.example.com/#requests).

In a program of your own, wait as long as `retry-after` says, then send the request again. If it happens all the time, send fewer requests at once or ask an owner to raise the limit.

Another computer with the same key will not help. The limit is shared.

## If you run the gateway

Raise the limit, or give each program a key of its own, so that one does not use up the minute of another. [What a limit for a minute counts](../limits.md#minute).

## What it looks like

<!-- gen:look rate_limited -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: Request rejected (429) · Support bot used 60 of 60 requests this minute. It works again at 18:01 (UTC). Raise the limit: https://ix.example.com/#requests/ixr_01JFX4?reason=rate_limited
```

**Codex**

```text
ERROR: exceeded retry limit, last status: 429 Too Many Requests, request id: ixr_01JFX4
```

**SDK**

Anthropic’s SDK throws `RateLimitError`, OpenAI’s `RateLimitError`. The code `rate_limited` is in the `x-ix-reason` header of the answer.

<!-- /tabs -->

<!-- /gen -->
