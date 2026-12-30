---
title: Кончился лимит на эту минуту
description: Ключ, человек или проект израсходовал запросы или токены этой минуты
keywords: 429 rate limit слишком много запросов в минуту rpm tpm retry-after частота
fix: Обычно ничего, программа сама дождётся следующей минуты
---

# Кончился лимит на эту минуту

<!-- gen:status rate_limited -->

`rate_limited` · HTTP 429 · отказ Intersection, поставщик запроса не получил

<!-- /gen -->

За эту минуту ушли все разрешённые запросы или токены. В следующую минуту место появится снова. В тексте написано, чей это лимит, а в заголовке `retry-after` стоит, сколько секунд осталось.

## Если вы пользуетесь ключом

Обычно делать ничего не нужно. Claude Code, Codex, omp и OpenCode сами ждут следующей минуты и продолжают.

Если каждую новую минуту раньше занимают другие, программа в конце концов сдаётся. Codex сдаётся после шести отказов подряд и нашего текста не показывает. Он есть в [Requests](https://ix.example.com/#requests).

В своей программе подождите столько, сколько сказано в `retry-after`, и повторите запрос. Если так происходит постоянно, шлите меньше запросов сразу или попросите владельца поднять лимит.

Другой компьютер с тем же ключом не поможет: лимит у них общий.

## Если вы управляете шлюзом

Поднимите лимит или дайте каждой программе свой ключ, чтобы одна не тратила минуту другой. [Что считает лимит на минуту](../limits.md#minute).

## Как это выглядит

<!-- gen:look rate_limited -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: Request rejected (429) · Support bot used 60 of 60 requests this minute. It works again at 18:01 (UTC). Raise the limit: https://ix.example.com/#requests/ixr_01JFX4?reason=rate_limited
```

**Codex**

```text
ERROR: exceeded retry limit, last status: 429 Too Many Requests, request id: ixr_01JFX4
```

**SDK**

SDK Anthropic бросает `RateLimitError`, SDK OpenAI: `RateLimitError`. Код `rate_limited` лежит в заголовке ответа `x-ix-reason`.

<!-- /tabs -->

<!-- /gen -->
