---
title: The program disconnected
description: The program closed the connection before the answer ended
keywords: client closed disconnected cancelled escape timeout 499
fix: Usually nothing
---

# The program disconnected

<!-- gen:status client_left -->

`client_left` · the program closed the connection

<!-- /gen -->

Someone pressed Esc, closed the window, or the program has a time limit of its own. Intersection told the provider to stop as well. What the model had already written is paid for.

## If you use the key

If you stopped it yourself, all is well.

If you did not, look for a time limit in your program or in a proxy in front of the gateway. A model can think for minutes before the first word, so allow at least 15 minutes, and ask for a streamed answer.

If your program got the number 408, its request [arrived too slowly](../backend.md#timeouts). The provider never saw it, and it cost nothing.

## If you run the gateway

If many programs break off after the same number of seconds, check the timeouts of the [proxy in front of Intersection](../proxy.md).

## What it looks like

<!-- gen:look client_left -->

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
