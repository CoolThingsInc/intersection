---
title: Поставщик замолчал
description: Ответ не начался за 15 минут
keywords: 504 timeout таймаут 15 минут долго молчит
fix: Просить ответ по частям, потом повторить
---

# Поставщик замолчал

<!-- gen:status provider_timeout -->

`provider_timeout` · HTTP 504 · сообщение Intersection, ответа поставщика нет

<!-- /gen -->

Поставщик принял запрос и 15 минут ничего не присылал. Intersection перестал ждать. Повторять запрос он не стал: поставщик мог всё это время работать и взять деньги.

## Если вы пользуетесь ключом

**Своей программе** нужно просить ответ по частям, с `"stream": true`. Тогда первые байты приходят рано, и долгий ответ не похож на молчание.

**Claude Code и Codex** так и делают. Повторите запрос. Если случилось дважды, возьмите другую модель.

## Если вы управляете шлюзом

Сгруппируйте сбои по моделям. Если модель всегда одна, дело в поставщике. Если она работает у вас, проверьте, не стоит ли перед ней очередь.

## Как это выглядит

<!-- gen:look provider_timeout -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 504 anthropic did not answer within 15 minutes. The request was not repeated. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=provider_timeout. This is a server-side issue, usually temporary — try again in a moment. If it persists, check your inference gateway (ix.example.com).
```

**Codex**

```text
ERROR: unexpected status 504 Gateway Timeout: anthropic did not answer within 15 minutes. The request was not repeated. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=provider_timeout, url: https://ix.example.com/v1/responses, request id: ixr_01JFX4
```

**SDK**

SDK Anthropic бросает `GatewayTimeoutError`, SDK OpenAI: `InternalServerError`. Код `provider_timeout` лежит в заголовке ответа `x-ix-reason`.

<!-- /tabs -->

<!-- /gen -->
