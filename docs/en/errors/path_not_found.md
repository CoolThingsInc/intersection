---
title: There is nothing at this address
description: The path in the request does not exist here
keywords: 404 not found base url wrong path v1 v1/v1
fix: Correct the base address in the program
---

# There is nothing at this address

<!-- gen:status path_not_found -->

`path_not_found` · HTTP 404 · refused by Intersection, the provider never saw the request

<!-- /gen -->

The gateway answered, but the path leads nowhere. The base address is almost always the cause: a typo, or `/v1` that is missing or doubled.

## If you use the key

Compare the address in your program with this one:

- Claude Code and the Anthropic SDK: `https://ix.example.com`
- Codex and the OpenAI SDK: `https://ix.example.com/v1`

If the address is right, the provider named in it, or in front of the model, does not do this kind of work: it only sorts documents, for example, and was asked to speak. The error lists what it does.

These addresses are for programs. If you open one in a browser, you get this error too.

Claude Code shows 403 here instead of 404. We send it that number because at a 404 it would replace our text with its own.

## What it looks like

<!-- gen:look path_not_found -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 403 Nothing is served at /anthropic/messages. Did you mean /anthropic/v1/messages? Details: https://ix.example.com/#requests/ixr_01JFX4?reason=path_not_found
```

**Codex**

```text
ERROR: Nothing is served at /anthropic/messages. Did you mean /anthropic/v1/messages? Details: https://ix.example.com/#requests/ixr_01JFX4?reason=path_not_found
```

**SDK**

Anthropic’s SDK throws `NotFoundError`, OpenAI’s `NotFoundError`. The code `path_not_found` is in the `x-ix-reason` header of the answer.

<!-- /tabs -->

<!-- /gen -->
