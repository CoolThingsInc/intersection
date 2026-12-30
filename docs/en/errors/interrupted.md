---
title: Intersection stopped during the answer
description: The gateway itself went down while the answer was running
keywords: interrupted restart crash gateway server reboot lost connection
fix: Send the request again
---

# Intersection stopped during the answer

<!-- gen:status interrupted -->

`interrupted` · the answer had started and broke off, so there is no HTTP status for it

<!-- /gen -->

The answer broke off here, not at the provider: Intersection crashed, or the server restarted. The gateway starts again by itself within a second. The cost of such a request is unknown and is shown that way. The provider may still have charged for it.

## If you use the key

Send the request again. In Claude Code, `continue` is enough.

## If you run the gateway

If you were upgrading at that moment, that is the cause: [let running answers finish](../upgrade.md). If not, look in the logs of the container or service for a crash or a lack of memory shortly before.

## What it looks like

<!-- gen:look interrupted -->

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
