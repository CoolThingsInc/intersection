---
title: Connect a backend or a bot
description: Address and key, model names, errors, broken answers and timeouts
keywords: server sdk api environment variables openai anthropic python typescript vercel ai retry timeout stream images embeddings base url rotate key secret
---

# Connect a backend or a bot

Create a key that belongs to your project. In the window **Connect**, on the tab **API key**, copy the key itself, a finished `curl` command, or the two variables for your library: the address and the key. If the key is already in use, press **Show the key** first. With an official SDK that is all: the code does not change.

<!-- tabs:sdk -->

**OpenAI**

```sh
OPENAI_BASE_URL="https://ix.example.com/v1"
OPENAI_API_KEY="sk-ix-…"
```

**Anthropic**

```sh
ANTHROPIC_BASE_URL="https://ix.example.com"
ANTHROPIC_API_KEY="sk-ix-…"
```

**Gemini**

```sh
GOOGLE_GEMINI_BASE_URL="https://ix.example.com"
GEMINI_API_KEY="sk-ix-…"
```

With the provider in the address, `https://ix.example.com/gemini`, it works too. Both hold for Google's current libraries, `@google/genai` and `google-genai`, without setting an API version.

**Vercel AI SDK**

The Anthropic address ends in `/v1` here too, unlike in Anthropic's own SDK.

```ts
const anthropic = createAnthropic({ baseURL: 'https://ix.example.com/v1', apiKey: 'sk-ix-…' })
const openai = createOpenAI({ baseURL: 'https://ix.example.com/v1', apiKey: 'sk-ix-…' })
```

<!-- /tabs -->

Put the secret with your product's other secrets. If you lose it, [copy it again](keys.md#copy) from the list of keys. You do not need to name the project, because the key belongs to it.

Use a separate key for each environment: Shop production, Shop staging. You then see the cost of each, and a [limit](limits.md) on the staging key stops a mistake in tests early. If the project has a limit too, both keys share it, so tests can use up what the live product needs. To keep the budgets apart, give staging a project of its own.

## Check {#check}

This asks Claude in Messages, so it needs a provider such as Anthropic. It is a real request and costs a little.

```sh test expect="message_stop"
curl -fsS -N https://ix.example.com/v1/messages \
  -H "Authorization: Bearer sk-ix-…" \
  -H "Content-Type: application/json" \
  -H "anthropic-version: 2023-06-01" \
  -d '{
    "model": "claude-haiku-5-5",
    "max_tokens": 100,
    "stream": true,
    "messages": [{ "role": "user", "content": "ping" }]
  }'
```

## Which model to name {#model}

The provider follows from the model's name:

