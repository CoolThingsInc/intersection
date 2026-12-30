---
title: Человек или проект заблокирован
description: Все ключи этого хозяина остановлены сразу
keywords: 403 blocked заблокирован проект человек остановить все ключи
fix: Узнать причину и попросить разблокировать
---

# Человек или проект заблокирован

<!-- gen:status owner_blocked -->

`owner_blocked` · HTTP 403 · отказ Intersection, поставщик запроса не получил

<!-- /gen -->

Кто-то заблокировал человека или проект, к которому относится запрос. Все их ключи встали вместе. Кто заблокирован, написано в тексте.

## Если вы пользуетесь ключом

Если заблокирован проект, личный ключ работает в остальных. Иначе спросите владельца.

## Если вы управляете шлюзом

В [журнале действий](https://ix.example.com/#settings/audit) видно, кто заблокировал и когда. Почему, спросите у него. Прежде чем снимать блокировку, посмотрите последние запросы: если программа зациклилась, она продолжит с того же места.

## Как это выглядит

<!-- gen:look owner_blocked -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 403 Support is blocked with all its keys. Unblock it: https://ix.example.com/#requests/ixr_01JFX4?reason=owner_blocked
```

**Codex**

```text
ERROR: Support is blocked with all its keys. Unblock it: https://ix.example.com/#requests/ixr_01JFX4?reason=owner_blocked
```

**SDK**

SDK Anthropic бросает `PermissionDeniedError`, SDK OpenAI: `PermissionDeniedError`. Код `owner_blocked` лежит в заголовке ответа `x-ix-reason`.

<!-- /tabs -->

<!-- /gen -->
