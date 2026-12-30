---
title: В запросе нет ключа
description: Программа не прислала ключ, и шлюз не знает, кто спрашивает
keywords: 401 нет ключа missing api key unauthorized пустая переменная
fix: Подключить программу заново или задать ей ключ
---

# В запросе нет ключа

<!-- gen:status key_required -->

`key_required` · HTTP 401 · отказ Intersection, поставщик запроса не получил

<!-- /gen -->

Ключ ждут в `Authorization: Bearer`, `x-api-key`, `x-goog-api-key` или `api-key`. Ключа Intersection, который начинается с `sk-ix-`, ни в одном из них не было. Ключ самого поставщика не подходит.

## Если вы пользуетесь ключом

**Claude Code, Codex, omp или OpenCode.** [Подключите компьютер заново](../connect.md). Ключ вернётся туда, где его ищет каждая программа.

**Своя программа.** Скорее всего, переменная пуста там, где программа работает. Переменная из вашего терминала не попадает в службу, контейнер или задачу по расписанию.

## Как это выглядит

<!-- gen:look key_required -->

<!-- tabs:client -->

**Claude Code**

```text
Failed to authenticate. API Error: 401 This request has no key. Send one as Authorization: Bearer. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=key_required
```

**Codex**

```text
ERROR: This request has no key. Send one as Authorization: Bearer. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=key_required
```

**SDK**

SDK Anthropic бросает `AuthenticationError`, SDK OpenAI: `AuthenticationError`. Код `key_required` лежит в заголовке ответа `x-ix-reason`.

<!-- /tabs -->

<!-- /gen -->
