---
title: Модель не прочитать
description: Шлюз не понял, какую модель просят
keywords: 400 invalid json модель model дважды тело запрос
fix: Исправить тело запроса
---

# Модель не прочитать

<!-- gen:status model_unreadable -->

`model_unreadable` · HTTP 400 · отказ Intersection, поставщик запроса не получил

<!-- /gen -->

Шлюз читает имя модели из запроса, чтобы найти поставщика и проверить доступ. Здесь имени нет, оно названо дважды или тело — не настоящий JSON.

## Если вы пользуетесь ключом

Что именно не так, написано в тексте. Готовые программы и SDK таких запросов не шлют, так что смотрите код, который собирает тело:

- `model` есть один раз, на верхнем уровне, и рядом нет `Model`;
- его значение — строка;
- тело дошло целиком и отправлено как JSON.

## Как это выглядит

<!-- gen:look model_unreadable -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 400 This request cannot be checked: the body names a model twice. Fix it and send it again. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=model_unreadable
```

**Codex**

```text
ERROR: This request cannot be checked: the body names a model twice. Fix it and send it again. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=model_unreadable
```

**SDK**

SDK Anthropic бросает `BadRequestError`, SDK OpenAI: `BadRequestError`. Код `model_unreadable` лежит в заголовке ответа `x-ix-reason`.

<!-- /tabs -->

<!-- /gen -->
