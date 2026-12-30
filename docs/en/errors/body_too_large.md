---
title: The request is too large
description: The request is over 64 MB
keywords: 413 too large payload size images files 64 mb
fix: Send fewer or smaller files
---

# The request is too large

<!-- gen:status body_too_large -->

`body_too_large` · HTTP 413 · refused by Intersection, the provider never saw the request

<!-- /gen -->

The limit is 64 MB for the whole request, with its history, images and files. Providers have limits of their own, and those are often lower.

## If you use the key

**In an agent.** Start a new conversation or compact this one. Claude Code does not show our text for a 413 and suggests removing files, which is good advice here.

**In your own program.** Shrink the images, or upload files to the provider once and refer to them.

## What it looks like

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

Anthropic’s SDK throws `ContentTooLargeError`, OpenAI’s `APIError` (TypeScript), `APIStatusError` (Python). The code `body_too_large` is in the `x-ix-reason` header of the answer.

<!-- /tabs -->

<!-- /gen -->
