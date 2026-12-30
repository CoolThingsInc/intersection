---
title: Такой модели нет ни у кого
description: Модель с таким именем здесь никто не обслуживает
keywords: 404 model not found модель не найдена неизвестное имя опечатка псевдоним
fix: Исправить имя или попросить добавить поставщика
---

# Такой модели нет ни у кого

<!-- gen:status model_not_found -->

`model_not_found` · HTTP 404 · отказ Intersection, поставщик запроса не получил

<!-- /gen -->

Что из двух случилось, сказано в тексте:

- **«No provider here serves …».** Этой модели нет ни у одного из подключённых здесь поставщиков. Это опечатка, удалённый псевдоним или модель поставщика, которого никто не добавил. Если здесь есть очень похожее имя, оно предложено в тексте. [Дата, большие буквы, точка или дефис](../providers.md#names) значения не имеют.
- **«… has no account here that may use …».** Поставщик подключён, но его аккаунтам открыты только другие модели.

## Если вы пользуетесь ключом

1. Сравните имя со списком. Эта команда печатает всё, что доступно вашему ключу:

```sh
curl -fsS https://ix.example.com/v1/models -H "Authorization: Bearer sk-ix-…"
```

2. Если в тексте сказано, что модель не открыта ни одному аккаунту, попросите владельца её открыть или возьмите другую из списка.

Claude Code покажет здесь 403, а не 404. Мы шлём ему этот номер, потому что при 404 он заменил бы наш текст своим.

## Если вы управляете шлюзом

Если модель не открыта ни одному аккаунту, откройте поставщика и нажмите **Change** в меню аккаунта. Добавьте модель в [его список](../recipes/accounts.md#models).

Если модель вышла сегодня, её может ещё не быть в списке: Intersection забирает списки раз в шесть часов. До этого проходит запрос, где поставщик назван в адресе: `https://ix.example.com/openai/v1`.

Если люди продолжают просить имя, которого больше нет, создайте [псевдоним](../providers.md#alias) с этим именем.

## Как это выглядит

<!-- gen:look model_not_found -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 403 No provider here serves claude-opus-56. Did you mean anthropic/claude-opus-5-6? Details: https://ix.example.com/#requests/ixr_01JFX4?reason=model_not_found
```

**Codex**

```text
ERROR: No provider here serves claude-opus-56. Did you mean anthropic/claude-opus-5-6? Details: https://ix.example.com/#requests/ixr_01JFX4?reason=model_not_found
```

**SDK**

SDK Anthropic бросает `NotFoundError`, SDK OpenAI: `NotFoundError`. Код `model_not_found` лежит в заголовке ответа `x-ix-reason`.

<!-- /tabs -->

<!-- /gen -->
