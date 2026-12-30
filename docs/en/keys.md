---
title: Keys and projects
description: Issue, limit, stop and replace keys
keywords: key create guest contractor expiry leak revoke block turn off device computer secret models providers accounts allowlist restrict recording delete project rotate replace
---

# Keys and projects

## Stop something now {#stop}

| What to stop | Where |
|---|---|
| One program | [Keys](https://ix.example.com/#keys): turn the key off |
| One computer or server | Keys: open the key, find the computer, **Disconnect** |
| Everything a person uses | [People](https://ix.example.com/#people): **Block keys** |
| All keys of a project, and everyone working on it | [Projects](https://ix.example.com/#projects): **Block** |
| One request | [Requests](https://ix.example.com/#requests): open it, **Stop** |

New requests are refused at once. Answers already running are cut within a second.

Stopping one request does not stop an agent: it sends the next one. Turn off the key.

## Issue a key {#create}

In [Keys](https://ix.example.com/#keys), press **New key**, give it a name and choose whom it belongs to. The owner cannot be changed later.

![The list of keys: whose each one is, what it spent this month, how much of its limit is used and what it is doing now](../screens/keys.webp)

| Who will use it | Owner |
|---|---|
| A person on their own computer | That person |
| A bot, a server, a backend | A project |
| A guest or a contractor | A project for guests |

Do not give a bot a personal key. It stops as soon as the person is suspended.

Then press **Connect** and send the person the line. It is safe to send in a chat: it works once and for 10 minutes.

A new key can use everything that [its owner may](#rules) and never expires unless you say otherwise. Members can create keys for themselves, and an owner can turn that off. However many keys someone has, [the limit for each member](limits.md#kinds) counts them together.

## A guest for a week {#guest}

Create a key owned by the guest project, set the expiry to seven days, add a money limit, and send the line. After a week the key stops by itself. If you extend it, nothing has to be set up again on the guest's computer.

## Copy a key again {#copy}

In [Keys](https://ix.example.com/#keys) press the copy icon in the row of the key. On its page every server has one of its own.

- **Who may.** Whoever the key belongs to, owners and admins. The [audit log](https://ix.example.com/#settings/audit) says who copied it and when.
- **What can be copied.** Keys that were made with **Show the key**. The secret of a computer that was connected with a line stays on that computer. A key from before version 0.6 has no icon: make another one under **Connect**.

## A secret has leaked {#leak}

1. Disconnect the computer it leaked from. If you do not know which, turn off the whole key.
2. Look at the key's requests: models, times, programs, addresses. Someone else's requests stand out.
3. Connect the computer again. The limits and history stay.

To replace a secret on a server without stopping it, [issue the second one first](backend.md#rotate).

## Allow only some providers, accounts and models {#models}

Until you say otherwise, a key can use everything, even a provider or a model that comes tomorrow. To narrow it, open the key and press **Change** next to Providers or Models.

**Providers.** Turn off **All providers** and leave on the ones the key may use. If a provider has several accounts, open it and leave on some of them. What you add later stays closed until you turn it on here too: a new provider, and a new account where you chose some.

**Models.** Choose **All except** to close some of them, or **Only these** to open some and close the rest. Type a model, a provider or a part of a name, and the window shows what fits. `*` stands for any characters, and capitals do not matter:

| On the list | What it stands for |
|---|---|
| `gpt-6.1` | This model at every open provider, [however it is spelled there](providers.md#names) |
| `*:free` | Every model whose name ends like this, at every open provider |
| `openai/*` | Everything at the provider `openai` |
| `fast` | Everything the alias `fast` points to, at open providers |

What **All except** closes stays closed through an alias too, and a new model is open unless it fits. An alias itself cannot be closed, only models. In the [setup file](setup-file.md) and the API a pattern that closes has `!` in front: `["!*opus*"]` is everything except Opus, and `["*claude*", "!*opus*"]` is Claude without Opus.

A pattern with a slash begins with the provider. So `openai/*` does not open OpenAI's models at OpenRouter: that is `openrouter/openai/*`. A new model that fits a pattern follows it at once. A name with a date means only that version.

The list holds for every model a request names, not only the main one: fallbacks, advisers, the one that draws an image.

If money is the only worry, a [limit](limits.md) does it with less work.

### For a person, a project or all members {#rules}

A person can make another key, so what a person may use is set on the person. The same two rows, Providers and Models, are in four places:

| Where | What it holds for |
|---|---|
| A key | This key |
| [A person](https://ix.example.com/#people) | All their keys together, also those they make tomorrow |
| [Settings, Members](https://ix.example.com/#settings/members) | Every member and viewer who has nothing of their own. Owners and admins are not held by it |
| [A project](https://ix.example.com/#projects) | Its keys, and every request that names the project |

**All of them hold at once, and each can only take away.** A key that is allowed more than its owner still does only what its owner may. Open more to the owner, and the key follows by itself.

What you set for one person replaces what members have, also when it allows more.

**To restrict people, use the person or the members, not the project.** With a personal key, somebody gets around a project's rule by not naming the project.

What is closed is not in the list of models that programs see. A request for it gets [`provider_blocked`](errors/provider_blocked.md) or [`model_blocked`](errors/model_blocked.md), and the message says whose rule it was.

After **Allow**, send the request again. Lifting an access restriction does not change the price or the limits. For example, a key with a money limit still [needs a price](errors/model_unpriced.md).

## See what a program sends {#record}

An owner can turn on recording for a key, for up to a day. Ask for the request to be repeated, then open it in Requests: the full request and answer are there. They are deleted after three days, unless your [settings](https://ix.example.com/#settings/storage) say otherwise. The audit log keeps who turned recording on and who read what.

## Projects {#projects}

A project is anything whose spending you want to see on its own. Its short name, such as `support`, goes into requests and never changes, even if you rename the project.

Choose who may work on it. People then name it in the [`x-ix-project` header](connect.md#project), and keys owned by the project count towards it by themselves.

What a project may use, [Providers and Models](#rules) on its page say. It holds only for requests that name the project.

### A project that ends {#project-end}

For a pilot or a contract, choose a day next to **Ends**. On that day all keys of the project stop, and so does everybody who names it: [`project_expired`](errors/project_expired.md). Three days before, the overview and your [notifications](telemetry.md) say so. Extend it, and everything works again without connecting anew. Answers that are running on that day finish.

### Only the project pays {#pays-alone}

When people work on a project with their own keys, the cost counts for the project and for the person. If the work is not theirs to pay for, open the project, press **Change** next to **Who pays** and choose **Only the project**. The limits of the person and of their key are then neither checked nor used up by it.

The project needs a limit in money for that, because no other one holds. Reports still show who has spent what. A project's own key keeps its limit.

### Delete a project {#project-delete}

Its keys go with it. Before you agree, the window shows every one of them: on which computer or server it is, when it was last used and what it has spent this month. It also names the people who have worked on the project with keys of their own: requests that name it will be refused.

Deleted keys cannot be brought back. If you are not sure, choose **Block**: everything stops as well, and **Unblock** brings it back.

## Delete a key {#delete}

A deleted key cannot be brought back. One that is turned off can. Spending and requests stay either way.
