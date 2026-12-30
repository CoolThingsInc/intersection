---
title: Intersection is busy
description: The gateway already serves as many requests as it can
keywords: 503 busy overloaded too many concurrent requests 8192 journal slow disk
fix: Try again in a few seconds
---

# Intersection is busy

<!-- gen:status busy -->

`busy` · HTTP 503 · refused by Intersection, the provider never saw the request

<!-- /gen -->

Intersection serves up to 8,192 requests at once and has a limited amount of memory for large ones. The message says what has run out:

- **"Too many requests are running at once."** All keys together.
- **"All keys of this person together already take up a quarter of the gateway."** Your own keys. A person can have a quarter of the requests and a quarter of the memory, however many keys there are, so that nobody crowds out the others.
- **"This key already takes up a quarter of the gateway."** The key of a project. Each of them can have a quarter for itself.
- **"The disk cannot keep up with the journal."** Every request is written down, and the disk was too slow for that. A request waits for it up to five seconds before it is refused.

## If you use the key

Try again in a few seconds. The SDKs and Claude Code do it for you. If your own program sends hundreds of requests at once, send them in smaller batches.

## If you run the gateway

If your team is small, one program is probably stuck. Open [Keys](https://ix.example.com/#keys), find the one with the most running requests, and [turn it off](../how-it-works.md#stop).

**A small machine has fewer places:** one for every 128 KB of memory the container may use, so 1 GB is enough for all of them, and one for every four files it may open. If open files are the limit, the first lines of the gateway's log say so.

**If it was the disk,** Overview and `ix doctor` say when. Move the data to a faster disk. The [metric](../reference.md#metrics) `ix_store_queue` shows how many records wait.

## What it looks like

<!-- gen:look busy -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 503 Too many requests are running at once. Try again in a moment. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=busy. This is a server-side issue, usually temporary — try again in a moment. If it persists, check your inference gateway (ix.example.com).
```

**Codex**

```text
ERROR: unexpected status 503 Service Unavailable: Too many requests are running at once. Try again in a moment. Details: https://ix.example.com/#requests/ixr_01JFX4?reason=busy, url: https://ix.example.com/v1/responses, request id: ixr_01JFX4
```

**SDK**

Anthropic’s SDK throws `ServiceUnavailableError`, OpenAI’s `InternalServerError`. The code `busy` is in the `x-ix-reason` header of the answer.

<!-- /tabs -->

<!-- /gen -->
