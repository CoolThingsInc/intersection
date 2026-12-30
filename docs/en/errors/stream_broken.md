---
title: The answer broke off at the provider
description: The provider closed the connection before the answer ended
keywords: stream disconnected connection lost incomplete answer cut off
fix: Send the request again
---

# The answer broke off at the provider

<!-- gen:status stream_broken -->

`stream_broken` · the answer had started and broke off, so there is no HTTP status for it

<!-- /gen -->

The model began to answer and the provider closed the connection too early. Your program has everything that arrived.

Intersection closed its side too, so that the program does not take a piece for the whole. Sending the request again means paying for it again.

## If you use the key

In Claude Code, write `continue`, and it goes on from what it has. In Codex, send the message again.

In your own program, check that the last event arrived: [Wait for the end of the answer](../backend.md#end).

## If you run the gateway

One break is chance. If there are many, look at how long the answers ran before they broke. The same time everywhere means something on the way limits the length of a connection. Different times mean trouble at the provider.

## What it looks like

<!-- gen:look stream_broken -->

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
