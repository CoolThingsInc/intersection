---
title: Поставщик говорит на другом формате
description: Модель не читает формат вашей программы, а для части запроса в её формате ничего похожего нет
keywords: 400 формат перевод translate messages responses stop_sequences mcp container файлы несовместимо
fix: Убрать эту часть или взять другую модель
---

# Поставщик говорит на другом формате

<!-- gen:status format_unsupported -->

`format_unsupported` · HTTP 400 · отказ Intersection, поставщик запроса не получил

<!-- /gen -->

Claude Code пишет в формате Anthropic, а GPT читает формат OpenAI. Если модель в формате вашей программы здесь не обслуживает никто, Intersection [переводит](../providers.md#translation). Для немногого пары нет, например для `stop_sequences`. Без этого ответ был бы не тем, о котором вы просили, поэтому запрос получает отказ.

То, без чего можно обойтись, шлюз убирает сам, например поиск в интернете, который модель могла бы вызвать. Об этом скажет строка **Translated** в окне запроса.

## Если вы пользуетесь ключом

Сообщение называет эту часть. Уберите её из запроса или спросите модель, которая говорит на формате вашей программы.

## Как это выглядит

<!-- gen:look format_unsupported -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 400 openai speaks another format, which has nothing like stop_sequences. Leave it out, or choose another model. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=format_unsupported
```

**Codex**

```text
ERROR: openai speaks another format, which has nothing like stop_sequences. Leave it out, or choose another model. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=format_unsupported
```

**SDK**

SDK Anthropic бросает `BadRequestError`, SDK OpenAI: `BadRequestError`. Код `format_unsupported` лежит в заголовке ответа `x-ix-reason`.

<!-- /tabs -->

<!-- /gen -->
