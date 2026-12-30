---
title: Проект закончился
description: У проекта была дата окончания, и она прошла
keywords: 403 expired истёк срок проект дата продлить пилот проба
fix: Попросить продлить проект
---

# Проект закончился

<!-- gen:status project_expired -->

`project_expired` · HTTP 403 · отказ Intersection, поставщик запроса не получил

<!-- /gen -->

Проекту поставили дату окончания. В этот день останавливаются его ключи и любой запрос, который считается за него. В тексте названы проект и дата.

## Если вы пользуетесь ключом

Попросите владельца продлить проект. После этого программа заработает как раньше, подключаться заново не нужно.

С личным ключом можно продолжить сразу: уберите проект из [`x-ix-project`](../connect.md#project).

## Если вы управляете шлюзом

Откройте проект и рядом с **Ends** выберите другой день или уберите его. Все ключи проекта сразу заработают. Если у ключа есть [своя дата](key_expired.md), она по-прежнему действует.

## Как это выглядит

<!-- gen:look project_expired -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 403 Project Support ended Dec 30, 18:00 (UTC), with all its keys. Extend it: https://ix.example.com/#requests/ixr_01JFX4?reason=project_expired
```

**Codex**

```text
ERROR: Project Support ended Dec 30, 18:00 (UTC), with all its keys. Extend it: https://ix.example.com/#requests/ixr_01JFX4?reason=project_expired
```

**SDK**

SDK Anthropic бросает `PermissionDeniedError`, SDK OpenAI: `PermissionDeniedError`. Код `project_expired` лежит в заголовке ответа `x-ix-reason`.

<!-- /tabs -->

<!-- /gen -->
