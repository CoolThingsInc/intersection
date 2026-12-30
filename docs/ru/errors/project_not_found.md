---
title: Проект не подходит
description: В заголовке назван проект, которого нет или который закрыт для ключа
keywords: 403 проект x-ix-project заголовок опечатка удалён закрыт
fix: Поправить короткое имя в x-ix-project
---

# Проект не подходит

<!-- gen:status project_not_found -->

`project_not_found` · HTTP 403 · отказ Intersection, поставщик запроса не получил

<!-- /gen -->

В заголовке `x-ix-project` назван проект, с которым шлюз работать не может. Причин четыре:

- опечатка в коротком имени;
- проект удалён;
- проект для вас закрыт;
- ключ принадлежит другому проекту. Ключ проекта работает только в своём.

## Если вы пользуетесь ключом

Поправьте короткое имя: оно написано на странице проекта и не меняется при переименовании. Или уберите заголовок, и расход запишется только на вас.

У Claude Code проект обычно задан в репозитории, в `.claude/settings.json`.

## Если вы управляете шлюзом

На странице запроса видно имя, которое прислали. Если оно верное, откройте проект этому человеку на странице проекта.

## Как это выглядит

<!-- gen:look project_not_found -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 403 Project "suport" does not exist or is closed to you (header x-ix-project). Fix the name or open it: https://ix.example.com/#requests/ixr_01JFX4?reason=project_not_found
```

**Codex**

```text
ERROR: Project "suport" does not exist or is closed to you (header x-ix-project). Fix the name or open it: https://ix.example.com/#requests/ixr_01JFX4?reason=project_not_found
```

**SDK**

SDK Anthropic бросает `PermissionDeniedError`, SDK OpenAI: `PermissionDeniedError`. Код `project_not_found` лежит в заголовке ответа `x-ix-reason`.

<!-- /tabs -->

<!-- /gen -->
