---
title: По этому адресу ничего нет
description: Такого пути в шлюзе не существует
keywords: 404 not found base url адрес неверный путь v1 v1/v1
fix: Поправить базовый адрес в программе
---

# По этому адресу ничего нет

<!-- gen:status path_not_found -->

`path_not_found` · HTTP 404 · отказ Intersection, поставщик запроса не получил

<!-- /gen -->

Шлюз ответил, но путь никуда не ведёт. Почти всегда дело в базовом адресе: опечатка либо `/v1` пропущен или повторён дважды.

## Если вы пользуетесь ключом

Сравните адрес в программе с этим:

- Claude Code и SDK Anthropic: `https://ix.example.com`
- Codex и SDK OpenAI: `https://ix.example.com/v1`

Если адрес верный, значит, такой работы не делает поставщик, названный в нём или перед именем модели: например, он только сортирует документы, а его просят говорить. В ошибке перечислено, что он умеет.

Эти адреса для программ. Если открыть такой адрес в браузере, будет эта же ошибка.

Claude Code покажет здесь 403, а не 404. Мы шлём ему этот номер, потому что при 404 он заменил бы наш текст своим.

## Как это выглядит

<!-- gen:look path_not_found -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 403 Nothing is served at /anthropic/messages. Did you mean /anthropic/v1/messages? Details: https://ix.example.com/#requests/ixr_01JFX4?reason=path_not_found
```

**Codex**

```text
ERROR: Nothing is served at /anthropic/messages. Did you mean /anthropic/v1/messages? Details: https://ix.example.com/#requests/ixr_01JFX4?reason=path_not_found
```

**SDK**

SDK Anthropic бросает `NotFoundError`, SDK OpenAI: `NotFoundError`. Код `path_not_found` лежит в заголовке ответа `x-ix-reason`.

<!-- /tabs -->

<!-- /gen -->
