---
title: The provider went silent
description: No answer started within 15 minutes
keywords: 504 timeout gateway timeout 15 minutes slow silent
fix: Ask for a streamed answer, then try again
---

# The provider went silent

<!-- gen:status provider_timeout -->

`provider_timeout` · HTTP 504 · Intersection’s own message, because the provider gave no answer

<!-- /gen -->

The provider took the request and sent nothing for 15 minutes. Intersection stopped waiting. The request was not repeated, because the provider may have been working on it all that time and may charge for it.

## If you use the key

**Your own program** should ask for a streamed answer with `"stream": true`. The first bytes then arrive early, and a long answer does not look like silence.

**Claude Code and Codex** already stream. Try again. If it happens twice, use another model.

## If you run the gateway

Group the failures by model. If it is always the same one, the trouble is at the provider. For a model you run yourself, check whether requests are queueing in front of it.

## What it looks like

<!-- gen:look provider_timeout -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 504 anthropic did not answer within 15 minutes. The request was not repeated. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=provider_timeout. This is a server-side issue, usually temporary — try again in a moment. If it persists, check your inference gateway (ix.example.com).
```

**Codex**

```text
ERROR: unexpected status 504 Gateway Timeout: anthropic did not answer within 15 minutes. The request was not repeated. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=provider_timeout, url: https://ix.example.com/v1/responses, request id: ixr_01JFX4
```

**SDK**

Anthropic’s SDK throws `GatewayTimeoutError`, OpenAI’s `InternalServerError`. The code `provider_timeout` is in the `x-ix-reason` header of the answer.

<!-- /tabs -->

<!-- /gen -->
