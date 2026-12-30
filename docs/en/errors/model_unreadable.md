---
title: The model cannot be read
description: The gateway could not find out which model the request asks for
keywords: 400 invalid json model missing twice body malformed
fix: Correct the request body
---

# The model cannot be read

<!-- gen:status model_unreadable -->

`model_unreadable` · HTTP 400 · refused by Intersection, the provider never saw the request

<!-- /gen -->

The gateway reads the model name from the request to find the provider and check access. Here the name is missing, appears twice, or the body is not valid JSON.

## If you use the key

The message says which it is. Ready-made programs and SDKs do not send such requests, so look at the code that builds the body:

- `model` appears once, at the top level, and there is no `Model` next to it;
- its value is a string;
- the body is complete and sent as JSON.

## What it looks like

<!-- gen:look model_unreadable -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 400 This request cannot be checked: the body names a model twice. Fix it and send it again. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=model_unreadable
```

**Codex**

```text
ERROR: This request cannot be checked: the body names a model twice. Fix it and send it again. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=model_unreadable
```

**SDK**

Anthropic’s SDK throws `BadRequestError`, OpenAI’s `BadRequestError`. The code `model_unreadable` is in the `x-ix-reason` header of the answer.

<!-- /tabs -->

<!-- /gen -->
