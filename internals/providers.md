# Providers

A **provider** is the server that takes a request. An **account** is one set of credentials there. The **maker** is who made the model, and a provider can serve models of several makers. This page explains how the gateway chooses among them, translates requests and connects to the provider. Setting providers up is in the [documentation](../docs/en/providers.md). What the gateway does with headers and answers is in [requests.md](requests.md), prices are in [usage.md](usage.md).

| Part | Code |
|---|---|
| Presets, the check of an account, lists of models | `ix/src/providers`, `config/presets.json` |
| What an error means | `ix/src/providers/fault.blood` |
| Choosing a provider and an account | `ix/src/desk/route.blood`, `ix/src/desk/checks.blood` |
| How long a failed account is passed over | `ix/src/desk/rest.blood` |
| Passing a request on | `ix/src/gate/lane.blood`, `ix/src/gate/front.blood` |
| Spelling of names, paths, Vertex AI | `ix/src/wire/names.blood`, `upstream.blood`, `vertex.blood` |
| Makers and native formats | `ix/src/price/catalogue.blood`, `ix/src/desk/native.blood` |
| Translation | `ix/src/translate`, `ix/src/gate/turn.blood` |
| Addresses, proxies, short-lived keys | `ix/src/egress` |
| TLS | `vendor/ossl`, `tools/openssl` |

## Adding a provider

A preset only fills in the fields of a new provider. No code asks which preset a provider came from, so whoever types the same fields by hand gets the same provider.

1. Add it to `config/presets.json`, with the provider's own page for every fact under `docs`. `ask` names cheap models for `Test`.
2. Add a row with the address from the provider's manual to `ix/src/providers/presets_tests.blood`. A preset without one fails the test, and so does one whose `ask` models have no price.
3. Put real error answers, each with its source, into `tests/vectors/provider-errors.json`. Teach `fault.blood` the words it does not know.
4. Measure how long the provider keeps an idle connection open and add it to `PATIENT` in `ix/src/egress/place.blood`. Without that it gets 4 seconds.

A new `Kind` is needed only if paths, the key's header or the body differ from everybody else's. A format that merely stands somewhere else goes into `paths`: DeepSeek keeps Messages at `/anthropic/v1/messages`.

- **A version in the address takes the place of ours.** Manuals print `https://api.mistral.ai/v1`, and people paste it. This also serves those who are at `/api/paas/v4`.
- **Azure gets `/openai` added.** Its portal shows the address without it.
- **Google takes its key in one way only.** Its own calls want `x-goog-api-key`, its copy of OpenAI's calls wants `authorization`, and Google rejects a call that carries both.
- **The owner's headers replace those of the program.** Which organization pays is the owner's decision. The key and the headers that the gateway writes itself cannot be set this way.

## The check of an account

`Test` makes real calls on the same way out as requests: the list of models, then an answer of a few tokens if somebody asks for it or if the list proves nothing.

| What providers do | What we do |
|---|---|
| OpenRouter, NVIDIA and OpenCode give their list to anybody | Ask for the list again with an invented key. If that works too, a model has to answer |
| Bedrock has no list | A model has to answer |
| Azure's `/v1/models` is everything Microsoft sells | Read `/openai/deployments` with `api-version=2023-03-15-preview`, the last version that has this call |
| An unknown address does not say what it speaks | Send `{}` to every path. It costs nothing, and the error shows whether somebody reads requests there |
| LM Studio answers 200 to every path | 200 to an empty request counts as no |

Models from the preset are asked first, then the cheapest that write text. The preset is found by the server in the address, because a provider can have any name. If none fits, its ID decides, then its kind, unless that is `compatible`. Free models of a paid provider come last: their answer says nothing about the money that is left. At most three are asked, and an error about the key, the money or the country ends the check, because every model needs those.

**A server that is off can be saved.** It is assumed to speak Chat and Embeddings, and the gateway tries it every ten minutes until it answers. What it finds is dropped if a person has named the formats meanwhile, or if the address has changed.

