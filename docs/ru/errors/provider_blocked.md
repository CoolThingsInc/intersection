---
title: Поставщик закрыт для этого ключа
description: Ключу, его хозяину или проекту открыты не все поставщики, и этого среди них нет
keywords: 403 поставщик provider запрещён не разрешён доступ
fix: Взять разрешённого поставщика или попросить открыть
---

# Поставщик закрыт для этого ключа

<!-- gen:status provider_blocked -->

`provider_blocked` · HTTP 403 · отказ Intersection, поставщик запроса не получил

<!-- /gen -->

Ключ работает, но не с этим поставщиком. Текст начинается с того, чьё правило его закрыло, и перечисляет открытое:

| Начинается с | Кто ограничен |
|---|---|
| `Key Support bot` | Этот ключ |
| `Alice` | Алиса со всеми своими ключами |
| `Members` | Все с ролью Member или Viewer, у кого нет своего правила |
| `Project Support` | Всё, что считается за этот проект |

Если в тексте назван аккаунт, сам поставщик открыт, а закрыт аккаунт, который мог бы ответить. Правило, где названы отдельные аккаунты, остальные не открывает, даже когда названные выключены или удалены.

## Если вы пользуетесь ключом

Возьмите модель разрешённого поставщика или попросите владельца открыть этого. Пришлите ему ссылку из текста.

## Если вы управляете шлюзом

Откройте запрос по ссылке: там сказано, чьё это правило. Затем нажмите **Change** рядом с Providers у этого ключа, человека или проекта, а для всех участников — в [Settings, Members](https://ix.example.com/#settings/members).

Все правила действуют сразу. Поэтому, когда вы открыли поставщика в одном месте, его всё ещё может закрывать другое, и следующий отказ назовёт уже его. [Как они работают вместе](../keys.md#rules)

Поставщик, которого вы только что добавили, закрыт для всех, у кого есть список.

## Как это выглядит

<!-- gen:look provider_blocked -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 403 Key Support bot cannot use anthropic. It can use openai. Allow it: https://ix.example.com/#requests/ixr_01JFX4?reason=provider_blocked
```

**Codex**

```text
ERROR: Key Support bot cannot use anthropic. It can use openai. Allow it: https://ix.example.com/#requests/ixr_01JFX4?reason=provider_blocked
```

**SDK**

SDK Anthropic бросает `PermissionDeniedError`, SDK OpenAI: `PermissionDeniedError`. Код `provider_blocked` лежит в заголовке ответа `x-ix-reason`.

<!-- /tabs -->

<!-- /gen -->
