---
title: Cost and analytics
description: Who spent what, how the cost is worked out, and why it differs from the bill
keywords: usage spend statistics csv export report price tokens cache subscription invoice estimated analytics who spent money
---

# Cost and analytics

The [Usage](https://ix.example.com/#usage) page in the console adds up spending by person, project, key, model and provider, and downloads it as CSV. A Member sees only their own; an Owner, an Admin and a Viewer see everybody's.

![Usage of a month by person: cost, requests, tokens, the share read from cache and the time to the first token](../screens/usage.webp)

## How the cost is worked out {#cost}

The provider says how many tokens it used. Intersection multiplies them by that model's prices. Alice's request looked like this:

| Tokens | Count | Price per million | Cost |
|---|---:|---:|---:|
| Input | 1,204 | $4.00 | $0.004816 |
| Read from cache | 88,310 | $0.20 | $0.017662 |
| Written to cache | 2,048 | $5.00 | $0.010240 |
| Output | 912 | $20.00 | $0.018240 |
| **Total** | **92,474** | | **$0.050958** |

Prices for `claude-opus-5-6` come from [Anthropic's price list](https://platform.claude.com/docs/en/about-claude/pricing), read on 24 December 2026.

Tokens read from cache cost a twentieth of the price here. Without the cache this request would have cost $0.38. That is why agents look cheap while the cache works, and suddenly expensive when it does not.

## Cost is not the same as the bill {#money}

Next to the cost you see how the provider is paid:

<!-- gen:billing -->

| How you pay | Cost shown | Bill |
| --- | --- | --- |
| Per request | At the provider’s prices | About the same |
| Subscription | What the same work would come to at list prices | Only the price of the subscription |
| Free | $0 | None |

<!-- /gen -->

If you pay for a subscription, the cost shows what the same work would come to at list prices. It is how you compare people and projects, and how you see whether the subscription pays off. The bill stays the price of the subscription.

For providers paid per request, the cost should be close to the bill. A discount you negotiated, taxes and services outside the gateway will make a difference.

## Speech, transcription and reranking {#sound}

These are not always billed by the token:

- **By the letter.** Most voices. Intersection counts the letters in the request, so the cost is exact.
- **By the minute.** Most transcription. The provider says how long the recording was. If it does not, Intersection reads the length from the file, and the cost carries ≈.
- **By the token or by the search.** Newer voices and transcription, and reranking. The provider says how many.

The cost stays unknown for a voice billed by the token when the answer is plain sound, and for a WebM recording whose length the provider does not say. Limits are charged an estimate then. Minutes and letters do not count towards a limit in tokens, so use one in dollars.

## Marks next to a number {#marks}

- **Unknown.** The provider did not report usage, usually because the program left before the end. The request then shows no tokens and no cost, but its limits are charged an estimate: about four bytes of text to a token. So breaking off answers does not get around a limit.
- **No price.** The model has no price. The tokens are counted, but the cost is unknown, which is not the same as $0. **Set a price** next to it, and later requests have a cost.
- **≈** The cost is close but not exact: the provider left out something that changes the price, or the price is [borrowed from another model](providers.md#prices).

## Find what costs the most {#find}

1. Choose the period, then **People** or **Projects**.
2. Click the first row, the most expensive one. Its models appear below it.
3. Click the number of requests in that row. They open in Requests. Click **Cost** above the list, and the most expensive ones come first. To see which session or program they came from, choose a group beside the filter.

What usually turns up: an expensive model doing simple work, a cache that never gets read, or a loop that sends the same thing all night. For the last one, set a [daily limit](limits.md) on the key.

## What to know before you compare numbers {#compare}

- Spending is dated by when the request started. An answer that began before midnight belongs to the day before.
- A person and a project can show [the same request](how-it-works.md#who-pays). Do not add them together.
- A deleted key keeps its history.
- Requests that Intersection refused cost nothing and are not counted here. [Where to find them](errors/index.md)
- A new price applies to new requests. The past is not recounted.