## Lists of models

The gateway asks each provider every six hours, and at once when a key or the address changes. It asks with every account, because two keys of one provider can be allowed different models.

- **One account can add models even when another fails.** The next round is then in six hours. If no account names a model, the old list stays, and the next try is in ten minutes. A provider known to have no list is asked every six hours.
- **A model goes when two complete lists in a row lack it.** Some providers send half a list on a bad day. Complete means that every account has returned a readable list and that together they name at least one model.
- **A provider without a list is known by what has answered** in the last 30 days: Bedrock and Vertex AI.
- **Another scheme, host or port means another server.** Its models are forgotten in the same transaction, and a late answer of the old one is not taken. The console and the API erase the saved keys too, `ix apply` keeps them: see [access.md](access.md).

## Two kinds of addresses

| Address | Who chooses the provider | The model in the body |
|---|---|---|
| `/v1/…`, the shared address | The name of the model | The provider's own name for it |
| `/PROVIDER/v1/…` | The path | As the client wrote it: no aliases, no other spelling |

At both addresses a translation writes the body anew, and Vertex AI wants the model in another place or with its publisher.

On the shared address the first rule that fits decides:

1. **An alias.**
2. **A provider before the slash,** `openai/gpt-…`. The model need not be on its list, which can be hours old. If that provider cannot be asked in this format, the search goes on: another one may call its own model `openai/gpt-…`.
3. **A bare name,** at providers that speak the program's format. Only if there are none, at those that need a translation.
4. **The only provider that speaks the format,** when nobody lists the model. It knows best what it has. Not if the name begins with a provider that is switched off: what was meant for one provider is not for another to read.

## How a bare name is matched

Four differences do not count: the date at the end, capitals, a dot or a dash between two digits, and a maker in front that the client left out. `spelling` in `names.blood` decides.

- **Nothing else is guessed, because a guess spends money.** `gpt-oss-120b` does not find `gpt-oss-120b:free`.
- **The nearest spelling goes first,** then the owner's order.
- **Two makers under one name at one provider:** that provider is passed over.
- **The provider gets the name from its own list with the client's date.** Providers take a model with and without the date, and only the client knows which day it wants.
- **A request does not move from free or subscription to billed.** This is decided for each model, because Google gives Gemma away and OpenRouter sells it. A model without a known price counts as billed. Only an alias allows the move: there the owner has named the order.

## Native formats

The native format is the one that we recommend to programs for a model. Other formats may work too, but can lose something, such as signed reasoning. The list of models and the [connecting script](connect.md) go by it, and a program may still ask in any other. It is the first of these that the provider speaks:

1. The owner's rule for the model or a pattern. Only the owner knows what `prod-chat` is.
2. What the maker recommends for it, or for a model too new to be known, what the maker recommends for most of its models.
3. What the catalogue recommends at this provider.
4. Any other format in which the maker serves it.
5. Chat, which nearly everybody understands, or else the provider's first format.

**The maker stands before the provider** because the catalogue recommends Chat for every text model at OpenRouter and Vercel, Claude and GPT included. In Chat they would lose their signed reasoning.

**A name that begins with `claude` does not prove that Anthropic made the model.** A gateway like CLIProxyAPI can have anything under it. The catalogue says who the maker is. It comes from models.dev through `tools/facts.ts` and is part of `config/prices.json`. If it does not know the model, an explicit maker before the slash counts, `anthropic/…`, and then `owned_by` from the provider's list.

**`owned_by` counts only if it can be checked:** it stands on at least one model that the catalogue knows, and it is right on all of those. `openai` on every row never counts, because LiteLLM writes that on everything.

## Translation

Messages can become Responses or Chat, and Responses can become Messages or Chat, in this order of preference. Nothing else is translated, not even counting tokens: another maker counts differently. Messages reach Chat by way of Responses, so there is one writer of Chat.

