---
title: The provider refused our sign-in
description: The key the gateway holds for this provider does not work
keywords: 401 403 authentication invalid api key provider credentials oauth expired
fix: An owner has to replace the provider's key
---

# The provider refused our sign-in

<!-- gen:status provider_auth -->

`provider_auth` · HTTP 401 or 403 · the provider’s answer, passed on unchanged

<!-- /gen -->

Your program got the provider's answer word for word. This code is not in it; you see it only in the console.

The text may say that the API key is invalid. It means the provider's key kept in Intersection, not yours. If the provider has several accounts, all of them were turned away.

## If you use the key

Do not change anything on your computer. Connecting again and signing in will not help. Tell an owner and use another provider for now.

## If you run the gateway

Open [Providers](https://ix.example.com/#providers) and choose the provider. Next to each account you see whether its key is refused. Then, depending on the answer:

- **The key is wrong or revoked.** Make a new one at the provider, press **Replace key** and enter it.
- **Access is denied to this model or region.** Change that in the provider's own settings.
- **The provider stopped this text.** OpenRouter answers 403 also when [moderation or a guardrail](https://openrouter.ai/docs/api/reference/errors-and-debugging) refuses it, and OpenAI when it [stops a conversation](https://developers.openai.com/api/docs/guides/error-codes), with the code `misalignment_policy_violation`. Then the key is fine, and only this request does not pass.
- **A subscription through a CLI proxy.** Its sign-in has expired. Sign in again in the proxy.

## What it looks like

<!-- gen:look provider_auth -->

<!-- tabs:client -->

**Claude Code**

```text
Failed to authenticate. API Error: 401 ‹the provider’s words›
```

**Codex**

```text
ERROR: unexpected status 401 Unauthorized: ‹the provider’s words›, url: https://ix.example.com/v1/responses, request id: ‹the provider’s request number›
```

**SDK**

Anthropic’s SDK throws `AuthenticationError`, OpenAI’s `AuthenticationError`.

<!-- /tabs -->

<!-- /gen -->
