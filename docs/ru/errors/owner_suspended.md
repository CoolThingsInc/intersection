---
title: Человек лишён доступа
description: Хозяин ключа больше не может войти, поэтому и ключ не работает
keywords: 403 suspended человек уволен приостановлен sso scim
fix: Вернуть человеку доступ или дать программе свой ключ
---

# Человек лишён доступа

<!-- gen:status owner_suspended -->

`owner_suspended` · HTTP 403 · отказ Intersection, поставщик запроса не получил

<!-- /gen -->

Личный ключ работает, пока у хозяина есть доступ. Этого человека приостановили здесь или в вашей системе входа.

## Если вы пользуетесь ключом

Если это вы, попросите владельца вернуть доступ. Если программа работала на ключе ушедшего человека, ей нужен ключ, который принадлежит проекту.

## Если вы управляете шлюзом

Верните доступ там, где его забрали: на странице People или в системе входа, если людьми управляет она.

Если человек ушёл и вместе с ним упала служба, она работала на личном ключе. [Заведите ей ключ проекта](../keys.md), и следующий уход ничего не остановит.

## Как это выглядит

<!-- gen:look owner_suspended -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 403 Alice is suspended, so key Alice's laptop does not work. Restore access: https://ix.example.com/#requests/ixr_01JFX4?reason=owner_suspended
```

**Codex**

```text
ERROR: Alice is suspended, so key Alice's laptop does not work. Restore access: https://ix.example.com/#requests/ixr_01JFX4?reason=owner_suspended
```

**SDK**

SDK Anthropic бросает `PermissionDeniedError`, SDK OpenAI: `PermissionDeniedError`. Код `owner_suspended` лежит в заголовке ответа `x-ix-reason`.

<!-- /tabs -->

<!-- /gen -->