- **No clock, no network, no memory of earlier requests.** The same conversation has to give the same bytes, with new ones only at the end. Otherwise the provider's cache misses, and Claude rejects reasoning when something before it has changed. For the same reason tools that arrive late are declared behind the others.
- **Reasoning travels through the client.** Its signature or cipher goes into the client's own signature field behind the mark `ix1.` and comes back with the next request. OpenAI ties encrypted reasoning to the number of its item, so that number is in the mark. For readable reasoning in Chat the mark holds the field, `reasoning_content` or `reasoning`, because some providers want it back there.
- **Marked reasoning is taken out when the conversation moves to a provider that needs no translation.** Only the model's maker can read it, and other providers reject the request. `leftover.blood` does this.
- **Words of the program in the middle of a conversation** become a person's words inside `<system-reminder>` for Claude and Chat. Many models take a system message only at the beginning.
- **Two errors get exact words.** Claude Code shortens a conversation only when it reads `prompt is too long`, Codex only at the code `context_length_exceeded`.
- **An answer that breaks off is never closed properly.** A clean end would look like success.
- **Usage is read from the provider's own bytes,** not from the translated ones that the client gets.

What has no counterpart:

| Part | What happens |
|---|---|
| Changes only cost, place or bookkeeping: `metadata`, `service_tier`, `cache_control` | Left out silently |
| The answer does without it: web search that the maker runs, `text.verbosity` | Left out and named in the journal |
| `temperature` and `top_p` for a model that reasons | Left out and named in the journal, because the model rejects them. Only from Responses to Chat are they passed on |
| Reasoning effort in Chat with tools, for GPT models that know the effort `none` | Set to `none`, and named in the journal if that is a change: they call tools there only without reasoning |
| The request would mean something else: `stop_sequences`, `previous_response_id`, a file stored at the maker, a tool that `tool_choice` insists on | `format_unsupported`, unless a later target reads the request as it came |

Lists of these fields are `SILENT` in `to_responses.blood` and `UNHEARD` in `to_messages.blood`. A field that nobody knows is left out and named. A block or an item of an unknown type is refused, because it is part of the conversation.

## Aliases

The targets of an alias are tried in the owner's order. One that cannot be asked in the format, is closed to the key or has no price where a limit in dollars holds is passed over. A target that needs translation keeps its position, and the next one gets the client's original bytes. A key whose list of models names the alias may use all of its targets, but only through the alias, and none that the list closes with `!`.

With shares, each target gets a score from the session ID and its share, and the scores give the order. One session always gets the same order, so it keeps its provider and the prompt cache there. Without a session ID every request is scored anew, or a bot would stay with one target for ever.

## Choosing an account

The provider's prompt cache lives in the account, so moving a conversation is expensive. Each account gets a score from the session ID, or from the ID of the key if there is none. A larger share comes first more often, and share 0 comes last. The scores do not depend on each other: adding or removing an account moves only the conversations that go to it or leave it.

An account can have a list of models. For everything else it does not exist: not in the choice, not as a spare, not in `Test`.

- A request can name several models, a fallback for example. The account has to be open for all of them, or the request would spend money past the list.
- A body whose model cannot be read never goes to an account with a list, for the same reason.

## Going on to the next account

