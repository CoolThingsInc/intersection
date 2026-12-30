---
title: Providers and models
description: Add a provider, choose which one answers, name your own models
keywords: provider account preset compatible address alias fallback model name price anthropic openai gemini azure openrouter bedrock mistral deepseek groq
---

# Providers and models

A provider is whoever answers the request: Anthropic, OpenAI, a server of your own. You add it once in [Providers](https://ix.example.com/#providers), and every key can use it.

![The list of providers: whether each one works now, how it did in the last 24 hours, requests, time to the first token and cost](../screens/providers.webp)

## Add one {#add}

Choose it from the list and paste its API key. [Which providers are in it](#formats)

Not in the list? Choose **Any other address** and enter it. Any API that speaks like OpenAI, Anthropic or Gemini will do, [your own server](recipes/local-models.md) included.

**Check** sends a real request and says in words what is wrong: the key was refused, there is no such address, the certificate does not match. If a model has to answer to prove the key, it asks a cheap one, and at most three of them.

For Azure, paste the address as its portal shows it. Its models are your deployments, under the names you gave them.

Is your own server off right now? Press **Add anyway**. Until it answers, Intersection assumes that it speaks Chat Completions and Embeddings. Then it finds the real formats and models by itself, at the latest ten minutes after the server has started, and the provider's page says what is different.

The key is encrypted and never shown again. If you keep secrets elsewhere, an owner can enter where to read it from instead: `env:OPENAI_API_KEY` or `file:/run/secrets/openai`. Admins enter the key itself. [Which places are allowed](security.md#secrets)

If you move a provider to another server, its accounts say **Needs its key again**: a different host, port or scheme in the address erases the saved keys, for owners too. The console asks for them at once. Its models are forgotten too and read again from the new server. A different path on the same server keeps both.

One provider can have [several accounts](recipes/accounts.md), and each account can be [open for only some models](recipes/accounts.md#models).

## Which provider answers {#choose}

The model's name decides, in this order:

1. **An alias** you created, such as `fast`.
2. **A provider in front of the name**, `openai/gpt-6.3-astra`. The model goes to the provider without the `openai/`.
3. **A bare name**, `claude-opus-5-6`. A provider that has this model and understands the request answers it. If there are several, the one that [spells the name](#names) most like you goes first, and among equals the one higher in your list. To change the order, use **Move up** and **Move down** in the menu of a provider.

**With a bare name, the next provider that has the same model stands in** when the first one turns the request away and cannot have started working. [When exactly](recipes/accounts.md#move)

A request never moves by itself from where the model is free, or covered by a subscription, to where it is paid by usage. A model without a known price counts as paid. If you want such a move, name both in [an alias](#alias).

If nobody has the model, but only one provider understands the request, it goes there: the model may be new. Otherwise the program gets [`model_not_found`](errors/model_not_found.md), with similar names if there are any.

A provider named in the address, `https://ix.example.com/anthropic/v1/…`, is the only one that gets the request, and nothing in it is changed.

`https://ix.example.com/v1/models` lists the aliases and models a key may use, and says of each what is known: its formats, how much fits into it, its levels of reasoning, its price. A model that none of your accounts may use is not on it. A program that lists models the way Anthropic does gets only those that [Messages suits best](#native).

## Spelling of a model's name {#names}

Providers write the same model differently. Four differences do not matter:

| Difference | You write | It finds |
|---|---|---|
| Date at the end | `gpt-6.1` | `gpt-6.1-2026-05-01`, and the other way round |
| Capitals | `Qwen4-Max` | `qwen4-max` |
| Dot or dash in the version | `claude-opus-5.6` | `claude-opus-5-6` |
| Maker in front | `gpt-oss-120b` | `openai/gpt-oss-120b` |

Beyond that Intersection does not guess, because a guess would spend your money. `:free` is part of the name: `gpt-oss-120b` does not find `gpt-oss-120b:free`, nor the other way round.

If a provider has models of two makers under that name, it is not asked. When nobody else has the model, the refusal names both.

## Names of your own {#alias}

An [alias](https://ix.example.com/#providers/aliases) is a name your programs use instead of a model. `fast` can point to a small OpenAI model today and to another one tomorrow, and no program needs to change.

You can list spare models after the first. They are tried in order when the first turns the request away and cannot have started working. [When exactly](recipes/accounts.md#move)

To move only a part of the work, turn on **Share conversations between them** and give each model a number: 80 and 20 send every fifth conversation to the second. One conversation stays with one model, so the provider's cache keeps working. A request that names no conversation is drawn by itself. With 0 a model only stands in for the others.

- They may come from makers with different formats: the request is [translated](#translation) for those that need it, and goes unchanged to the others.
- Access and limits are checked for all of them beforehand, so a spare model is no way around a limit.
- The answer names the model that really answered.
- Aliases work at `https://ix.example.com` and `https://ix.example.com/v1`, not when the address names a provider.

## A model of another maker {#translation}

Claude Code works with GPT and Codex with Claude, and both work with models whose provider speaks nothing but Chat Completions. There is nothing to switch on.

| Your program writes in | It can reach a model that is served in |
| --- | --- |
| Messages: Claude Code | Messages, Responses, Chat Completions |
| Responses: Codex | Responses, Messages, Chat Completions |
| Chat Completions | Chat Completions |

- **Whoever reads your format comes first.** Only when no provider of the model does, the request is translated.
- **Tools, pictures, streams and the model's own reasoning come through.** The reasoning goes back to the model with the next request, so it does not have to think everything over again.
- **What has no counterpart is left out if the answer is the same without it,** a web search that the model may use, for one. The request in the console names it under **Translated**.
- **Otherwise the request is refused** as [`format_unsupported`](errors/format_unsupported.md), and the message names the part.
- Counting tokens is not translated, because another maker counts them differently.

Claude Code and Codex know only the models of their own maker. Choose another one under **Connect**, and the line that sets them up tells them its name and how much it can hold.

## Formats {#formats}

Your request goes unchanged to a provider that reads its format. When nobody who has the model does, Intersection [translates](#translation).

<!-- gen:formats -->

| Provider | Formats | How you pay |
| --- | --- | --- |
| Anthropic | Messages | Per request |
| OpenAI | Responses, Chat Completions, Embeddings, Images, speech, transcriptions | Per request |
| Google Gemini | Gemini, Chat Completions, Embeddings, Images | Per request |
| Azure OpenAI | Responses, Chat Completions, Embeddings, Images | Per request |
| Amazon Bedrock | Messages, Responses, Chat Completions | Per request |
| Vertex AI | Messages, Gemini, Chat Completions | Per request |
| OpenRouter | Messages, Responses, Chat Completions, Embeddings, Images, speech, transcriptions, rerank | Per request |
| Mistral | Responses, Chat Completions, Embeddings, speech, transcriptions | Per request |
| DeepSeek | Messages, Responses, Chat Completions | Per request |
| xAI | Responses, Chat Completions, Images | Per request |
| Groq | Responses, Chat Completions, speech, transcriptions | Per request |
| Together | Messages, Responses, Chat Completions, Embeddings, Images | Per request |
| Fireworks | Messages, Responses, Chat Completions, Embeddings, rerank | Per request |
| Cerebras | Chat Completions | Per request |
| NVIDIA NIM | Chat Completions, Embeddings | Free |
| OpenCode Go | Messages, Responses, Chat Completions, Embeddings | Subscription |
| CLIProxyAPI | Messages, Responses, Chat Completions, Images, Gemini | Subscription |
| Ollama | Messages, Responses, Chat Completions, Embeddings | Free |
| vLLM | Messages, Responses, Chat Completions, Embeddings | Free |
| LM Studio | Messages, Responses, Chat Completions, Embeddings | Free |

<!-- /gen -->

CLIProxyAPI is a program you run yourself, for plans such as Claude Max or ChatGPT Plus. [When not to use it](recipes/subscriptions.md)

### Which format suits a model {#native}

A provider often offers one model in several formats, but it was made for one of them. Asked in another, it can lose something on the way, such as its own reasoning from one step to the next. So Intersection knows the format of every model, and [the settings for your programs](connect.md) go by it.

What the maker of the model recommends counts first, if this provider offers it: Claude in Messages and GPT in Responses, even when both come from OpenRouter or from one gateway of your company. This is refreshed together with the [prices](#prices). A model that nobody knows is asked in Chat Completions.

**Only you know what is behind a name of your own**, such as the deployment `prod-chat` in Azure. Open the provider and press **Change** beside **Native formats**. A rule is for one model or for a pattern such as `prod-*`, and the first that fits decides. For a single model there is also **Change format** in its menu in [Models](https://ix.example.com/#providers/models).

This forbids nothing: a program may still ask for a model in every format of its provider. **Cannot be used here** beside a model means that it needs a format that this provider, or Intersection, does not speak.

## A way of its own {#way}

Most providers need none of this. It is under **More** when you add a provider, and later under **Connection**, **Change**.

- **Proxy.** One provider can have a proxy of its own, or none while everything else goes through [the proxy of the gateway](security.md#proxy). Write `http://name:password@proxy.example.com:3128` or `socks5://…`. The password is stored encrypted and not shown again.
- **Requests at once.** For a server of your own that cannot take many. When all places are taken, the request goes to the next provider that has the model, or to the next one of the [alias](#alias). If there is nobody, the program gets [`provider_busy`](errors/provider_busy.md), HTTP 429, and tries again by itself.
- **Headers.** They go along with every request to this provider, such as `OpenAI-Organization`. If a program sends the same header, yours is taken. Everybody who can see the provider can see them, so keys do not belong here.

If the address begins with `http://`, a proxy can read what passes through it. When you set one, the keys of this provider are erased and have to be entered again.

## Keys that do not last {#tokens}

Some gateways inside a company give nobody a lasting key. A program signs in there with a client ID and a secret and gets a key for an hour. Where you enter the API key, press **Use a client ID instead** and fill in the token address, the client ID, its secret and, if it is asked for, the scope. This is the OAuth 2.0 client credentials grant.

The gateway gets the first key itself and a new one halfway through its time, so requests do not wait for it. These keys are only ever in memory. All four fields are stored encrypted as one secret: to change one of them, enter them all again. **Test** repeats what the token address has answered.

The key goes to the provider as `Authorization: Bearer`. In a variable or a file the same thing is written as `{"token_url":"…","client_id":"…","client_secret":"…","scope":"…"}`. There you can also give an `audience`.

## Amazon Bedrock without a key {#bedrock}

Many companies give out no lasting keys for Bedrock. When you add it, choose under **Sign in with**:

- **An access key of IAM.** The gateway makes short keys for Bedrock out of it, each good for up to 12 hours.
- **The role of this machine.** For a gateway that runs on EC2, ECS or EKS. Nothing has to be entered or replaced. Only an owner can choose it, because it lends out what the machine may do.

With either you can name a role to take on, also one in another account. The region is taken from the address.

The role needs these permissions: `bedrock:InvokeModel`, `bedrock:InvokeModelWithResponseStream` and `bedrock:CallWithBearerToken`. If one is missing, **Test** repeats what Amazon says about it.

In a variable or a file, write `{"cloud":"aws"}` for the role of the machine. You can add `role_arn`, `external_id`, `region`, or `access_key_id` with `secret_access_key`.

On EC2 a container is one step further from the machine: set the hop limit of the instance metadata to 2, or the gateway finds no role.

## Vertex AI of Google Cloud {#vertex}

Choose **Vertex AI** and enter the address with your project and its place:

```text
https://aiplatform.googleapis.com/v1/projects/PROJECT/locations/global
https://aiplatform.us.rep.googleapis.com/v1/projects/PROJECT/locations/us
https://us-east5-aiplatform.googleapis.com/v1/projects/PROJECT/locations/us-east5
```

The place decides the price as well: outside of `global` most models cost a tenth more, and the gateway counts that.

Under **Sign in with** there are two ways:

- **The key of a service account.** Google gives it as a file in JSON. Paste all of it. The gateway gets keys for an hour with it.
- **The account of this machine.** For a gateway on Compute Engine or in GKE, also with Workload Identity. Nothing has to be entered. Only an owner can choose it. In a variable or a file, write `{"cloud":"google"}`.

The account needs the role **Agent Platform User** (`roles/aiplatform.user`), and each model of Claude has to be enabled in the project. **Test** repeats what Google says when something is missing.

Claude answers there in Messages, so it works in Claude Code and, [translated](#translation), in Codex. Gemini answers in its own format and in Chat Completions. Vertex AI has no list of models: name them in full, `vertex-ai/claude-opus-5-6`, or make an [alias](#alias).

## Prices {#prices}

Prices come with Intersection and are refreshed once a day. We make the [list](https://github.com/CoolThingsInc/intersection/blob/prices/prices.json) from [models.dev](https://models.dev), an open database of models. A model that is new there has its price here within two days, without an upgrade. You can turn the refresh off in [Settings](https://ix.example.com/#settings). A list that looks broken is not accepted. Neither is a single price that is ten times higher or lower than the day before, or than the one that came with your version: the old one stays, and the page of models says so.

If a new model has no price yet, [set one yourself](https://ix.example.com/#providers/models) or choose **Same as another**. It gives way to the real price as soon as that appears. For your own server, open its page, press **Change** under Connection and choose how it is **Paid**: free, or by usage with prices you set yourself.

**For a gateway to other people's models**, such as LiteLLM, New API or CLIProxyAPI, we have no price list. There a model costs what its maker charges. A new provider is set up like that. To change it, press **Change** under Connection and choose under **Prices**.

## Remove a provider {#remove}

Its key is erased at once, and requests to it are refused. Past requests and spending stay.
