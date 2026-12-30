---
title: Background work is not supported
description: The request asks the provider to go on after its answer, and the result could not be fetched here
keywords: 400 background deferred async polling webhook batch responses long
fix: Send it without background and stream the answer
---

# Background work is not supported

<!-- gen:status background_unsupported -->

`background_unsupported` · HTTP 400 · refused by Intersection, the provider never saw the request

<!-- /gen -->

With `"background": true`, OpenAI answers at once, goes on working and keeps the result for a second call. `"deferred": true` does the same at xAI. Intersection does not serve that second call, so you would pay for an answer nobody can read, and no limit would see what it cost.

## If you use the key

Take the field out of the request. If the answer takes minutes, add `"stream": true`: it arrives while it is being written, and the connection does not fall silent.

Batch jobs, which are cheaper and take hours, have to go to the provider directly.

## What it looks like

<!-- gen:look background_unsupported -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 400 This would go on at the provider after the answer, and its result cannot be fetched through Intersection. Send it without "background": true, streaming if it takes long. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=background_unsupported
```

**Codex**

```text
ERROR: This would go on at the provider after the answer, and its result cannot be fetched through Intersection. Send it without "background": true, streaming if it takes long. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=background_unsupported
```

**SDK**

Anthropic’s SDK throws `BadRequestError`, OpenAI’s `BadRequestError`. The code `background_unsupported` is in the `x-ix-reason` header of the answer.

<!-- /tabs -->

<!-- /gen -->
