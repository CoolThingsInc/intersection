---
title: The provider rejected the request
description: Something in the request does not suit the provider or the model
keywords: 400 404 422 invalid request context too long unsupported parameter
fix: Read the provider's answer and fix the request
---

# The provider rejected the request

<!-- gen:status provider_rejected -->

`provider_rejected` · HTTP 4xx · the provider’s answer, passed on unchanged

<!-- /gen -->

Your program got the provider's answer word for word. This code is not in it; you see it only in the console.

The provider read the request and found something wrong with it. Usually one of these:

- the conversation no longer fits the model;
- the model does not know a parameter the program sent;
- the provider has no model by that name;
- old messages in the conversation were changed;
- the account at the provider has no money left. The answer then speaks of credit or balance, often with the number 402.

The same request will get the same answer.

## If you use the key

1. Read the provider's answer. It usually names the parameter.
2. Update the program. New models often need a new version of it.
3. Start a new conversation. If that works, the history of the old one is damaged.

## If you run the gateway

The provider's answer is kept with the request. If that is not enough, turn on recording for the key, ask for the request again, and look at what was sent.

## What it looks like

<!-- gen:look provider_rejected -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 400 ‹the provider’s words›
```

**Codex**

```text
ERROR: {"error":{"message":"‹the provider’s words›","type":"invalid_request_error","param":null,"code":"‹the provider’s code›"}}
```

**SDK**

Anthropic’s SDK throws `BadRequestError`, OpenAI’s `BadRequestError`.

<!-- /tabs -->

<!-- /gen -->
