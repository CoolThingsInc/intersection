---
title: Compared with Bifrost, LiteLLM and OpenRouter
menu: Compare
description: What each one does better, with links to their own documentation, and a measurement side by side
keywords: alternative vs bifrost litellm openrouter portkey enterprise free sso price difference
---

# Compared with Bifrost, LiteLLM and OpenRouter

Checked on 26 December 2026 against each project's own documentation. If something here is out of date, [open an issue](https://github.com/CoolThingsInc/intersection/issues) and we will fix it.

## Gateways you run yourself

| | Intersection | Bifrost 2.9 | LiteLLM 1.115 |
|---|---|---|---|
| Sign-in through Google, Okta, Entra | Included, over OpenID Connect | [Enterprise](https://docs.getbifrost.ai/enterprise/user-provisioning.md) | [Free up to 5 users](https://docs.litellm.ai/docs/enterprise) |
| Projects with their own budget | Included | [Enterprise](https://docs.getbifrost.ai/enterprise/projects.md) | [Enterprise](https://docs.litellm.ai/docs/enterprise) |
| Budgets without projects | For keys and people | [For virtual keys, teams and customers](https://docs.getbifrost.ai/features/governance/budget-and-limits.md) | [For keys, users and teams](https://docs.litellm.ai/docs/proxy/budgets) |
| What one key may use | [Providers, single accounts of theirs, and models](keys.md#models) | [Providers, their API keys and models](https://docs.getbifrost.ai/features/governance/virtual-keys.md) | [Models](https://docs.litellm.ai/docs/proxy/model_access) |
| Audit log | Included | [Enterprise](https://docs.getbifrost.ai/enterprise/audit-logs.md) | [Enterprise](https://docs.litellm.ai/docs/enterprise) |
| Alerts to Slack and webhooks | Included | [Enterprise](https://docs.getbifrost.ai/enterprise/alerting/overview.md) | [Yes](https://docs.litellm.ai/docs/proxy/alerting) |
| Storage | One volume | [One volume, or PostgreSQL](https://docs.getbifrost.ai/deployment-guides/overview.md) | [PostgreSQL for keys](https://docs.litellm.ai/docs/proxy/virtual_keys), [Redis for several copies](https://docs.litellm.ai/docs/proxy/prod) |
| Several copies as one gateway | No | [With the same settings file on each](https://docs.getbifrost.ai/deployment-guides/how-to/multinode.md), kept in step only in [Enterprise](https://docs.getbifrost.ai/enterprise/clustering.md) | [Yes](https://docs.litellm.ai/docs/proxy/prod) |
| Providers | Any with an OpenAI, Anthropic or Gemini style API | [20+](https://docs.getbifrost.ai/overview.md) | [100+](https://docs.litellm.ai/docs/enterprise) |
| One format for all providers | [For programs that write in Messages or Responses](providers.md#translation) | [Yes](https://docs.getbifrost.ai/overview.md) | [Yes](https://docs.litellm.ai/docs/enterprise) |
| Repeats a failed request | Only on another account, another provider with the same model or a spare model, and only if the provider cannot have started | [Retries and fallbacks, configurable](https://docs.getbifrost.ai/features/fallbacks.md) | [Retries and fallbacks, configurable](https://docs.litellm.ai/docs/routing) |
| Tools (MCP) | No | [Yes](https://docs.getbifrost.ai/mcp/overview.md) | [Yes](https://docs.litellm.ai/docs/mcp) |
| Content checks | No | [Enterprise](https://docs.getbifrost.ai/enterprise/guardrails.md) | [Yes, some need a license](https://docs.litellm.ai/docs/enterprise) |
| Cached answers | No | [Yes](https://docs.getbifrost.ai/features/semantic-caching.md) | [Yes](https://docs.litellm.ai/docs/proxy/caching) |

## Measured side by side {#measured}

Intersection 0.6.4, Bifrost 2.10.0 and LiteLLM 1.116.0 ran on one quiet server: 4 cores of an AMD EPYC 9V45, 16 GB of memory, Debian 13. Our own program sent the requests and played the provider on the same machine. Each gateway had 20 keys with a limit in dollars and in tokens, and kept its log of requests without their texts. Everything else in Bifrost was left as it comes. LiteLLM had the settings of [its page for production](https://docs.litellm.ai/docs/proxy/prod): one worker for each processor, spending written every 60 seconds.

| | Intersection | Bifrost 2.10.0 | LiteLLM 1.116.0 |
|---|---:|---:|---:|
| Docker image, compressed | 14 MB | 130 MB | 534 MB |
| First start | 0.18 s | 6.5 s | 30 s |
| Memory, idle | 60 MB | 487 MB | 4.7 GB |
| Memory, 1,000 answers streaming at once | 96 MB | 1.9 GB | 7.4 GB |
| Memory, 4,000 answers streaming at once | 131 MB | 5.9 GB | 9.7 GB |
| Added before an answer begins, one at a time | 0.4 ms | 1.2 ms | 23 ms |
| Added before an answer begins, 100 at a time | 0.1 ms | 27 ms | 430 ms |
| Short requests per second | 16,078 | 4,977 | 149 |
| Processor time for 1,000 short requests | 0.10 s | 0.70 s | 23 s |
| Processor, idle | 0.3% of one core | 0.3% | 0.3% |
| Answers passed on byte for byte | 2,109,338 of 2,109,338 | 0 of 824,842 | 13,560 of 34,401 |
| Requests found in its log | 100% | 53% | 100% |

Every number is the middle one of three rounds; the two with answers streaming at once are the mean of two. LiteLLM is counted together with the PostgreSQL that its keys and limits need, only its image is not. [All of them](https://github.com/CoolThingsInc/intersection/blob/main/bench/results/2026-12-30-server.md) and [the program that measured](https://github.com/CoolThingsInc/intersection/tree/main/bench) are in the repository. To repeat it with the version you have checked out, name a quiet Linux server with `sqlite3` and PostgreSQL that you reach over SSH and where `sudo` asks for no password:

```sh
mise run release try
bench/server.sh SERVER
```

- **Between Intersection and Bifrost you will notice the memory, not the speed.** A model thinks for hundreds of milliseconds, so neither slows it down in a way a person can see. LiteLLM adds that much itself once a hundred answers begin at the same time.
- **LiteLLM is built to grow by more servers.** Its makers advise to [plan about 100 requests per second](https://docs.litellm.ai/docs/benchmarks) for four workers, and ours kept 149 with everything on one machine. Its log was complete and its costs were right.
- **Bifrost lost lines of its log under full load,** thousands of requests a second for minutes. How it does on a calm day we have not measured. Intersection refuses a request it cannot write down.
- **Bifrost wrote every answer anew** at the addresses we called, `/openai` and `/anthropic`, and LiteLLM all but the streamed ones of Claude in Messages. The text and the token counts were whole, only the bytes were different. Bifrost also has [addresses that pass requests through](https://docs.getbifrost.ai/integrations/passthrough.md), which we have not measured.
- **Not measured:** the cost of encryption between the gateway and the provider, Bifrost with PostgreSQL, LiteLLM with Redis, and [the gateway in Rust](https://docs.litellm.ai/blog/rust-messages-native-gateway) that LiteLLM has and you switch on. By its own description it answers requests to Claude in Messages from keys without a budget and leaves the rest to the gateway in Python.

## OpenRouter

OpenRouter is a service, not something you install. You buy credits from it and it pays the providers. Inference costs [what the provider charges](https://openrouter.ai/docs/faq). For the credits there is a [fee](https://openrouter.ai/pricing): 8% on the Business plan, 5.5% on Standard, where it is [at least $0.80 by card and 5% in cryptocurrency](https://openrouter.ai/docs/faq). Sign-in through your own identity provider is [on the Enterprise plan](https://openrouter.ai/pricing).

The two work well together: add OpenRouter as a provider and give your team keys and limits here.

## Choose something else if

- **Your code writes in Chat Completions and you want Claude from Anthropic.** [Bifrost](https://docs.getbifrost.ai/overview.md) and [LiteLLM](https://docs.litellm.ai/docs/enterprise) translate that. Intersection [translates](providers.md#translation) what is written in Messages and Responses.
- **The gateway has to survive the loss of a server.** Intersection is one process with one database file. It restarts by itself within a second, but it does not run on two machines at once. That is planned.
- **You want content checks, tools or cached answers in the gateway.** Content checks are planned, the other two are not.
- **Your company signs in only through SAML.** Intersection supports OpenID Connect.
- **You do not want to run a server.** Take OpenRouter.
- **You need years of production use behind it.** Intersection is new.

## Choose Intersection if

- Your people work in Claude Code, which [loses features when a gateway drops headers or fields it does not know](https://code.claude.com/docs/en/llm-gateway-protocol). When the address names the provider, not a byte of the body changes here.
- You need SSO, projects and an audit log and do not want to buy a license for them.
- You want limits you can rely on. A model without a price is refused under a money limit instead of being counted as free.
