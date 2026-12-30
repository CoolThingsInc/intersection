---
title: WebSocket не поддерживается
description: Программа попробовала открыть WebSocket, а нужен обычный запрос
keywords: 426 websocket upgrade realtime wss codex голос
fix: Обычно ничего, программа перейдёт на HTTP сама
---

# WebSocket не поддерживается

<!-- gen:status websocket_not_supported -->

`websocket_not_supported` · HTTP 426 · отказ Intersection, поставщик запроса не получил

<!-- /gen -->

Шлюз принимает обычные запросы HTTP, в том числе с ответом по частям. WebSocket он не принимает.

## Если вы пользуетесь ключом

Codex сначала пробует WebSocket, получает этот ответ и продолжает по HTTP. Делать ничего не нужно. Чтобы не тратить попытку, подключите компьютер заново: в наших настройках WebSocket выключен.

Программам, которые умеют только WebSocket, например голосу через Realtime API, придётся ходить к поставщику напрямую.