A request goes on only while the client has no byte and the provider cannot have started. What failed **rests**, the whole account or one model on it: until its time is over, all others are asked first. What rests for how long is in [ARCHITECTURE.md](../ARCHITECTURE.md#when-a-provider-fails). Behind that table are these rules:

- **Access, price and limits are checked for every target before the first is called.** A spare must not be a way around a limit.
- **500, 502 and 504 are not tried again.** The provider may have worked and may charge.
- **A redirect counts as no connection.** Following it could take the client's secret to another host. The account rests 10 seconds.
- **Limits and overload rest one model of the account.** Providers count each model on its own, and a busy one must not switch off its neighbours. If the whole account is limited, each model finds out with one fast error.
- **A missing model rests for this kind of call only.** It may answer in Chat and not know Embeddings. If the request names several models, nobody can tell which one is missing, so nothing rests.
- **When a rest is over, one request tries.** The others stay away for ten more seconds, so that they do not all run into it. A good answer ends the rest.
- **If everybody rests, whoever wakes first is asked.** That is better than a refusal of ours.
- **If everybody says there is no such model, one is asked.** Clients often send names that exist nowhere.
- **A new credential for the account ends its rest at once.**

An account remembers up to 100 models that rest for limits and overload together. Clients choose the names, so there has to be an end, and the one that would wake first makes room. Missing models have a list of their own, 100 pairs of a model and a kind of call: they stay for an hour and would push the others out.

## Places of a provider

A provider can have a limit on requests at once, for a server that falls over otherwise. It then has that many places. A place is the right to have one request running there, and all accounts of the provider share them. `Flight.sit` takes one right before sending and `Flight.stand` gives it back. `Flight` is linear: the compiler refuses code that forgets one, so no place is lost.

With no place free, the provider is passed over with all its accounts. If nobody is left, the client gets 429 `provider_busy` and comes back by itself. There is no queue, because a waiting request would hold its connection and body in memory. Each process counts alone, so during an upgrade there can be twice as many.

## What an error means

Status numbers are not enough. A wrong key is 401 nearly everywhere, 400 at Google and xAI, 403 at NVIDIA, and at OpenAI and OpenRouter 403 can also be a text that a filter did not like. By the number alone, one such text would switch off a healthy account for everybody and then go on to the next.

- **For 400, 403, 404 and 429 the start of the body is held back,** at most 8 KB. If nobody else tries, the client gets the provider's error, translated if the request was. 401, 402, 410, 503 and 529 decide without waiting.
- **Fields for programs count,** such as `code`, `type` and `reason`, **and of the message mostly its beginning.** Further on, providers repeat what the client wrote, and a prompt could switch off an account.
- **A 400 or 403 that we do not recognise ends the search,** and nothing rests. A 404 that speaks of a model in unknown words goes on to the next account, but nothing rests either. An unexplained 429 counts as a limit.
- **CLIProxyAPI picks its codes by the status,** whatever happened: `insufficient_quota` beside `permission_error` under every 403, `model_not_found` under every 404. The contradiction gives it away, and then the sentence decides.
- **A 429 that OpenRouter passes on** from somebody behind it rests nothing. Its other models are not busy.

How long to wait is read from `retry-after-ms`, then `retry-after`, then OpenRouter's `x-ratelimit-reset`, then Google's `retryDelay` in the body. The `x-ratelimit-reset-…` headers of others are ignored: they say when a limit is whole again, and OpenAI asks not to wait for that.

## TLS and certificates

TLS is OpenSSL 3.5, for everything that leaves the gateway. The makers of Blood call the TLS of the language unaudited. Certificates and names are always checked, against the list that comes with the program and `IX_CA_FILE`. TLS 1.2 is the oldest version.

OpenSSL runs in the same process as the providers' keys, the database and the sessions, so damaged memory there would reach all of them. That is why:

- one file calls it, `vendor/ossl/c/ix_tls.c`, and it works on memory only: no sockets, no files;
- `tools/openssl` builds it without everything a client does not need: QUIC, DTLS, CMS, old ciphers, loading of modules and configuration;
- `mise run tls` feeds it damaged records and wrong certificates.

The owner reads exactly what is wrong, "its certificate expired on 12 December 2026". The client gets general words, because the exact ones can name servers inside the network.

## Names, addresses and connections

The gate finds the addresses and credentials of providers in memory. Other threads look them up and keep them fresh, because that can take time.

| What | Limit | Why |
|---|---|---|
| Names are looked up again | Every 30 s | If nobody answers, the old addresses stay: they may still work |
| New rules wait for a new name | 1.5 s | A silent name server must not hold up the rules |
| Each address of a name but the last gets | 3 s for connection and TLS | Nothing was sent yet, so the next address can have the request. The last one gets the time that is left |
| An address that failed stands last | 5 min | Otherwise every new connection would wait for it again |
| An idle connection is used again | As measured for each provider, 4 s for others, at most 30 s through a proxy | A connection that the other side is closing loses the request. uvicorn, in front of vLLM, closes after 5 s |
| No older connection is used again | 10 min | So that a name can move. An answer that is running goes on |

The scribe refreshes accounts and keys before new rules take effect, and again every minute: a key in a file or a variable may have changed.

**Addresses inside the network are allowed,** because models run there. So whoever may add a provider reaches as far as the gateway does. The exceptions are in `forbidden.blood`: addresses where clouds hand a machine its credentials. The address found is checked and not the name, so a name that leads there does not help.

## Proxies

`IX_PROXY` is for everything that goes out, over `http://` or `socks5://`. A provider can have a proxy of its own, or `none`, and this setting wins over `IX_PROXY` and `IX_NO_PROXY`.

- **It is always a tunnel.** With HTTPS the proxy sees only a name and a port. Without it the proxy can read the request, the answer and the provider's key.
- **The proxy looks up the provider's name.** Behind a proxy, forbidden addresses are therefore only seen when they are written as numbers.
- **`IX_PROXY` is not used for names without a dot, for `.localhost`, `.local` and `.internal`, and for private addresses written as numbers.** A proxy at the edge of the network does not know them. A provider's own proxy is used for them too.
- **Connections are shared only with the same proxy, name and password.**
- **A proxy setting that cannot be read closes the account.** Going directly is not what the setting asks for.
- **Giving an `http://` provider another proxy of its own in the console or the API erases its saved keys,** because that proxy could read them. `ix apply` keeps them, and so does a change of `IX_PROXY`.

## Keys that last for a short time

An account's secret that begins with `{` is not a key. It is what the gateway gets keys with: OAuth client credentials, or credentials of Amazon or Google. It is stored as one secret, so nobody can send the client secret to another token address without knowing it. The keys themselves are only in memory.

- A new key is fetched at half of the old one's time, which leaves the other half for trying again, every ten seconds.
- The old one is not sent in its last 10 seconds, or the last tenth of a shorter time, because a request has to arrive with it. An answer that names no time counts as 300 seconds.
- No key yet: the request goes on and the account rests 10 seconds. If the token address rejects our credentials, the account rests like one with a wrong key, because a person has to act.
- The provider rejects the key: it is thrown away.
- The client secret goes into the body first. After `invalid_client` it is tried in `Authorization: Basic`, because each sign-in system sets this for itself.

**Amazon Bedrock.** Requests are not signed: SigV4 needs a hash of the whole body, and that would hold up the thread that carries every answer. Instead `aws.blood` makes a Bedrock key the way `aws-bedrock-token-generator` does, a signed address in base64, good for up to 12 hours and never longer than the role's own keys. `mint.blood` looks for the role's keys in the order of Amazon's own programs: variables, the token of a pod, a container, the EC2 machine. Only this code may call the addresses that are forbidden to providers, only those in `HANDS`, and never through a proxy.

**Google** gets a signed JWT from the file of a service account, or the machine's own account. Only an owner may lend a provider what the machine has, as with `env:` and `file:`.

**Vertex AI** has a kind of its own because the model stands in the path and the version in the body:

- For Messages, `model` leaves the body and `anthropic_version` comes in. `2023-06-01` is called `vertex-2023-10-16` there. All other values stay byte for byte.
- `claude-…` answers only in Messages, everything else only in Gemini and Chat. Here the name can be trusted, because only Anthropic publishes under it.
- In Chat the model needs its publisher, so `gemini-…` is sent as `google/gemini-…`.

`tests/clients/cloud.test.ts` and `vertex.test.ts` play both clouds.
