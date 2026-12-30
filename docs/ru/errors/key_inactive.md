---
title: Ключ выключен
description: Ключ выключили вручную или после утечки
keywords: 403 disabled выключен отключён ключ пауза
fix: Попросить включить
---

# Ключ выключен

<!-- gen:status key_inactive -->

`key_inactive` · HTTP 403 · отказ Intersection, поставщик запроса не получил

<!-- /gen -->

Ключ есть, но выключен на всех компьютерах. Его лимиты и история целы.

## Если вы пользуетесь ключом

Свой ключ включите сами в разделе [Keys](https://ix.example.com/#keys). Если ключ не ваш или ключами в вашей компании распоряжаются только администраторы, попросите администратора и пришлите ссылку из текста: по ней откроется ваш запрос, а рядом ключ. Подключаться заново бесполезно.

Сами собой ваши ключи выключаются в одном случае: у вас здесь был пароль, а потом компания подключила [каталог](../people.md#scim). Включите те, которые узнаёте.

## Если вы управляете шлюзом

В [журнале действий](https://ix.example.com/#settings/audit) видно, кто и когда его выключил. Если секрет утёк, не включайте ключ как есть. Сначала отключите компьютер, с которого он утёк, потом включите ключ и подключите этот компьютер заново.

## Как это выглядит

<!-- gen:look key_inactive -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 403 Key Support bot is turned off. Turn it on: https://ix.example.com/#requests/ixr_01JFX4?reason=key_inactive
```

**Codex**

```text
ERROR: Key Support bot is turned off. Turn it on: https://ix.example.com/#requests/ixr_01JFX4?reason=key_inactive
```

**SDK**

SDK Anthropic бросает `PermissionDeniedError`, SDK OpenAI: `PermissionDeniedError`. Код `key_inactive` лежит в заголовке ответа `x-ix-reason`.

<!-- /tabs -->

<!-- /gen -->
