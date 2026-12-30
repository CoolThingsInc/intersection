---
title: The money limit has run out
description: The key, the person or the project has spent all it was allowed
keywords: 402 budget exceeded money limit spent quota payment required
fix: Wait until it starts again, or have the limit raised
---

# The money limit has run out

<!-- gen:status budget_exceeded -->

`budget_exceeded` · HTTP 402 · refused by Intersection, the provider never saw the request

<!-- /gen -->

All the money allowed for this period has been spent. The message starts with whose limit it is and says when it works again.

The total can be over the limit, because [running answers are never cut](../limits.md#overshoot). Work through a subscription counts too, even though it adds nothing to the bill.

## If you use the key

1. **Urgent?** Send an owner the link from the message. Once the limit is raised, send the request again. Nothing needs to change in your settings.
2. **Not urgent?** Wait for the time in the message.

Does the message name models, as in “$20 of $20 on \*opus\*”? Then only they are used up, and another model works. Otherwise a cheaper one will not help: nothing passes until the count starts again.

## If you run the gateway

Before you raise it, look at the latest requests.

- **Ordinary work.** Raise the limit. For a one-off, [raise it only until the count starts again](../limits.md#raise).
- **A program in a loop.** Turn the key off and fix the program.

Raise the limit the message names. A bigger limit on the key does nothing if the project has run out.

## What it looks like

<!-- gen:look budget_exceeded -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 402 Support bot used $200 of $200 this month. It works again Jan 1, 00:00 (UTC). Raise the limit: https://ix.example.com/#requests/ixr_01JFX4?reason=budget_exceeded
```

**Codex**

```text
ERROR: Support bot used $200 of $200 this month. It works again Jan 1, 00:00 (UTC). Raise the limit: https://ix.example.com/#requests/ixr_01JFX4?reason=budget_exceeded
```

**SDK**

Anthropic’s SDK throws `PaymentRequiredError`, OpenAI’s `APIError` (TypeScript), `APIStatusError` (Python). The code `budget_exceeded` is in the `x-ix-reason` header of the answer.

<!-- /tabs -->

<!-- /gen -->
