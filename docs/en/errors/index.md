---
title: Why a request failed
description: Every cause of a refusal or a failure, and what to do about it
keywords: error refused refusal not working failure code 400 401 402 403 404 413 426 429 500 502 503 504 529
---

# Why a request failed

Look at the error text. Is there a link to `https://ix.example.com` in it?

**There is a link.** Intersection answered. Open the link or send it to an owner: the cause is there, along with the way to fix it. The code stands at the end of the link.

![A refused request in the console: Data labelling used 104,310 of 100,000 tokens this hour, it works again at 16:00, and a button raises the limit](../../screens/refusal.webp)

If the same key is refused again and again, Requests keeps the first 60 of a minute for each reason. The last one says how many more there were.

**There is no link.** These are the words of [the provider](#provider), or [the answer broke off](#broken). To find the request, paste the whole error text into the search in [Requests](https://ix.example.com/#requests).

**The program cannot connect.** The request never reached Intersection. Open `https://ix.example.com` in a browser on the same computer. If it does not open either, check your VPN and the address.

## Key {#key}

<!-- gen:reasons key -->

| Code | What happened | What to do |
| --- | --- | --- |
| [`key_required`](key_required.md) | The request has no key | Connect the program again, or set its key |
| [`ambiguous_key`](ambiguous_key.md) | The request has two different keys | Leave only one key |
| [`key_not_found`](key_not_found.md) | The key is unknown | Connect the computer again |
| [`key_inactive`](key_inactive.md) | The key is turned off | Ask to have it turned on |
| [`key_expired`](key_expired.md) | The key has expired | Ask to have it extended |
| [`owner_suspended`](owner_suspended.md) | The person has lost access | Restore the person, or give the program a key of its own |
| [`owner_blocked`](owner_blocked.md) | The person or project is blocked | Ask why, then have it unblocked |
| [`project_expired`](project_expired.md) | The project has ended | Ask to have the project extended |

<!-- /gen -->

## Address, project and models {#access}

<!-- gen:reasons access -->

| Code | What happened | What to do |
| --- | --- | --- |
| [`path_not_found`](path_not_found.md) | There is nothing at this address | Correct the base address in the program |
| [`websocket_not_supported`](websocket_not_supported.md) | WebSocket is not supported | Usually nothing, the program falls back by itself |
| [`project_not_found`](project_not_found.md) | The project does not match | Correct the short name in x-ix-project |
| [`provider_blocked`](provider_blocked.md) | This provider is closed to the key | Use an allowed provider or ask to have it opened |
| [`body_too_large`](body_too_large.md) | The request is too large | Send fewer or smaller files |
| [`background_unsupported`](background_unsupported.md) | Background work is not supported | Send it without background and stream the answer |
| [`model_unreadable`](model_unreadable.md) | The model cannot be read | Correct the request body |
| [`model_not_found`](model_not_found.md) | No provider has this model | Correct the name, or have the provider added |
| [`model_blocked`](model_blocked.md) | This model is closed to the key | Use an allowed model or ask to have it opened |
| [`format_unsupported`](format_unsupported.md) | The provider speaks another format | Leave that part out or choose another model |

<!-- /gen -->

## Limits {#limits}

<!-- gen:reasons limit -->

| Code | What happened | What to do |
| --- | --- | --- |
| [`busy`](busy.md) | Intersection is busy | Try again in a few seconds |
| [`model_unpriced`](model_unpriced.md) | The model has no price | Set a price for the model |
| [`budget_exceeded`](budget_exceeded.md) | The money limit has run out | Wait until it starts again, or have the limit raised |
| [`token_limited`](token_limited.md) | The token limit has run out | Wait until it starts again, or have the limit raised |
| [`rate_limited`](rate_limited.md) | The limit for this minute has run out | Usually nothing, the program waits for the next minute by itself |

<!-- /gen -->

## Provider {#provider}

<!-- gen:reasons provider -->

| Code | What happened | What to do |
| --- | --- | --- |
| [`provider_not_configured`](provider_not_configured.md) | The provider is not set up | Use another provider; an owner has to add the key |
| [`provider_busy`](provider_busy.md) | The provider has no free place | Wait a second, the program does it by itself |
| [`provider_unreachable`](provider_unreachable.md) | The provider cannot be reached | Try again in a minute |
| [`provider_timeout`](provider_timeout.md) | The provider went silent | Ask for a streamed answer, then try again |
| [`provider_rejected`](provider_rejected.md) | The provider rejected the request | Read the provider's answer and fix the request |
| [`provider_auth`](provider_auth.md) | The provider refused our sign-in | An owner has to replace the provider's key |
| [`provider_limit`](provider_limit.md) | The provider's limit has run out | Wait, or use another provider |
| [`provider_failed`](provider_failed.md) | The provider had an error | Try again later, or use another provider |

<!-- /gen -->

## The answer broke off {#broken}

The provider may already have charged for what it did. Sending the request again is a new request, so you can pay for it twice.

<!-- gen:reasons broken -->

| Code | What happened | What to do |
| --- | --- | --- |
| [`stream_broken`](stream_broken.md) | The answer broke off at the provider | Send the request again |
| [`client_left`](client_left.md) | The program disconnected | Usually nothing |
| [`stopped`](stopped.md) | The answer was stopped here | Ask why it was stopped |
| [`interrupted`](interrupted.md) | Intersection stopped during the answer | Send the request again |

<!-- /gen -->

## Whether to try again {#retry}

Of our refusals, three may pass on a second try: [`busy`](busy.md), [`provider_unreachable`](provider_unreachable.md) and [`provider_timeout`](provider_timeout.md). The last two may be charged twice. The rest will not pass until someone fixes the cause.

In your own program, go by the code and not by the English text: [What to do with an error](../backend.md#errors).
