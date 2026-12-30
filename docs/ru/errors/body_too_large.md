---
title: Запрос слишком большой
description: Запрос больше 64 МБ
keywords: 413 too large размер картинки файлы 64 мб
fix: Послать меньше файлов или сжать их
---

# Запрос слишком большой

<!-- gen:status body_too_large -->

`body_too_large` · HTTP 413 · отказ Intersection, поставщик запроса не получил

<!-- /gen -->

Предел 64 МБ на весь запрос вместе с историей, картинками и файлами. У поставщиков свои пределы, и они часто ниже.

## Если вы пользуетесь ключом

**В агенте.** Начните новый разговор или сожмите этот. Claude Code не показывает наш текст при 413 и советует убрать файлы. Здесь это правильный совет.

**В своей программе.** Уменьшите картинки или загрузите файлы поставщику один раз и ссылайтесь на них.

## Как это выглядит

<!-- gen:look body_too_large -->

<!-- tabs:client -->

**Claude Code**

```text
Request too large (max 32MB). Accumulated images and attachments in the conversation pushed the request over the limit. Remove older images or compact the conversation.
```

**Codex**

```text
ERROR: This request is larger than 64 MB. Send a shorter history or fewer files. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=body_too_large
```

**SDK**

SDK Anthropic бросает `ContentTooLargeError`, SDK OpenAI: `APIError` (TypeScript), `APIStatusError` (Python). Код `body_too_large` лежит в заголовке ответа `x-ix-reason`.

<!-- /tabs -->

<!-- /gen -->
