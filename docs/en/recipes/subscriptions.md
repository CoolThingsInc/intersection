---
title: Subscriptions through a CLI proxy
description: Claude or ChatGPT plans behind CLIProxyAPI, and when not to do it
keywords: subscription claude max pro chatgpt plus cliproxyapi cli proxy oauth plan terms
---

# Subscriptions through a CLI proxy

Some people already pay for a Claude or ChatGPT plan and want their agents to use it through the gateway. Intersection does not sign in to subscriptions. A separate program, [CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI), does that and offers an ordinary API, which you add as a provider.

> [!WARNING]
> Read your provider's terms first. Anthropic says that plan sign-in is for [ordinary use of Claude Code and its own applications](https://code.claude.com/docs/en/legal-and-compliance), and does not permit developers to route requests through plan credentials on behalf of their users. It may enforce this without notice. For a team or a product, use an API key.

1. **Run CLIProxyAPI** on the same private network and sign in to your account there. Its own documentation covers this. Do not open its port, 8317, to the internet.

2. **Change three of its settings.** The names are from [version 8.1.38](https://github.com/router-for-me/CLIProxyAPI/blob/v8.1.38/config.example.yaml):

```yaml title="config.yaml"
access:
  api-keys:
    - "a-long-random-string"
requests:
  passthrough-headers: true
routing:
  session-affinity: true
  retry:
    request-retry: 0
```

- `passthrough-headers` lets the provider's own headers through, such as how long to wait.
- `request-retry: 0` keeps it from trying the same accounts again and again before it answers you.
- `session-affinity` keeps a conversation on one account, so that its cache is used.

3. **Open [Providers](https://ix.example.com/#providers) and add CLIProxyAPI** from the list. Its address is where it runs, for example `http://cli-proxy:8317`, and its key is the random string.

4. **Press Check, then Add.**

## How the cost is shown {#cost}

As what the same work would come to at list prices, marked as a subscription. The bill does not change. [Cost is not the same as the bill](../usage.md#money). Limits in dollars still work and are a good way to share one plan fairly.

## When the plan runs out {#limit}

The program gets the provider's own answer, [`provider_limit`](../errors/provider_limit.md). To go on working, use a model from a provider you pay per request.
