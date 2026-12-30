---
title: Limits
description: Periods, resets, running answers, and what to do when spending passes the limit
keywords: budget quota cap reset raise overshoot month week day hour minute tokens money requests rate limit rpm tpm
---

# Limits

A limit stops new requests once a key, a person or a project has used its money or tokens for an hour, a day, a week or a month. A limit for a minute only slows them down.

## What you can limit {#kinds}

- **On whom.** A key, a person, a project, or all three.
- **What.** Dollars at [provider prices](usage.md#cost), tokens, or requests. Tokens count input, output and cache alike.
- **For how long.** An hour, a day, a week or a month. Tokens also [by the minute](#minute), and requests only by the minute.

Each can have several, and all of them hold: $50 a day on Alice, so that a runaway loop stops early, and $600 a month. The dialog has one line for money, one for tokens and one for requests. **Add a limit** adds the rest:

- **For another period.** A day beside the month.
- **[On some models](#models).** $20 a day on Opus, while everything else goes on.
- **[For each person](#each)** in a project.

![The window for the limit of a project: a line for money, one for tokens and one for requests](../screens/limit.webp)

In [Settings, Members](https://ix.example.com/#settings/members), an owner can give every member a monthly limit in dollars. It counts all keys of that person together, so a second key does not help. If somebody needs more or less, an owner or admin sets another amount on that person. Take it away, and the common one holds again. Owners and admins have none. In the same place you choose [which providers and models](keys.md#rules) members may use.

At one moment a person can take at most a quarter of the gateway, up to 2,048 requests with all keys together, so that nobody crowds out the others. A key of a project can take as much. The next request gets [`busy`](errors/busy.md). This holds without any limit of yours.

## A limit on some models {#models}

Choose a model, all models of a provider, or type a pattern such as `*opus*`. Patterns work as in the [rules of a key](keys.md#rules). Only what these models use is counted, and only they stop when it runs out.

- **An alias goes on.** If its first model has used up such a limit, the request goes to the next one. So “fast” can turn to a cheaper model for the rest of the day by itself.
- **A request can name several models,** for example a reserve that the provider turns to by itself. It is refused if any of them has run out, and its cost goes to the one that it was sent to.
- **Not by the minute.** Which model answers is known only when it has.

## A part for each person {#each}

A project has $400 a month, and nobody should use it all up alone. Enter the most that one person may spend, or leave the amount empty for an equal part: with four people, $100 each. The parts follow the limit of the project and the list of its people, so there has to be both.

The limit of the whole project stays. The project's own keys belong to nobody and have no part.

## Which limits apply to a request {#three}

All of them at once. If any one has run out, the request does not pass.

![The key and Alice still have room, but the project has run out. The request is refused, and the message names Support](diagrams/three-limits.svg)

Intersection checks the key, then the person, then the project, and for each of them money, then tokens, then requests. Limits on some models come last. The message names the first one that ran out.

If only the project has run out, the same key still works for other projects.

A project can also [pay alone](keys.md#pays-alone). Then only its limits apply to what people do for it with their own keys.

## Money or tokens {#tokens}

For Claude Code, Codex and other agents, set the limit in money. They send the whole conversation with every question, and tokens read from cache count like any others. One [ordinary request of Alice's](usage.md#cost) is 92,474 tokens, though it costs five cents. A limit of a million tokens ends on the eleventh request like that.

Tokens suit a program with short, even requests, or a model without a price.

## Limits for a minute {#minute}

Such a limit keeps a program from sending too much at once. A request over it gets [`rate_limited`](errors/rate_limited.md), HTTP 429, with the number of seconds to wait. Claude Code, Codex, omp and OpenCode wait for the next minute and go on by themselves.

It does not cap spending: one request can cost a cent or ten dollars. For that, set a limit in money. Money cannot be limited by the minute, because the price of an answer is known only when it ends.

- **A request** counts when it is let in. Lists of models and the counting of tokens are free.
- **Tokens** count in the minute in which the answer ends, so requests that are already running can pass the limit.
- **During an update** two versions work side by side for a while. They see each other's requests within a second. Tokens for a minute each of them counts alone, so more can pass than usual.

Nobody is notified about these limits. Refused requests are in [Requests](https://ix.example.com/#requests).

## When the count starts again {#windows}

By the clock, not from the first request. The clock is one for the whole installation: it is taken from the browser of the first owner, and an owner can choose another time zone in [Settings](https://ix.example.com/#settings), such as Europe/Berlin. All times in the console follow it too. Days and months follow its clock changes, so one day a year lasts 23 hours and another 25.

| Limit | Starts again |
|---|---|
| Minute | At :00 seconds |
| Hour | At :00 |
| Day | At midnight |
| Week | On Monday at midnight |
| Month | On the 1st at midnight |

A day, a week and a month each have their own count. A new week does not clear the month.

## Why spending passes the limit {#overshoot}

The price of an answer is known only when it ends. Intersection checks the limit before a request and adds the cost after it. Requests that are already running finish and are paid for.

![Two $2 requests start when $199 of $200 is spent and bring the total to $203. The next request is refused](diagrams/overshoot.svg)

The limit was $200 and $199 was spent. Requests A and B passed. When they ended, the total was $203. Request C was refused.

The more requests run at once, the further it can go. If one key runs twenty agents in parallel, set the limit a little under the amount you are really prepared to spend. If you have to stop this second, [turn off the key](how-it-works.md#stop).

## Raise a limit {#raise}

- **Once, for a busy day.** Enter the bigger amount and turn on the switch **Only until**, which names the day the count starts again. Then the old amount comes back on its own.
- **For good.** Change the limit itself. What has been spent stays counted: with $180 already gone, raising $200 to $300 leaves $120. A limit for a minute can only be changed this way.

You do not need to restart the program. The next request already uses the new amount.

## A model without a price {#unpriced}

A money limit cannot be checked if nobody knows what the model costs. So a key with a money limit is refused by a model without a price: [`model_unpriced`](errors/model_unpriced.md). Token limits work with any model.

A provider you run yourself can be [marked as free](providers.md#prices). Then its models cost nothing and pass any money limit.

## Coming from OpenRouter {#openrouter}

There is no prepaid balance. A limit is a permission to spend, not money in an account, and nothing carries over: $600 for December turns into a new $600 on January 1.
