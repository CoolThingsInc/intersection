# Usage and cost

How the gateway reads what an answer used, turns it into tokens that can be added up, and finds their price. What the sums do to a limit, and where the price list comes from, is in [Limits](limits.md). What people see of it is in the [documentation](../docs/en/usage.md).

| Part | Code |
|---|---|
| Feeding the answer in, bodies and event streams | `ix/src/usage/usage.blood` |
| Walking the JSON without building it | `ix/src/usage/scan.blood` |
| Which key in whose JSON means what | `ix/src/usage/place.blood` |
| What has been said so far | `ix/src/usage/notes.blood` |
| Arithmetic of each provider, the final reading | `ix/src/usage/reading.blood` |
| From a reading to an amount | `ix/src/price/price.blood`, function `Book.bill` |
| Rows of prices and how one is chosen | `ix/src/price/rates.blood` |
| Examples with exact sums | `tests/vectors/usage.json`, for sound `sound_tests.blood` in both folders |

## Reading beside the stream

Every answer has an observer, which looks at each piece after it has been handed to the client. The observer never changes a byte, and a counter it misses spoils only the count.

- **One thing it says does reach the client.** Some providers end an answer by closing the connection, and that looks the same when they break it off. The gate then asks the observer whether the answer was complete. If not, the client's stream is broken off too, because a clean end would look like success.
- **It reads the provider's own words,** also when the client gets a translation. Translating can lose counters.
- **Reading an ordinary answer costs no allocation,** however long it is, because thousands may be open at once. Only the reading at the end takes memory. Four lists that most answers do not need take their room once, with their first entry: two for calls of models inside one answer, one for models that declined, one for the words of an error. Tests with `@budget` fail if this changes.
- **The first byte that is not white space tells JSON from events.** `{` or `[` is JSON, anything else is a stream of events. Gemini sends errors as JSON and calls them an event stream, so the content type cannot be trusted.
- **Names of events are ignored.** The field `type` inside repeats them. Comments and unknown fields are skipped.
- **A usage object counts only when its closing brace has come.** A cut in the middle would otherwise leave half of the numbers.
- **Impossible numbers spoil the whole object.** A negative count or one above 100 million means that somebody's arithmetic went wrong, and the numbers beside it are no better. If the cache is larger than the prompt it is said to be a part of, the usage is unknown too.
- **A compressed answer cannot be read.** So we normally ask for `accept-encoding: identity`. For a provider with `keeps_encoding` the client's own field stays, and a line after it takes back every compression, but not when the request is translated or a list is cut down. If the answer is compressed all the same, its usage is unknown and only an estimate reaches the limits.

## Where usage stands

| Format | Whole answer | Stream |
|---|---|---|
| Messages | `usage` | `message_start`, then `message_delta`. The second **replaces** the numbers it names and is silent about the others |
| Responses | `usage` | `response.usage` in the last event. `response.failed` has none |
| Chat Completions | `usage` | In the last chunk, if the request had `stream_options.include_usage`. Some providers send it with every chunk |
| Embeddings | `usage` | |
| Images | `usage` | In every `….completed` event, each about its own picture. These are the only ones we add up |
| Transcription | `usage` with tokens or `seconds`, `duration` in the verbose form, `prompt_audio_seconds` at Mistral | `transcript.text.done` |
| Speech | Nothing: the answer is sound | `speech.audio.done` |
| Rerank | `meta.billed_units` at Cohere, `usage` elsewhere | |
| Gemini | `usageMetadata` | In every chunk, each time the sum from the beginning |

We do not add `include_usage` to a client's request, because its body passes unchanged. Only a request that we translate to Chat Completions gets it: there the body is ours.

Lists of models and counting tokens are free and have no usage.

## Our kinds of tokens

Providers use the same words for different sums. OpenAI and Gemini count the cache inside the input, Anthropic beside it. Our kinds never overlap, so they can be added. The one exception is `reasoning`: it is a part of `output`, shown and never added.

