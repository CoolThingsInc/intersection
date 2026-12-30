---
title: Intersection
description: "HTTP gateway for LLM APIs: access keys, limits, usage records and single sign-on"
keywords: gateway llm proxy what is start overview self-hosted free cost price paid license
---

# Intersection

Intersection is an HTTP gateway for LLM APIs. For each request, it checks the access key and the limits, forwards the request to a provider such as Anthropic or OpenAI, and records who sent it, the tokens used and the cost.

It is intended for installations where several people or programs share access to models: teams that use Claude Code or Codex, companies with several products, and services that set a budget for each customer.

It runs as one container on a single server and stores its data in one volume. The license is Apache-2.0.

> [!WARNING]
> Intersection has not had an external security audit, and it does not serve HTTPS. Read [Security](security.md) before you use it in production, and set up a [reverse proxy](proxy.md) before you allow remote access.

## Start

```sh
docker run -d --name intersection -p 127.0.0.1:8080:8080 -v intersection:/data ghcr.io/coolthingsinc/intersection
```

The [quick start](quick-start.md) covers the steps from this command to the first request.

![The Overview page of the console: alerts, cost by day and by model, requests in progress](../screens/overview.webp)

## Features

| Feature | Description |
|---|---|
| [Access keys](keys.md) | Issued to a person or a project. A key can be turned off separately. Provider keys stay on the server |
| [Limits](limits.md) | Cost, tokens or requests, on a key, a person or a project. When a limit is reached, new requests are refused and running ones are completed |
| [Usage](usage.md) | Tokens and calculated cost by person, project, key and model |
| [Error messages](errors/index.md) | A refusal by a limit names the limit, the amount and the time it resets |
| [Sign-in](sso/index.md) | Password or OpenID Connect: Google, Microsoft Entra, Okta and others |
| [Providers](providers.md) | Several accounts and providers, with a switch to another one when a request is turned away |
| [Alerts and metrics](telemetry.md) | Slack, webhooks, Prometheus, OpenTelemetry |

## Not supported

- Clustering: the gateway runs on one server
- [Background requests](errors/background_unsupported.md) and batch jobs
- [WebSocket](errors/websocket_not_supported.md)
- Content filtering, response caching and MCP
- SAML

[Comparison with other gateways](compare.md)

## Next steps

- [How it works](how-it-works.md): people, projects, keys and limits in one example
- [Connect Claude Code, Codex, omp or OpenCode](connect.md)
- [Connect a backend or a bot](backend.md)
- [Install on a server](install.md)
- [Find the cause of an error](errors/index.md)
