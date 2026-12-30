---
title: Кончился лимит токенов
description: Ключ, человек или проект израсходовал все свои токены
keywords: 402 token limit токены лимит час квота кэш
fix: Подождать нового счёта или попросить поднять лимит
---

# Кончился лимит токенов

<!-- gen:status token_limited -->

`token_limited` · HTTP 402 · отказ Intersection, поставщик запроса не получил

<!-- /gen -->

За этот срок ушли все разрешённые токены. В тексте написано, чей это лимит и когда всё снова заработает.

Токены из кэша тоже считаются, поэтому у агентов такой лимит кончается [за несколько вопросов](../limits.md#tokens).

## Если вы пользуетесь ключом

1. Дождитесь времени, которое названо в тексте.
2. Начните новый разговор. В старом каждый вопрос заново отправляет всю переписку.
3. Ждать нельзя? Пришлите владельцу ссылку из текста.

Другой компьютер с тем же ключом не поможет: лимит у них общий.

## Если вы управляете шлюзом

Поднимите лимит, насовсем или до начала нового счёта. Если ключом пользуется Claude Code или похожий агент, замените лимит токенов [лимитом в деньгах](../limits.md#tokens).

## Как это выглядит

<!-- gen:look token_limited -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 402 Support bot used 100,000 of 100,000 tokens this hour. It works again at 19:00 (UTC). Raise the limit: https://ix.example.com/#requests/ixr_01JFX4?reason=token_limited
```

**Codex**

```text
ERROR: Support bot used 100,000 of 100,000 tokens this hour. It works again at 19:00 (UTC). Raise the limit: https://ix.example.com/#requests/ixr_01JFX4?reason=token_limited
```

**SDK**

SDK Anthropic бросает `PaymentRequiredError`, SDK OpenAI: `APIError` (TypeScript), `APIStatusError` (Python). Код `token_limited` лежит в заголовке ответа `x-ix-reason`.

<!-- /tabs -->

<!-- /gen -->
