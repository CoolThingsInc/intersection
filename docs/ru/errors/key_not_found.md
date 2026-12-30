---
title: Ключ неизвестен
description: Такого ключа нет или этот компьютер отключили
keywords: 401 invalid api key не найден отключён отозван неверный ключ
fix: Подключить компьютер заново
---

# Ключ неизвестен

<!-- gen:status key_not_found -->

`key_not_found` · HTTP 401 · отказ Intersection, поставщик запроса не получил

<!-- /gen -->

В тексте видны последние четыре знака присланного секрета. Рабочего ключа с таким концом нет: компьютер отключили, ключ удалили или секрет скопировали с ошибкой.

## Если вы пользуетесь ключом

1. Сравните четыре знака с секретом в программе. Если не совпали, программа берёт другой ключ.
2. Если совпали, [подключите компьютер заново](../connect.md) с новым кодом. Потерянный секрет восстановить нельзя.

## Если вы управляете шлюзом

Откройте [Keys](https://ix.example.com/#keys) и найдите ключ. Там перечислены его компьютеры. Какой отключили, когда и кто, видно в [журнале действий](https://ix.example.com/#settings/audit). Если ключ удалён, создайте новый.

## Как это выглядит

<!-- gen:look key_not_found -->

<!-- tabs:client -->

**Claude Code**

```text
Failed to authenticate. API Error: 401 The key ending in x7Qp does not exist or was disconnected. Connect again: https://ix.example.com/#requests/ixr_01JFX4?reason=key_not_found
```

**Codex**

```text
ERROR: The key ending in x7Qp does not exist or was disconnected. Connect again: https://ix.example.com/#requests/ixr_01JFX4?reason=key_not_found
```

**SDK**

SDK Anthropic бросает `AuthenticationError`, SDK OpenAI: `AuthenticationError`. Код `key_not_found` лежит в заголовке ответа `x-ix-reason`.

<!-- /tabs -->

<!-- /gen -->
