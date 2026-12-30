---
title: The provider speaks another format
description: The model does not read the format of your program, and a part of the request has no counterpart in its own
keywords: 400 format translate messages responses stop_sequences mcp container files incompatible
fix: Leave that part out or choose another model
---

# The provider speaks another format

<!-- gen:status format_unsupported -->

`format_unsupported` · HTTP 400 · refused by Intersection, the provider never saw the request

<!-- /gen -->

Claude Code writes in the format of Anthropic, and GPT reads the one of OpenAI. When nobody here serves the model in the format of your program, Intersection [translates](../providers.md#translation). A few things have no counterpart, `stop_sequences` for one. Without them the answer would be another one than you asked for, so the request is refused.

What can be left out without harm is left out: a web search that the model may use, for one. **Translated** in the window of the request says so.

## If you use the key

The message names the part. Take it out of the request, or ask a model that speaks your program's format.

## What it looks like

<!-- gen:look format_unsupported -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 400 openai speaks another format, which has nothing like stop_sequences. Leave it out, or choose another model. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=format_unsupported
```

**Codex**

```text
ERROR: openai speaks another format, which has nothing like stop_sequences. Leave it out, or choose another model. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=format_unsupported
```

**SDK**

Anthropic’s SDK throws `BadRequestError`, OpenAI’s `BadRequestError`. The code `format_unsupported` is in the `x-ix-reason` header of the answer.

<!-- /tabs -->

<!-- /gen -->