| Ours | Messages | Responses, Chat | Gemini |
|---|---|---|---|
| `input` | `input_tokens` | input or prompt tokens, minus cache reads and writes | `promptTokenCount` − `cachedContentTokenCount` + `toolUsePromptTokenCount` |
| `cache_read` | `cache_read_input_tokens` | `cached_tokens` | `cachedContentTokenCount` |
| `cache_write_short` | writes, minus the long ones | `cache_write_tokens`, minus the long ones | not told |
| `cache_write_long` | `ephemeral_1h_input_tokens` | `ttl_12h_tokens` | not told |
| `output` | `output_tokens` | output or completion tokens | `candidatesTokenCount` + `thoughtsTokenCount` − pictures |
| `reasoning` | `thinking_tokens` | `reasoning_tokens` | `thoughtsTokenCount` |
| `image_output` | | Images: all output | `candidatesTokensDetails` with `IMAGE` |
| `searches` | `web_search_requests` | `web_search.num_requests` | not told |

- `image_input` comes from Images only. All output of that format counts as pictures, because OpenAI names no price for text from an image model.
- `audio_input` and `audio_output` are for speech and transcription. Sound inside a conversation is counted as text, and the cost is marked `approx`: the price list has prices for sound only for models that do nothing else.
- `audio_ms` and `characters` are what some models are billed by instead of tokens. They add to the cost and not to a limit in tokens. An answer that names both seconds and tokens is billed by the seconds.
- For a reranker, `searches` are the search units that Cohere bills. The others name tokens.

**Sound often says nothing about usage,** but the request knows. For a model billed by the letter we count the letters of `input`, which is exact. For one billed by the minute we read the length from the file (`ix/src/wire/sound.blood`) and mark the cost `approx`, because the provider may measure a little differently.

## The four states

| State | When | Cost |
|---|---|---|
| `final` | The provider named the usage at the end of the answer or after it, or we counted what is billed in the request itself | Exact, unless marked |
| `partial` | It named some on the way, but no final count. Messages and Gemini do so, and Chat with usage in every chunk. The answer itself may be complete | Of what was named |
| `absent` | It named nothing, or something impossible | Unknown |
| `nothing` | An error status, a list of models or a count of tokens | Zero |

With `absent` the counters are stored as unknown and never as zero: a zero would look like a request that used nothing. Only a provider marked as free costs zero in every state.

A cost named by the provider counts only in state `final`: Perplexity and xAI count it up while they write, and Perplexity shows zero until the end.

What is missing after a break may be estimated for the limits. It depends on who broke the answer off, and [Limits](limits.md) has the table.

## Traps of each provider

### Anthropic

| What | How it is counted |
|---|---|
| Advisor, compaction and fallback call several models inside one answer | By `usage.iterations`, each call at the price of its model and for the length of its own prompt. The totals beside it leave some calls out |
| `stop_reason: refusal` before any output | Free without a category and in `cyber`, `cryptanalysis` and `general_harms`. Billed in all others, and always once there was output |
| `speed: fast` | The tier `fast`. In a stream it is told of the first model only, so after a fallback the cost is `approx` |
| `inference_geo` | The zone of the price. `us` costs more |
| `service_tier: priority` | The standard price: it is capacity paid for in advance |
| Cache writes in a stream | Only `message_start` splits them by lifetime. What the end adds was written by the server's own tools, and those writes live five minutes |

### OpenAI and Azure

| What | How it is counted |
|---|---|
| `service_tier` | Taken from the answer. A busy provider may serve a priority request as an ordinary one. `fast` is the newer name of `priority` |
| File search, code, pictures and hosted shells inside Responses | They cost a fee that the answer does not mention. The cost gets `unpriced_tools`: it is at least this much |
| `svg_usage` | Another model wrote the drawing, so it is a part with a price of its own |
| An empty `model` in Azure's events | Skipped. It must not wipe out the real name |

### Gemini

An answer that was stopped is billed by the reason:

| How it ended | Input | Output |
|---|---|---|
| The prompt was blocked | Free | Free |
| `SAFETY` | Billed | Billed up to the chunk before the stop |
| Another unusual reason, in the first chunk | Free | Free |
| The same, later | Billed | Billed up to the chunk before the stop |

Free tokens are still counted as tokens. Gemini has no counter for cache writes. Where they cost money, `tools/prices.ts` marks the price `approx`. A search gets `unpriced_tools`.

