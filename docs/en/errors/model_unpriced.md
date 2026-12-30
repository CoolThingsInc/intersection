---
title: The model has no price
description: The key has a money limit, and nobody knows what this model costs
keywords: 403 price unknown new model unpriced cost
fix: Set a price for the model
---

# The model has no price

<!-- gen:status model_unpriced -->

`model_unpriced` · HTTP 403 · refused by Intersection, the provider never saw the request

<!-- /gen -->

A money limit cannot be checked without a price. Rather than count the model as free, the gateway stops the request.

## If you use the key

Use another model for now and send an owner the link from the message. This is common in the first days after a model comes out.

## If you run the gateway

Open the link and set the price, or choose **Same as another** and a model that costs the same. If you run the model yourself, [mark its provider as free](../providers.md#prices).

The next request will pass. Requests made before the price was set keep an unknown cost.

## What it looks like

<!-- gen:look model_unpriced -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 403 anthropic/claude-opus-5-6 has no price yet, and Support bot has a money limit. Set a price: https://ix.example.com/#requests/ixr_01JFX4?reason=model_unpriced
```

**Codex**

```text
ERROR: anthropic/claude-opus-5-6 has no price yet, and Support bot has a money limit. Set a price: https://ix.example.com/#requests/ixr_01JFX4?reason=model_unpriced
```

**SDK**

Anthropic’s SDK throws `PermissionDeniedError`, OpenAI’s `PermissionDeniedError`. The code `model_unpriced` is in the `x-ix-reason` header of the answer.

<!-- /tabs -->

<!-- /gen -->
