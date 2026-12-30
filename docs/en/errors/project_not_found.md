---
title: The project does not match
description: The header names a project that does not exist or is closed to this key
keywords: 403 project x-ix-project header typo unknown deleted members
fix: Correct the short name in x-ix-project
---

# The project does not match

<!-- gen:status project_not_found -->

`project_not_found` · HTTP 403 · refused by Intersection, the provider never saw the request

<!-- /gen -->

The `x-ix-project` header names a project the gateway cannot use. Four causes:

- a typo in the short name;
- the project has been deleted;
- the project is not open to you;
- the key belongs to another project. A project key works only for its own.

## If you use the key

Correct the short name: it is on the project page and does not change when the project is renamed. Or remove the header, and the request will be recorded for you alone.

In Claude Code the project is usually set in the repository, in `.claude/settings.json`.

## If you run the gateway

The request page shows the name that was sent. If it is right, open the project to this person on the project page.

## What it looks like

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

Anthropic’s SDK throws `PermissionDeniedError`, OpenAI’s `PermissionDeniedError`. The code `project_not_found` is in the `x-ix-reason` header of the answer.

<!-- /tabs -->

<!-- /gen -->
