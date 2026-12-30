---
title: A budget for each customer
description: Your service gives every customer a key and a monthly limit
keywords: saas customers tenants resell api key per customer plan billing provisioning
---

# A budget for each customer

You run a service with AI inside. Each customer has a plan: $5 of model use a month on Basic, $50 on Pro. By the end your backend gives every customer a key, and whoever has used up their plan gets no new answers until the next month. Answers that are already running are still paid for, so a customer can cost you [more than the plan](../limits.md#overshoot).

The key stays on your server. The customer never sees it.

1. **Create a project**, say `customers`. Its own limit is your safety net for everybody together.

2. **Create an API token** with the Admin role in [Settings](https://ix.example.com/#settings/tokens). It starts with `ixa_`. Keep it with your backend's other secrets.

3. **When a customer signs up, create a key.** The amount is in billionths of a dollar, so $5 is `5000000000`:

```sh
curl -fsS https://ix.example.com/api/keys \
  -H "Authorization: Bearer $INTERSECTION_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Customer 4821",
    "owner": { "kind": "project", "id": "customers" },
    "limits": [{ "unit": "nusd", "amount": 5000000000, "period": "month" }]
  }'
```

4. **Get its secret and store it encrypted** next to the customer. It is shown once.

```sh
curl -fsS -X POST https://ix.example.com/api/keys/KEY_ID/devices \
  -H "Authorization: Bearer $INTERSECTION_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "name": "backend" }'
```

5. **Call models with that customer's secret.** Everything else in your code stays the same.

6. **When a customer changes plan,** change the limit on the key. When they leave, turn the key off. [All calls](../api.md)

## When a customer runs out {#limit}

The request gets status 402 and the header `x-ix-reason: budget_exceeded`. Go by that header and show your own words, for example "You have used this month's AI allowance. It renews on January 1." Our text names the key and the amount, which is not for your customers.

## What to think about {#notes}

- **The month is a calendar month.** A customer who signs up on the 20th gets the full amount until the 31st and a new one on the 1st. If your billing starts on the day they joined, the periods will not match.
- **A customer can go [over the limit](../limits.md#overshoot),** and the more requests run at once, the further. Leave a margin in the price of the plan.
- **Do your provider's terms allow it?** Reselling access and building it into a product are different things in most contracts.