### Others

| Provider | What is odd |
|---|---|
| OpenRouter | Names its price in `usage.cost`. An error can come inside a 200 |
| xAI | Names its price in `cost_in_usd_ticks`, ten billion to the dollar. Reasoning is missing from `completion_tokens`, and only `total_tokens` gives it away |
| Perplexity | Names its price in `usage.cost.total_cost` |
| Moonshot | Without `include_usage` there are sums inside the last choice, and the cache is left out: `approx`. The full usage wins when it comes |
| Groq | A stream has its usage in `x_groq.usage` |
| Alibaba | Names cache writes twice, and splits them by lifetime as Anthropic does |
| DeepSeek | The price depends on the hour. We take the usual one and mark it `approx` |

**Gateways that translate lose details.** Behind CLIProxyAPI a Messages stream can open with zeros, so a prompt of nothing is read as "not known yet". The lifetime of the cache is lost, or cache writes disappear in the input. The cost becomes `approx` when the data show it, never because of the provider's name:

- the lifetime of the writes is not told, and the prices for the two lifetimes differ;
- a Responses answer says nothing about writes, they cost money, and the maker does not offer this model in Responses. A maker who does names them there.

## Finding the price

A row of the list holds the price of a model under some conditions, in picodollars for a token:

```json
{"model":"claude-haiku-5-5","over":100000,"in":500000,"read":50000,"short":625000,"long":1000000,"out":2500000,"search":10000000000}
```

`tier`, `zone`, `from` (a day, UTC) and `over` are the conditions. The gateway only picks a row. All combinations are worked out by `tools/prices.ts`.

These are asked in turn, and the first one that has a price wins:

1. The owner's own price for the model that was asked for.
2. The list, by the model that answered.
3. The list, by the model that was asked for.
4. The list price of the model that the owner named in "Same as". This link is deleted once the list has a price for the model itself.

If "Same as" points to a model whose price the owner typed in, that counts as an own price, in the first place. It stays when the list gets a price.

The provider's own cost, in a final answer, replaces all but the first. This holds only for providers paid by the request: under a subscription the list price is what we want to know.

**In a list, a name is tried** as it stands, as an alias from `config/prices.override.json`, without a date at its end, and without an effort at its end such as `(high)` or `-high`. An effort after a dash is cut off only if the shorter name is a model with that level, because `kimi-k2-thinking` is a name. Never match the beginning of a name: `gpt-5.4` and `gpt-5.4-mini` have nothing in common.

**A gateway to other people's models** has `maker` in place of a list. The price is then that of whoever made the model. If the maker is not known, there is no price, and nobody else's is taken.

The price is looked up when the answer ends, in the list and the own prices in force then. The start of the request only picks among rows with a date. What has been billed is not counted again.

## Applying the price

- **Long prompts.** `over` compares the whole prompt, with everything read from the cache or written to it, because the providers do. The row then holds for all tokens and not only for those above `over`. Inside one answer each call has its own length.
- **The cache.** Reads and both kinds of writes have prices of their own. `saved` is what the cached tokens would have cost as plain input, minus what they did cost. It can be below zero, when writing cost more than reading saved.
- **Parts that the provider does not bill,** such as an Anthropic model that declined, keep their tokens and cost nothing.

| Missing | What happens |
|---|---|
| The price of a kind that was used | The cost is unknown. The price of input in its place would pass a guess off as a fact |
| The tier | The cost is unknown |
| The zone | The general price, marked `approx`. Not marked if the list knows the zone from other models: then this one costs the same there |
| The price of a search | The cost without it, and `unpriced_tools` |
| Cache or pictures in the owner's own price | The nearest price: cache as input, pictures as text. Whoever types two numbers means that |

In the first two cases the limits are charged with the nearest price, because a request that costs an unknown amount still has to count.

## Changing it

Add an answer to `tests/vectors/usage.json` first. `says` holds the sum worked out by hand, `source` the page of the provider. The prices in the file are a frozen copy, so a new price list breaks no example. Do not copy the expected numbers from the output of the code: that would keep its mistake.
