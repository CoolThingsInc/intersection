---
title: The answer was stopped here
description: Someone turned off the key or blocked its owner while the answer was running
keywords: stopped cut off key turned off blocked midstream
fix: Ask why it was stopped
---

# The answer was stopped here

<!-- gen:status stopped -->

`stopped` · the answer had started and broke off, so there is no HTTP status for it

<!-- /gen -->

While the model was answering, someone pressed **Stop** on this request, turned off the key, or blocked the person or project. Running answers are cut within a second. What the model had written by then is paid for.

## If you use the key

Send the request once more. If the key is off or its owner is blocked, the refusal says so, with a link. Then ask an owner. If only this one answer was stopped, the request passes.

## If you run the gateway

The request page says who pressed **Stop**. If it names nobody, the key was turned off or its owner blocked, and the [audit log](https://ix.example.com/#settings/audit) shows who did it. To stop new requests and let running answers finish, set the [limit](../limits.md) to one cent instead.

## What it looks like

<!-- gen:look stopped -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: Connection lost mid-response. The response above may be incomplete.
```

**Codex**

```text
ERROR: stream disconnected before completion: stream closed before response.completed
```

<!-- /tabs -->

<!-- /gen -->
