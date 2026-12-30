---
title: WebSocket is not supported
description: The program tried to open a WebSocket; send an ordinary request
keywords: 426 websocket upgrade realtime wss codex
fix: Usually nothing, the program falls back by itself
---

# WebSocket is not supported

<!-- gen:status websocket_not_supported -->

`websocket_not_supported` · HTTP 426 · refused by Intersection, the provider never saw the request

<!-- /gen -->

The gateway serves ordinary HTTP requests, including streamed answers. It does not serve WebSocket.

## If you use the key

Codex tries WebSocket first, gets this answer and goes on over HTTP. You do not need to do anything. To save the attempt, connect the computer again: the settings we write turn WebSocket off.

Programs that work only over WebSocket, such as voice through the Realtime API, have to go to the provider directly.
