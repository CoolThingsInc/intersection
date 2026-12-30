---
title: У модели нет цены
description: На ключе лимит в деньгах, а сколько стоит модель, неизвестно
keywords: 403 цена неизвестна новая модель unpriced стоимость
fix: Указать цену модели
---

# У модели нет цены

<!-- gen:status model_unpriced -->

`model_unpriced` · HTTP 403 · отказ Intersection, поставщик запроса не получил

<!-- /gen -->

Лимит в деньгах без цены не проверить. Шлюз не считает такую модель бесплатной, а останавливает запрос.

## Если вы пользуетесь ключом

Пока возьмите другую модель и пришлите владельцу ссылку из текста. Так часто бывает в первые дни после выхода модели.

## Если вы управляете шлюзом

Откройте ссылку и укажите цену или выберите **Same as another** и модель с такой же ценой. Если модель запускаете вы сами, [отметьте её поставщика бесплатным](../providers.md#prices).

Следующий запрос пройдёт. У запросов, сделанных до этого, стоимость останется неизвестной.

## Как это выглядит

<!-- gen:look model_unpriced -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 403 anthropic/claude-opus-5-6 has no price yet, and Support bot has a money limit. Set a price: https://ix.example.com/#requests/ixr_01JFX4?reason=model_unpriced
```

**Codex**

```text
ERROR: anthropic/claude-opus-5-6 has no price yet, and Support bot has a money limit. Set a price: https://ix.example.com/#requests/ixr_01JFX4?reason=model_unpriced
```

**SDK**

SDK Anthropic бросает `PermissionDeniedError`, SDK OpenAI: `PermissionDeniedError`. Код `model_unpriced` лежит в заголовке ответа `x-ix-reason`.

<!-- /tabs -->

<!-- /gen -->
