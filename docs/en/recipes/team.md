---
title: A team on Claude Code and Codex
description: Company sign-in, a budget for each person, spending by project
keywords: team developers onboarding company sso budget per person repository claude code codex
---

# A team on Claude Code and Codex

Twelve developers use Claude Code and Codex. By the end each has a key and a monthly limit of their own, and you see what each project costs.

1. **[Install Intersection](../install.md) and add a provider.** Anthropic for Claude Code, OpenAI for Codex, or both. The provider keys go in here and nowhere else.

2. **[Connect your company sign-in](../sso/index.md).** People then sign in with the account they already have. When someone leaves and you close that account, their keys stop too, but only if your directory reports it over [SCIM](../people.md#scim). If it does not, [suspend them here](../people.md#leave) as well.

3. **Create projects.** One for each thing whose cost you want to see: `shop`, `support`, `research`. The short name goes into requests and cannot be changed later.

4. **Set limits.** In [Settings, Members](https://ix.example.com/#settings/members), choose the monthly limit for each member. It counts all keys of a person together, so a runaway loop gets no new answers once it is reached. Requests that are already running are still paid for, so spending can [pass the limit](../limits.md#overshoot). On people who need more or less, and on each project, set a monthly one for the budget. [How they work together](../limits.md#three). On the same page you can leave members only [some providers and models](../keys.md#rules).

5. **Let people connect themselves.** Each opens the console, creates a key and pastes one line into the terminal. [What the line does](../connect.md)

6. **Tie repositories to projects.** Run this once in each repository and commit the files it adds. After that, everybody's work there is recorded for the project:

<!-- tabs:system -->

**macOS, Linux**

```sh
curl -fsS https://ix.example.com/connect/project/shop | sh
```

**Windows**

```powershell
powershell -c "irm https://ix.example.com/connect/project/shop.ps1 | iex"
```

<!-- /tabs -->

## Check that it works {#check}

Ask one person to send a message in Claude Code from a connected repository. In [Requests](https://ix.example.com/#requests) you should see their name, the project and the cost. If the project is empty, the repository is not tied yet.

## What people will ask {#questions}

- **"It says I used $50 of $50."** Open the link in their message and [raise the limit until midnight](../limits.md#raise), or let them wait.
- **"Remote Control and voice are gone."** [Both](https://code.claude.com/docs/en/remote-control) [need](https://code.claude.com/docs/en/voice-dictation) a sign-in to claude.ai, and Claude Code through a gateway does not have one.
- **"Can you read my prompts?"** Not unless an owner turns on recording for your key. Only owners can do that or read the result, and the audit log keeps every time they do. [What is stored](../how-it-works.md#stored)
