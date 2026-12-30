---
title: Several products and bots
description: A key for each environment, a budget for each product, a spare model
keywords: backend production staging bot service project key fallback alias environment
---

# Several products and bots

You have a shop, a support bot and a nightly report, all calling models. By the end you know what each one costs, a bug in one cannot spend the money of another, and you can change the model without a release.

1. **Create a project for each product.** `shop`, `support`, `report`.

2. **Make a key for each environment.** Shop production and Shop staging are two keys of one project. A loop in staging then runs into the limit of its own key. If you set a limit on the project as well, both keys share it. Never run a service on a personal key: it stops when that person is suspended.

3. **Set limits.** A small daily one on staging. On production, a monthly one with room to spare, because when it runs out the product stops. Turn on [notifications](../telemetry.md) so you hear about it at 80% and not at 100%.

4. **Give the model a name of your own.** Create an alias, say `support-chat`, that points to a model, and use it in the code. To try a new model you change the alias, not the product. An alias can also list spare models for when the first cannot be reached.

5. **Set two variables and release.** The address and the key. [Which ones](../backend.md)

## Check that it works {#check}

Send a request from staging and open it in [Requests](https://ix.example.com/#requests). The key should be the staging one and the project should be right.

Then see what your product does with a refusal: set the staging limit to one cent and use the product until it runs out. People should see your own message, not ours, which names the key and the sum. [What to do with an error](../backend.md#errors)

## A spare model from another provider {#fallback}

A spare from another maker works too if your product writes in Messages or Responses: Intersection [translates](../providers.md#translation) for it. GPT can stand in for Claude in the same code. If your product writes in Chat Completions, the spare has to read that format.

If both providers have the same model, its bare name is enough: [the next provider stands in](../providers.md#choose) by itself. You need an alias for a different model as the spare, or to go from where the model is free to where it is paid.