- `claude-haiku-5-5`: the model alone. If several providers have it, [the order in the console](providers.md#choose) decides, and the next one can stand in;
- `openai/gpt-6.3-astra`: the provider, then the model, when it has to be this provider;
- `fast`: an alias somebody created in the console. It can be pointed at another model later, without a release.

You can also put the provider in the address, as in `https://ix.example.com/anthropic/v1/messages`. Then the body reaches the provider without a single byte changed. Use this for calls the common address does not know.

Write in the format of the model you use most, and it gets every request unchanged. Requests in Messages and Responses also reach models of other makers: Intersection [translates them](providers.md#translation). Requests in Chat Completions are not translated.

A body that begins with `{` always goes out as `application/json`, whatever your program calls it. So `curl -d` works without that header too.

## What to do with an error {#errors}

First see whether the answer has an `x-ix-reason` header. If it does, Intersection answered, and the header holds a code that never changes. If it does not, these are the provider's words.

| Code or status | Whose answer | What to do |
|---|---|---|
| `busy`, `provider_unreachable`, `provider_timeout` | Intersection | Try again with growing pauses. After the last two you may pay twice |
| Any other code | Intersection | Do not repeat. Log the text and tell an owner |
| 429, 5xx | Provider | Try again. If there is a `retry-after`, wait that long |
| 401, 403 | Provider | Do not repeat. [Your key is fine](errors/provider_auth.md), tell an owner |
| 400, 404 and others | Provider | Do not repeat, fix the request |

The Anthropic and OpenAI SDKs already work this way, with two more attempts where it makes sense.

Show the text of a refusal to developers, not to your users: it names the key and the amount. Decide by the code, because the wording may change.

<!-- tabs:language -->

**TypeScript**

```ts
try {
  await openai.responses.create({ model, input })
} catch (error) {
  if (!(error instanceof OpenAI.APIError)) throw error
  const reason = error.headers?.get('x-ix-reason')
  if (reason === 'budget_exceeded') return pauseUntilTomorrow()
  log.error({ reason, request: error.headers?.get('x-ix-request-id') }, error.message)
  throw error
}
```

**Python**

```python
try:
    client.responses.create(model=model, input=text)
except openai.APIStatusError as error:
    reason = error.response.headers.get("x-ix-reason")
    if reason == "budget_exceeded":
        return pause_until_tomorrow()
    log.error("%s %s %s", reason, error.response.headers.get("x-ix-request-id"), error.message)
    raise
```

<!-- /tabs -->

Successful answers have `x-ix-request-id` as well. Write it to your log, and the request can be found in the console by that number.

All codes: [Why a request failed](errors/index.md)

## Wait for the end of the answer {#end}

A streamed answer is complete only when its last event has arrived: `message_stop` in Messages, `response.completed` in Responses, `[DONE]` in Chat Completions.

If the provider breaks off, Intersection closes the connection too and adds nothing. The SDK throws a connection error, not a refusal with a code. Asking again is a new request, and it is paid for again.

## How long to wait {#timeouts}

Intersection waits 15 minutes for the answer to start, and as long for each next piece. Your program usually gives up sooner.

- **The [Anthropic](https://platform.claude.com/docs/en/api/sdks/typescript) and [OpenAI](https://github.com/openai/openai-node#timeouts) SDKs** wait 10 minutes. `fetch` in Node.js closes the connection [after 5 minutes of silence](https://github.com/nodejs/undici/blob/main/docs/docs/api/Client.md).
- **A model that reasons for a long time** can be silent for minutes. Ask for a streamed answer and raise the timeout.
- **An image** can take two minutes, and not a byte arrives while it is being drawn.
- **A large request over a slow line** has 30 seconds to arrive and 20 more for every megabyte that has come, with no pause longer than 10 seconds. 50 KB a second is always enough. A slower one gets the number 408.

## Images {#images}

Every retry draws and charges for a new image. Turn retries off: `maxRetries: 0` in TypeScript, `max_retries=0` in Python.

An answer can weigh several megabytes. Check that your proxy and your log can take it.

## Speech, transcription and reranking {#sound}

The calls are the ones that OpenAI and Cohere made common. The model is named as everywhere else, and an alias works too:

| Call | What it does |
|---|---|
| `POST /v1/audio/speech` | Reads a text aloud |
| `POST /v1/audio/transcriptions` | Writes down a recording |
| `POST /v1/audio/translations` | Writes it down in English |
| `POST /v1/rerank` | Sorts documents by how well they answer a question |

```bash
curl https://ix.example.com/v1/audio/transcriptions \
  -H "Authorization: Bearer $IX_KEY" \
  -F model=openai/whisper-1 -F file=@meeting.m4a
```

In the OpenAI SDK these are `audio.speech`, `audio.transcriptions` and `audio.translations`. For Cohere, add a provider with **Any other address** and `https://api.cohere.com/v2`.

A recording may weigh up to 64 MB here, and usually less at the provider. [How it is billed](usage.md#sound)

## Exact cost in Chat Completions {#usage}

When the answer is streamed, the provider reports tokens only if you ask:

```json
{ "stream": true, "stream_options": { "include_usage": true } }
```

In the Vercel AI SDK with `openai-compatible`, this is `includeUsage: true`. Without it the request passes, but its cost stays unknown and [limits are charged an estimate](usage.md#marks).

One more chunk with empty `choices` then comes at the end. Make sure your code accepts it.

## Change the secret without stopping {#rotate}

1. Press **Connect** on the same key once more, then **Add another secret**. You get a second secret, and the old one keeps working.
2. Release your product with the new secret.
3. On the page of the key, under Devices, press **Disconnect** next to the old one.
