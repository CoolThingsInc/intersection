---
title: The project has ended
description: The project had an end date and it has passed
keywords: 403 expired project date extend end pilot trial
fix: Ask to have the project extended
---

# The project has ended

<!-- gen:status project_expired -->

`project_expired` · HTTP 403 · refused by Intersection, the provider never saw the request

<!-- /gen -->

The project was given an end date. Its keys stop on that day, and so does every request that counts for it. The message says which project and when.

## If you use the key

Ask an owner to extend the project. After that the program works as before, with no need to connect again.

With a personal key you can go on right now: leave the project out of [`x-ix-project`](../connect.md#project).

## If you run the gateway

Open the project and choose another day next to **Ends**, or take the day away. All its keys work again at once. If the key has [a date of its own](key_expired.md), that one still holds.

## What it looks like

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

Anthropic’s SDK throws `PermissionDeniedError`, OpenAI’s `PermissionDeniedError`. The code `project_expired` is in the `x-ix-reason` header of the answer.

<!-- /tabs -->

<!-- /gen -->
