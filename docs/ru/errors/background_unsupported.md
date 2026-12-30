---
title: Работа в фоне не поддерживается
description: Запрос просит поставщика продолжать после ответа, а забрать результат здесь нельзя
keywords: 400 background deferred фон отложенный async webhook batch пакет долго
fix: Убрать background и получать ответ по частям
---

# Работа в фоне не поддерживается

<!-- gen:status background_unsupported -->

`background_unsupported` · HTTP 400 · отказ Intersection, поставщик запроса не получил

<!-- /gen -->

С `"background": true` OpenAI отвечает сразу, работает дальше и хранит результат до второго запроса. У xAI так же действует `"deferred": true`. Второго запроса Intersection не обслуживает: вы заплатили бы за ответ, который никто не прочтёт, и ни один лимит не увидел бы, сколько он стоил.

## Если вы пользуетесь ключом

Уберите это поле из запроса. Если ответ занимает минуты, добавьте `"stream": true`: он придёт по мере того, как пишется, и соединение не замолчит.

Пакетные задания, дешёвые и на несколько часов, отправляйте поставщику напрямую.

## Как это выглядит

<!-- gen:look background_unsupported -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 400 This would go on at the provider after the answer, and its result cannot be fetched through Intersection. Send it without "background": true, streaming if it takes long. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=background_unsupported
```

**Codex**

```text
ERROR: This would go on at the provider after the answer, and its result cannot be fetched through Intersection. Send it without "background": true, streaming if it takes long. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=background_unsupported
```

**SDK**

SDK Anthropic бросает `BadRequestError`, SDK OpenAI: `BadRequestError`. Код `background_unsupported` лежит в заголовке ответа `x-ix-reason`.

<!-- /tabs -->

<!-- /gen -->
