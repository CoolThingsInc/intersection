---
title: Срок ключа вышел
description: Ключ выдали до определённой даты, и она прошла
keywords: 403 expired истёк срок ключ дата продлить
fix: Попросить продлить
---

# Срок ключа вышел

<!-- gen:status key_expired -->

`key_expired` · HTTP 403 · отказ Intersection, поставщик запроса не получил

<!-- /gen -->

Ключ выдали до определённой даты. Она названа в тексте.

## Если вы пользуетесь ключом

Попросите владельца продлить ключ. После этого программа заработает как раньше, подключаться заново не нужно.

## Если вы управляете шлюзом

Передвиньте дату или уберите её на странице ключа. Подрядчику или на пробу дата лучше, чем надежда не забыть выключить ключ.

## Как это выглядит

<!-- gen:look key_expired -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 403 Key Support bot expired Dec 30, 18:00 (UTC). Extend it: https://ix.example.com/#requests/ixr_01JFX4?reason=key_expired
```

**Codex**

```text
ERROR: Key Support bot expired Dec 30, 18:00 (UTC). Extend it: https://ix.example.com/#requests/ixr_01JFX4?reason=key_expired
```

**SDK**

SDK Anthropic бросает `PermissionDeniedError`, SDK OpenAI: `PermissionDeniedError`. Код `key_expired` лежит в заголовке ответа `x-ix-reason`.

<!-- /tabs -->

<!-- /gen -->
