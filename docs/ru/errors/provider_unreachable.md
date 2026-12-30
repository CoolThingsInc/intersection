---
title: Поставщик недоступен
description: Соединиться с поставщиком не удалось, или он закрыл связь без ответа
keywords: 502 bad gateway соединение dns tls недоступен сеть не отвечает
fix: Повторить через минуту
---

# Поставщик недоступен

<!-- gen:status provider_unreachable -->

`provider_unreachable` · HTTP 502 · сообщение Intersection, ответа поставщика нет

<!-- /gen -->

Intersection не смог соединиться с поставщиком, или тот молча закрыл соединение. Если у поставщика несколько аккаунтов, те, которые можно было попробовать без риска, уже испробованы.

Скорее всего, модель запроса не видела. Но если связь закрылась после отправки, поставщик мог начать работу и взять за неё деньги.

## Если вы пользуетесь ключом

Подождите минуту и повторите. Не прошло — возьмите другого поставщика и скажите владельцу.

## Если вы управляете шлюзом

Посмотрите, молчит один поставщик или все.

- **Один, и он работает у вас.** Проверьте, что он запущен и что его адрес открывается с сервера, а не только с вашего ноутбука.
- **Один внешний.** Посмотрите его страницу состояния.
- **Все.** Сервер потерял выход наружу: проверьте сеть, DNS и файрвол.

## Как это выглядит

<!-- gen:look provider_unreachable -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 502 anthropic could not be reached: it refuses connections. Try again in a moment. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=provider_unreachable. This is a server-side issue, usually temporary — try again in a moment. If it persists, check your inference gateway (ix.example.com).
```

**Codex**

```text
ERROR: unexpected status 502 Bad Gateway: anthropic could not be reached: it refuses connections. Try again in a moment. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=provider_unreachable, url: https://ix.example.com/v1/responses, request id: ixr_01JFX4
```

**SDK**

SDK Anthropic бросает `InternalServerError`, SDK OpenAI: `InternalServerError`. Код `provider_unreachable` лежит в заголовке ответа `x-ix-reason`.

<!-- /tabs -->

<!-- /gen -->
