---
title: Intersection занят
description: Шлюз уже ведёт столько запросов, сколько может
keywords: 503 busy занят перегружен много запросов сразу 8192 журнал медленный диск
fix: Повторить через несколько секунд
---

# Intersection занят

<!-- gen:status busy -->

`busy` · HTTP 503 · отказ Intersection, поставщик запроса не получил

<!-- /gen -->

Intersection ведёт сразу до 8192 запросов, и память под большие запросы у него тоже не бесконечна. Чего не хватило, видно из текста:

- **«Too many requests are running at once».** Все ключи вместе.
- **«All keys of this person together already take up a quarter of the gateway».** Ваши собственные ключи. Человеку достаётся четверть запросов и четверть памяти, сколько бы ключей у него ни было, чтобы никто не вытеснил остальных.
- **«This key already takes up a quarter of the gateway».** Ключ проекта. У каждого такого ключа четверть своя.
- **«The disk cannot keep up with the journal».** Каждый запрос записывается, а диск не успевал. Запрос ждёт его до пяти секунд и только потом получает отказ.

## Если вы пользуетесь ключом

Повторите через несколько секунд. SDK и Claude Code сделают это сами. Если ваша программа шлёт сотни запросов сразу, шлите их пачками поменьше.

## Если вы управляете шлюзом

Если команда небольшая, скорее всего, застряла одна программа. Откройте [Keys](https://ix.example.com/#keys), найдите ключ, у которого больше всего текущих запросов, и [выключите его](../how-it-works.md#stop).

**На маленькой машине мест меньше:** одно на каждые 128 КБ памяти, которая дана контейнеру, так что для всех хватает 1 ГБ, и одно на каждые четыре файла, которые ему можно открыть. Если дело в файлах, об этом сказано в первых строках журнала шлюза.

**Если дело было в диске,** Overview и `ix doctor` скажут, когда это случилось. Перенесите данные на диск побыстрее. Сколько записей ждёт, показывает [метрика](../reference.md#metrics) `ix_store_queue`.

## Как это выглядит

<!-- gen:look busy -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 503 Too many requests are running at once. Try again in a moment. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=busy. This is a server-side issue, usually temporary — try again in a moment. If it persists, check your inference gateway (ix.example.com).
```

**Codex**

```text
ERROR: unexpected status 503 Service Unavailable: Too many requests are running at once. Try again in a moment. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=busy, url: https://ix.example.com/v1/responses, request id: ixr_01JFX4
```

**SDK**

SDK Anthropic бросает `ServiceUnavailableError`, SDK OpenAI: `InternalServerError`. Код `busy` лежит в заголовке ответа `x-ix-reason`.

<!-- /tabs -->

<!-- /gen -->
