---
title: How it works
description: One request from Claude Code to the model and back
keywords: architecture concepts people projects keys owner secret privacy storage request path
---

# How it works

Alice is tracking down a bug in the support desk and asks Claude Code about it. Her Claude Code goes through Intersection. This page follows that one request.

## Who is involved {#who}

**Alice** is a person. Intersection knows her because she has signed in or was invited.

**Support** is a project: work whose spending you want to see on its own. It has a short name, `support`, that requests use. The short name stays the same even if you rename the project.

**Alice laptop** is a key. Every key has one owner, a person or a project. This one belongs to Alice, so it is a personal key. The support bot has a key of its own, Support bot, and that one belongs to the project. A key never changes owners. Make a new key instead.

**anthropic** is a provider: whoever answers the request. You add providers once, with their real keys, and nobody else sees those keys.

**Limits** are set on all three: $50 a day on Alice laptop, $600 a month on Alice, $300 a month on Support.

## What happens to the request {#path}

![The request goes from Claude Code through three checks in Intersection to the provider. The answer comes back the same way, and the cost is recorded for the key, for Alice and for Support](diagrams/request-path.svg)

1. **Claude Code sends the request** to `https://ix.example.com`. The model, `claude-opus-5-6`, is named inside and tells Intersection which provider to use. The key and the project travel in headers. The project is `x-ix-project: support`.

2. **Intersection checks whether it may pass.** The key exists, is on and has not expired. Neither Alice nor Support is blocked. The key is allowed to use this model. None of the three limits has run out.

3. **The request goes to the provider.** Alice's key and the project name stay behind, and your Anthropic key takes their place. The rest goes out as Claude Code wrote it.

4. **The answer comes back while the model is writing it.** Intersection does not wait for the end and does not edit anything.

5. **When the answer ends, Intersection adds up the cost.** The provider reports how many tokens it used. At [this model's prices](usage.md#cost) the request cost $0.05. That amount is added to the key, to Alice and to Support.

A record stays behind: time, key, project, model, tokens, cost, duration, the program and the address it came from. The text of the request and the answer is not in it.

## Who the cost is recorded for {#who-pays}

| Key | Project in the request | Recorded for |
|---|---|---|
| Personal, Alice laptop | `support` | Alice and Support |
| Personal, Alice laptop | none | Alice only |
| Project key, Support bot | not needed | Support only |

Whoever the cost is recorded for, their limits apply, plus the limit of the key itself.

A personal key can work for any project. A project key works only for its own, and naming another one gets [`project_not_found`](errors/project_not_found.md).

Do not add Alice's spending to the project's. It is the same $0.05, seen from two sides.

## Why a request may not pass {#refusals}

**A refusal** comes from Intersection. The provider never saw the request and nothing was spent. The message says what stopped it, when it will pass and where to fix it:

```text
Support used $300 of $300 this month, all keys together. It works again Jan 1, 00:00 (UTC). Raise the limit: https://ix.example.com/#requests/ixr_01JFX4?reason=budget_exceeded
```

Checks always run in the same order: address, key, owner, [free places](errors/busy.md), project, provider, model, limits. The refusal names the first one that failed. A key that is off always says it is off, even if its limit has run out too.

**A failure** comes from the provider. If it returned an error or cut the answer short, your program gets exactly that, without our link. If it could not be reached or went silent, there is nothing to pass on, so the message is ours and has a link.

Every cause has a page: [Why a request failed](errors/index.md).

## When a request is sent twice {#again}

If a provider has [several accounts](recipes/accounts.md) and one of them turns the request away, Intersection tries the next one. After the accounts comes [the next provider with the same model](providers.md#choose) or, if the program asked for [an alias](providers.md#alias), its spare models. It does this only while the provider cannot have started working and your program has not received a single byte.

In every other case the decision is yours. A second attempt is paid for again, and only your program knows whether it is worth it.

## How to stop spending {#stop}

**Turn off a key, or block a person or a project.** New requests are refused, and answers already on their way are cut within a second. Use this for a leaked key or a bot that has lost its mind.

**Set a limit.** New requests are refused, but running answers finish. That is why [spending can go over the limit](limits.md#overshoot).

## What a secret is {#secret}

A key is a record with a name, an owner and limits. What a program presents is a secret, a string that starts with `sk-ix-`.

One key can have many secrets, one for each computer or server. If Alice loses her laptop, you disconnect that laptop. Her other computers keep working, and the key keeps its limits and history.

Of a computer that you connected with a line, only the program has the secret. Intersection stores a fingerprint that can recognise it but cannot restore it. Lost it? Connect the computer again. An API key for a server is also kept encrypted, and you can [copy it again](keys.md#copy).

## What is stored {#stored}

Request records are kept for 30 days, unless your [settings](https://ix.example.com/#settings/storage) say otherwise, and daily totals for good.

Texts are not stored, with two exceptions. When a provider returns an error, its words are kept, up to 2 KB, because nothing else explains the failure. And you can turn on recording for one key to study a hard case. Recording switches itself off within a day, and recorded texts are deleted after three days, or after as many as your settings say.
