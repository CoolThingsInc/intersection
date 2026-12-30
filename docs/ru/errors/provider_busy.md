---
title: У поставщика нет свободных мест
description: Он уже отвечает на столько запросов, сколько разрешил владелец
keywords: 429 busy занят параллельные одновременные запросы очередь мест нет
fix: Подождать секунду, программа делает это сама
---

# У поставщика нет свободных мест

<!-- gen:status provider_busy -->

`provider_busy` · HTTP 429 · отказ Intersection, поставщик запроса не получил

<!-- /gen -->

Владелец указал, сколько запросов этот поставщик может получать одновременно. Все места заняты, а другого поставщика с этой моделью нет.

## Если вы пользуетесь ключом

Ничего не сломалось. В ответе сказано прийти через секунду, и Claude Code, Codex и SDK делают это сами.

## Если вы управляете шлюзом

Число стоит у поставщика, под **Connection**, **Change**, **More**: [Requests at once](../providers.md#way). Поднимите его, если сервер потянет больше. Или поставьте за ним второго поставщика через [псевдоним](../providers.md#alias): когда первый занят, запросы пойдут туда.

Во время обновления какое-то время работают две версии сразу, и каждая считает только свои запросы.

## Как это выглядит

<!-- gen:look provider_busy -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: Request rejected (429) · office-gpu is answering 4 requests already, as many as it may at once. Try again in a moment. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=provider_busy
```

**Codex**

```text
ERROR: exceeded retry limit, last status: 429 Too Many Requests, request id: ixr_01JFX4
```

**SDK**

SDK Anthropic бросает `RateLimitError`, SDK OpenAI: `RateLimitError`. Код `provider_busy` лежит в заголовке ответа `x-ix-reason`.

<!-- /tabs -->

<!-- /gen -->
