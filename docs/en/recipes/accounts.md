---
title: Several accounts of one provider
menu: Several accounts
description: Share the load and survive a full or broken account
keywords: multiple api keys load balancing shares failover rotate sticky session rate limit 429 pool
---

# Several accounts of one provider

One Anthropic account runs into its rate limit every afternoon. By the end you have two, conversations are shared between them, and when one is full or broken the other takes over.

1. **Open [Providers](https://ix.example.com/#providers), open the provider and press Add account.** Enter its own key: it is tried before it is saved. Give each a name you will recognise in the log, such as "Main" and "Spare".

2. **Set the shares.** They are under **Change** in the menu of each account. With 3 and 1, about three conversations out of four go to the first. With 0, an account is only a reserve: it is used when the others do not work.

3. **Look at the state of both** from time to time. A key that the provider has withdrawn is easy to miss, because the other account covers for it. The provider's page says **Key refused** or **No money left** next to the account, and [an alert](../telemetry.md#alerts) can tell you.

## A conversation stays on one account {#stay}

That keeps its prompt cache working. Claude Code, Codex and OpenCode send a session number, and the account is chosen by it. If a program sends none, all requests of one key go to the same account.

So a single key without session numbers uses only one account. The other one is its spare.

## Open an account for only some models {#models}

One account may be there only for free models, another only for the models it has paid for. Open **Change** in the menu of the account, turn off **All models** and name what it may be asked for: `*:free`, `google/*` or a whole name. `*` stands for any characters. The names are the provider's own, so `google/*` means Google's models at OpenRouter, not a provider called `google`.

- **Everything else goes to the accounts that may use it.** If none may, the model is on no list, and a program that asks for it gets [`model_not_found`](../errors/model_not_found.md).
- **A request can name several models,** a fallback for example. Then it goes only to an account that may use all of them.
- **The list cannot be empty.** To stop an account, switch it off.

## When it moves {#move}

When its account turns a request away or cannot be reached: the limit has run out, the key does not work, there is no money left, the provider is overloaded or does not have this model, or there is no connection. This happens only while your program has not received a byte and the provider cannot have started working.

After the accounts of one provider come the spare models of [the alias](../providers.md#alias), or, if the program asked for a bare name, [the next provider with the same model](../providers.md#choose).

Then whatever failed rests, and requests go past it:

| What happened | What rests | How long |
|---|---|---|
| The limit has run out | This model at this account | As long as the provider asked, otherwise 30 seconds |
| The provider is overloaded | This model at this account | As long as the provider asked, otherwise 10 seconds |
| The provider does not have this model | This model at this account | An hour |
| No connection | The whole account | 10 seconds |
| The key was refused, or there is no money left | The whole account | Until you put it right. Intersection tries again every five minutes |

After that the conversation comes back to its account. The provider's page shows what is resting and until when.

An error in the request itself does not move. A conversation too long for the model is too long on every account.

If nobody takes the request, your program gets the provider's own answer.

## What moving costs {#cost}

- **The cache.** Anthropic [never shares a prompt cache between organizations](https://platform.claude.com/docs/en/build-with-claude/prompt-caching#cache-storage-and-sharing). The first request after a move pays the full price for the whole conversation so far.
- **The model's earlier reasoning.** With some Claude models it [works only in the account that produced it](https://platform.claude.com/docs/en/build-with-claude/preserved-thinking#account-bound-thinking) or one linked to it. Elsewhere it is dropped, and the request still passes. But for Claude Code Anthropic says in the same place that a conversation from another organization can get a 403. Then start a new one.

So two accounts are a remedy for limits and outages, not a way to save money. If one account is enough, keep one.

## Replace a key without stopping {#rotate}

Open **Change** in the menu of the account and enter the new key. It is tried before it is saved. Requests pass the whole time.
