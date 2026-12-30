---
title: Поставщик не подключён
description: Поставщик здесь есть, но своего ключа у него нет
keywords: 503 поставщик ключ не настроен credentials not configured
fix: Взять другого поставщика, а владельцу добавить ключ
---

# Поставщик не подключён

<!-- gen:status provider_not_configured -->

`provider_not_configured` · HTTP 503 · отказ Intersection, поставщик запроса не получил

<!-- /gen -->

Intersection знает этого поставщика, но войти к нему нечем. Запрос никуда не ушёл.

## Если вы пользуетесь ключом

Возьмите модель другого поставщика и скажите владельцу. С вашим ключом всё в порядке.

## Если вы управляете шлюзом

Откройте [Providers](https://ix.example.com/#providers), выберите поставщика и посмотрите на его аккаунты.

- **Аккаунта нет.** Нажмите **Add account**.
- **Он выключен.** Включите.
- **Рядом написано «Needs its key again».** Кто-то сменил адрес поставщика, а от этого [сохранённые ключи стираются](../providers.md#add). Проверьте, что новый адрес верный, и нажмите **Enter key**.

Новый ключ проверяется до сохранения. Запросы пойдут сразу.

## Как это выглядит

<!-- gen:look provider_not_configured -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 503 anthropic has no account here that is turned on and has a key. Check its accounts: https://ix.example.com/#requests/ixr_01JFX4?reason=provider_not_configured. This is a server-side issue, usually temporary — try again in a moment. If it persists, check your inference gateway (ix.example.com).
```

**Codex**

```text
ERROR: unexpected status 503 Service Unavailable: anthropic has no account here that is turned on and has a key. Check its accounts: https://ix.example.com/#requests/ixr_01JFX4?reason=provider_not_configured, url: https://ix.example.com/v1/responses, request id: ixr_01JFX4
```

**SDK**

SDK Anthropic бросает `ServiceUnavailableError`, SDK OpenAI: `InternalServerError`. Код `provider_not_configured` лежит в заголовке ответа `x-ix-reason`.

<!-- /tabs -->

<!-- /gen -->
