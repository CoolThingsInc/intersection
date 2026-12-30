---
title: Модель закрыта для этого ключа
description: Ключу, его хозяину или проекту открыты не все модели, и этой среди них нет
keywords: 403 модель model запрещена не разрешена список
fix: Взять разрешённую модель или попросить открыть
---

# Модель закрыта для этого ключа

<!-- gen:status model_blocked -->

`model_blocked` · HTTP 403 · отказ Intersection, поставщик запроса не получил

<!-- /gen -->

Ключ работает, но не с этой моделью. Текст начинается с того, [чьё правило её закрыло](provider_blocked.md): ключа, человека, всех участников или проекта. Дальше перечислено открытое.

## Если вы пользуетесь ключом

Переключите модель в программе или попросите владельца открыть эту.

Если вы её не выбирали, её выбрала программа: Claude Code берёт маленькую модель для мелких дел, например для заголовков. Попросите открыть и её.

Запрос может назвать и вторую модель: запасную, советника, ту, что рисует. Какая из них закрыта, сказано в тексте.

## Если вы управляете шлюзом

Откройте запрос по ссылке: там сказано, чьё это правило. У этого ключа, человека или проекта, а для всех участников в [Settings, Members](https://ix.example.com/#settings/members), нажмите **Change** рядом с Models. Имя открывает модель у всех открытых поставщиков, а `*` заменяет любые символы: `*haiku*`, `openai/*`. [Как работает список](../keys.md#models)

Если в тексте сказано, что закрыт аккаунт, нажмите **Change** рядом с Providers. Модель в списке есть, но обслуживает её только этот аккаунт.

Когда открываете большую модель Claude для работы в Claude Code, откройте и Haiku, иначе часть программы не заработает.

## Как это выглядит

<!-- gen:look model_blocked -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 403 Key Support bot cannot use anthropic/claude-opus-5-6. It can use anthropic/claude-haiku-*, openai/gpt-6.3-mini and 1 more. Allow it: https://ix.example.com/#requests/ixr_01JFX4?reason=model_blocked
```

**Codex**

```text
ERROR: Key Support bot cannot use anthropic/claude-opus-5-6. It can use anthropic/claude-haiku-*, openai/gpt-6.3-mini and 1 more. Allow it: https://ix.example.com/#requests/ixr_01JFX4?reason=model_blocked
```

**SDK**

SDK Anthropic бросает `PermissionDeniedError`, SDK OpenAI: `PermissionDeniedError`. Код `model_blocked` лежит в заголовке ответа `x-ix-reason`.

<!-- /tabs -->

<!-- /gen -->
