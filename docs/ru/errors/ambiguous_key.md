---
title: В запросе два разных ключа
description: Программа прислала сразу два ключа, а шлюз не угадывает
keywords: 401 два ключа x-api-key authorization оба anthropic_api_key
fix: Оставить один ключ
---

# В запросе два разных ключа

<!-- gen:status ambiguous_key -->

`ambiguous_key` · HTTP 401 · отказ Intersection, поставщик запроса не получил

<!-- /gen -->

В одном заголовке пришёл один ключ, в другом другой. Они могут принадлежать разным людям, поэтому шлюз не выбирает.

## Если вы пользуетесь ключом

Обычно в окружении остался старый ключ. Найдите его:

```sh
env | grep -E 'ANTHROPIC_(API_KEY|AUTH_TOKEN)|OPENAI_API_KEY'
```

Оба ключа — от Intersection и начинаются с `sk-ix-`: ключ поставщика рядом с нашим не помешал бы. Оставьте тот, который вам нужен, его узнают в [Keys](https://ix.example.com/#keys) по последним четырём знакам, а другой уберите. Загляните и в `~/.zshrc` с `~/.bashrc`, иначе он вернётся в следующем терминале.

## Как это выглядит

<!-- gen:look ambiguous_key -->

<!-- tabs:client -->

**Claude Code**

```text
Failed to authenticate. API Error: 401 This request carries two different keys. Send only one. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=ambiguous_key
```

**Codex**

```text
ERROR: This request carries two different keys. Send only one. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=ambiguous_key
```

**SDK**

SDK Anthropic бросает `AuthenticationError`, SDK OpenAI: `AuthenticationError`. Код `ambiguous_key` лежит в заголовке ответа `x-ix-reason`.

<!-- /tabs -->

<!-- /gen -->
