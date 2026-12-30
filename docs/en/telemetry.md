---
title: Alerts, metrics and traces
description: Slack and webhooks, Prometheus, OpenTelemetry
keywords: slack webhook alert notification prometheus grafana metrics opentelemetry otlp traces datadog honeycomb langfuse logs json
---

# Alerts, metrics and traces

## Alerts {#alerts}

In [Settings](https://ix.example.com/#settings/notifications), an owner or admin presses **Add channel**, chooses Slack or a webhook, enters its address and picks the events. An owner can also name [a file or a variable](security.md#secrets) that holds the address. **Send a test** is in the menu of the channel.

- A limit has reached 80%, or has run out.
- More than half of a provider's requests are failing, and later, that it has recovered.
- A provider refused its key, or its account has run out of money.
- A key or a project expires in three days.
- The last backup is more than two hours old. One should be made every hour.
- The disk is nearly full.

Each comes once and does not repeat until something changes. Each has a link to the place where it is fixed.

The same stands on [Overview](https://ix.example.com/#overview). Press the cross to hide a line: trouble at a provider for a day, anything else until it changes. Only you stop seeing it, and alerts still go to the channel.

## Prometheus {#prometheus}

Create an [API token](people.md#tokens) with the Viewer role and add this to Prometheus:

```yaml title="prometheus.yml"
scrape_configs:
  - job_name: intersection
    scheme: https
    authorization:
      credentials: ixa_…
    static_configs:
      - targets: ["ix.example.com"]
```

Worth an alert of your own: `ix_overhead_seconds` when the gateway itself gets slow, and `ix_price_missing_total` when models without a price are in use. [All metrics](reference.md#metrics)

## OpenTelemetry {#otel}

Any receiver that takes OTLP over HTTP will do: the OpenTelemetry Collector, Grafana, Datadog, Honeycomb, Langfuse.

1. In [Settings](https://ix.example.com/#settings/telemetry), enter its address. Leave out `/v1/traces` at the end.
2. Put the receiver's key into **Headers**, the way its manual shows it for `OTEL_EXPORTER_OTLP_HEADERS`. If you later change the host, port or scheme of the address, enter the headers again: the old ones are erased.
3. Press **Send a test**. One trace should arrive.

For [Langfuse](https://langfuse.com/docs/opentelemetry/get-started) the address and the headers are:

```text
https://cloud.langfuse.com/api/public/otel
Authorization=Bearer sk-lf-…,langfuse-project-id=…,x-langfuse-ingestion-version=4
```

Every request becomes one trace. When a key is refused more than 60 times in a minute for the same reason, the rest are only counted. So are its lists of models. If your program sends `traceparent`, the request joins its trace. The fields follow the [GenAI conventions](https://opentelemetry.io/docs/specs/semconv/gen-ai/). Some have names of their own:

| Field | What it holds |
|---|---|
| `gen_ai.usage.cost` | Cost in dollars |
| `ix.request.id` | The number to search for in the console |
| `ix.status` | How the request ended |
| `ix.key.name`, `ix.project.name` | Key and project |
| `ix.provider.id` | Provider |
| `ix.billing` | How the provider is paid |
| `ix.retries` | How many attempts failed before this answer |

If the provider did not report something, the field is missing. It is never zero instead.

The text of requests is not sent, unless the key is being recorded and you have allowed it separately.

**Audit log.** It goes to the same receiver as logs, starting with what is done after you switch this on. Receivers that take only traces, such as Langfuse, do not get it.

**If the receiver is down,** Intersection keeps trying, and the reason is shown under the address. Up to 10,000 requests wait, then the oldest are dropped and counted in `ix_exports_lost_total`. The audit log waits as long as it has to. Requests to models do not notice.

## Log {#log}

Intersection writes one line of JSON per request to standard output, without texts or secrets. When a key is refused more than 60 times in a minute for the same reason, the rest get no line. `docker logs intersection` shows it, and any log collector can read it.
