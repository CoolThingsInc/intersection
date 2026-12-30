# Requests

How a request to a model is checked, sent on and answered, and why each rule is there. Choosing a provider and an account is in [Providers](providers.md), reading what an answer used in [Usage](usage.md), counting in [Limits](limits.md).

| Part | Code |
|---|---|
| Paths, query, keys, body, headers, lists of models | `ix/src/wire` |
| Checks, access rules, projects | `ix/src/desk/checks.blood`, `ix/src/desk/access.blood` |
| The first and second look at a request | `ix/src/gate/front.blood` |
| The conversation with the client | `ix/src/gate/gate.blood` |
| The answers of providers, retries, stopping | `ix/src/gate/lane.blood` |
| One running request and how it ends | `ix/src/gate/flight.blood`, `ix/src/gate/outcome.blood` |
| Places, memory, waiting for the disk | `ix/src/gate/size.blood`, `ix/src/gate/room.blood`, `ix/src/gate/held.blood` |
| Words, status and shape of a refusal | `ix/src/refusal` |

The gate looks at a request twice: when its headers are here and when its body is. After the first look it gives the request a **place**, the right to be one of those that run at the same time.

```mermaid
flowchart TD
  head[Headers received] --> first["Check path, key and owner, give a place"]
  first --> body[Body received]
  body --> second["Check path, key and owner again, then project, access, model, money"]
  second --> wait{"Is the disk behind the journal?"}
  wait -- no --> provider[Send to the provider]
  wait -- yes --> held{"Has it caught up within 5 seconds?"}
  held -- yes --> provider
  held -- no --> busy["Refuse with busy"]
  provider --> stream[Pass the answer on, piece by piece]
  stream --> close["Write one ending into the journal"]
```

## Paths

`/v1/…` and `/v1beta/…` are the **shared address**: the model in the request decides which provider answers. Any other first segment of a path that leads to a model is the id of a provider: `/openai/v1/responses`.

- **Only listed paths pass:** `CALLS` and `ACTIONS` in `ix/src/wire/wire.blood`. Behind the same address a provider keeps files, bills and settings, and everybody here shares our account there. Gemini's other actions start long jobs whose cost would never pass through here.
- **`..`, `//` and `%2e` are refused.** The next server could fold them into another path than the one we checked. `%2f` passes only inside the name of a model, because OpenRouter's names have a slash. They can have a colon too, so in `MODEL:ACTION` the last one counts.
- **Google's own calls work at `/v1/` and `/v1beta/`.** Its clients use either, and Google gets the version that the client chose. Other providers copied these calls when `v1beta` was the only one, so they always get that.
- **`GET /v1/models` is the same path for everybody.** At `/v1/` the answer has Gemini's shape only if the secret came as Google's clients send it, in `x-goog-api-key` or `?key=`.
- **An address may be pasted with its version,** as manuals print it. Then that version replaces our `/v1`, which also serves providers at `/api/paas/v4`. `upstream_target` builds the path for every provider except Vertex AI, which has `vertex_target`.
- **A path that is not served gets a hint:** `near` tries it with and without a version. Nearly every such mistake is a wrong base address.

`OURS` lists the first segments of the console, API and documentation. A new one has to go there, or somebody could give a provider that id. Such requests go to another thread of the process, so reading a page never delays an answer.

### What is cut from the query

The rest goes on byte for byte. Google also knows these names with `$` in front, and any of them can be written with escapes, so both are recognised.

| Name | Why it stops here |
|---|---|
| `key`, `auth_token`, `access_token`, `oauth_token` | They hold the client's secret |
| `userProject` | Whose project pays is ours to say |
| `fields`, `callback`, and `alt` other than `sse` or `json` | Google would shorten the answer, wrap it in a function or send it in binary, and the usage could not be read |
| `ct` | Google would read the body as another type than we did |

## The secret and its key

A program sends a secret, `sk-ix-…`. It belongs to one computer or server and leads to a key, the record with a name, limits and an owner, a person or a project. One key can have many secrets. We look for a secret in `Authorization: Bearer`, `x-api-key`, `x-goog-api-key` and `api-key`, and in `?key=` on Google's paths and lists of models. Every value found is a candidate, known by its SHA-256.

- **A candidate is ours if its fingerprint is known or it begins with `sk-ix-`.** The prefix only tells a dead secret from somebody else's token. Such a token, a login to claude.ai for example, is ignored and leaves no trace.
- **The same secret twice counts once.** Claude Code can send it in two headers.
- **Two different secrets of ours are refused,** `ambiguous_key`, even if they lead to the same key. The journal names the computer, and we would have to guess which.

## The order of the checks

`Reason` in `ix/src/core/core.blood` lists the reasons in the order of the checks, and `in_order` compares them by it. Moving a line there changes which refusal people see. `out/ix reasons` prints them all.

| Check | Why it stands here |
|---|---|
| Path, provider's id, page in a browser, WebSocket | They need nothing but the headers |
| Key and its owner | Nobody uploads 60 MB to learn that the key is off, and a dead key learns nothing about limits |
| A free place | We have to know whose share it comes from. Given out only after the upload, it would not limit how many upload at once |
| Project | Its rule and its limits take part in everything below |
| Provider | Known from the path. At the shared address it is checked together with the model |
| Size of the body, work in the background | They hold for everybody, whatever the model |
| Model: readable, served, open | Access comes before money, so nobody hears about a limit on something closed to them |
| Price, then limits | A limit in dollars means nothing without a price |

- **`greet` runs at both looks.** An upload can take minutes, and the key may be off by then.
- **A body that is too large is found by the HTTP parser,** before the desk is asked. `too_large` still asks it, or the refusal would depend on how much somebody sent.
- **`background` and `deferred` are refused for everybody.** The provider would answer at once, without usage, and go on working at our cost, and the result cannot be fetched through us. At the top level of the body any value but `false` and `null` counts, because providers do not say what else they take for true. For images a text in either field does not count: there `background` describes the picture.
- **Lists of models and counting tokens skip prices and limits.** They cost nothing, and programs ask for the list at every start.

## Who may use what

An access rule can have a list of providers, each with all or some of its accounts, and a list of models. A list that is missing allows everything, also what is added tomorrow. A list that is empty allows nothing.

Up to three rules hold together: that of the key, of its owner and of the project the request counts for. For members without a rule of their own the one from the settings takes the owner's place. `Bounds` collects them, and nobody else reads a rule: otherwise something would be open in one place and closed in another.

- **Rules only narrow.** Provider, account and every model named have to be open in all of them.
- **An account and its models are checked together.** A provider can be open while the only account that serves the model is closed. The refusal then names the account.
- **What is closed does not show:** not in lists, not in "Did you mean". A list knows the rules of the key and its owner, but not the project that a later request will name.
- **The refusal names the rule that has to change.** The provider is checked before the model, and each of the two against the key first, then its owner, then the project. So a project that closes the provider is named before a key that closes the model.
- **`ix/src/desk/again.blood` answers whether a refused request would pass now.** It calls the same functions, so the console cannot say something else than the gate.

Patterns of models are matched in `ix/src/wire/models.blood`:

| Pattern | Matches |
|---|---|
| With a slash, `openai/*` | The whole `PROVIDER/MODEL` only, so `openrouter/openai/gpt-…` stays closed |
| Without one, `*sonnet*`, `gpt-6.1` | The model at any open provider, with a dot or a dash in the version, and of any date unless the pattern has one |
| The name of an alias | All its models, for this list only. It opens no provider |
| `!` in front | Closes, whatever else the list opens and in any order. A list of nothing else opens the rest |

## Reading the body

`ix/src/wire/json.blood` reads the body in one pass and builds no tree, because it runs on the thread of all answers and a body can have 64 MB. It notes the names of models and where they stand, `stream`, `background` and `deferred`, and how many bytes are text and not files.

**A model counts as read only if every parser would find the same one.** Otherwise we check one and the provider runs another. So a body names no usable model when

- it is empty (allowed where Gemini's path names the model), compressed, broken or nested deeper than 128 levels;
- `model` stands there twice, or beside `Model`: Go and C# take that for the same key;
- a key where a model can stand has escapes or unusual signs: Go reads `ſ` as `s`, C stops at a zero byte;
- a name is empty, longer than 256 bytes, or has quotes, backslashes or unprintable signs;
- it names more than 64 different models besides its own, or names models more than 1,024 times below the top level: a batch repeats its model in every entry;
- a form can be read in two ways: text before the first part, `model[]`, a `name*` beside `name`;
- `content-encoding` comes twice, or a form has two `content-type` headers or an unknown charset.

Such a body is refused only where we need the model: to choose a provider at the shared address, for a list of models in an access rule or on every open account, for a limit in dollars or on certain models. Elsewhere the provider judges the body. A model in the path does not help, because the body may name another one.

**Whatever begins with `{` is JSON and goes on as `application/json`.** `curl -d` calls every body a form, and as a form `{"model":"a","x":"&model=b&"}` names the model `b`. What stands inside strings is not checked: it cannot move a key, and the provider explains it better.

### Other models in a request

Fallbacks, judges and tools can each name a model, and providers invent new places all the time. A list of places would go out of date silently. So the rule is the other way round: a key counts at any depth if it is `model`, `models` or `model_name`, ends in one of these after `_`, or ends in `fallbacks`.

Skipped is what people put in as their own: the conversation (`messages`, `input`, `contents`, `system`, `prompt`, `documents`), notes (`metadata`, `client_metadata`, `trace`), schemas and examples (`properties`, `input_schema`, `examples`, `input_examples`). `allowed_…` and `excluded_…` only narrow a choice. `"fallbacks": "default"` names nobody, Anthropic then picks from its own list. Azure names the model for images in a header, `x-ms-oai-image-generation-deployment`.

### The one change

For a provider that speaks the client's format, `rename` replaces the name of the model where it differs. Every other byte stays, except reasoning that our own translation put into the conversation earlier: only its maker can read it, and others refuse the request because of it. Google's clients repeat the model in every entry of a batch, so it is replaced in each. The places are remembered, because the next account may need another name in the same body. Vertex AI and translated requests differ more: [Providers](providers.md).

## The project of a request

| Found by | Rule |
|---|---|
| The key | A key of a project always works for that project. Naming another one is refused |
| `x-ix-project` | Unknown, empty or closed to this person is refused, never ignored. The text does not say which: a closed project is nobody else's business |
| `x-codex-turn-metadata` | The repository's address leads to the project. Unknown or closed: the request goes without a project |
| The conversation | A silent request takes the project that the same key named last in the same session |

The last row is there for Codex: it looks for the repository in the background, and its first requests do not name one. The memory is written even if the request is refused later. Otherwise a project whose limit has run out would be free for whoever keeps silent. It lives in the process and holds at least the 5,000 conversations used last.

## Refusals

The text says what happened, with names and numbers, when it works again, what to do, and the link last. Without the link it stays under 200 characters. `tests/vectors/refusals.json` holds the exact answer for every reason and program.

The path decides the shape: Anthropic's, OpenAI's or Gemini's. An unknown path gets a readable shape too, because a wrong base address is the commonest mistake. Two programs hide our text at some statuses, so `Refusal.answer` recognises them by their `user-agent` and changes the status. What people then see is in [Connecting](connect.md). The real reason stays in `x-ix-reason` and in the journal.

| Program | What it does | What it gets |
|---|---|---|
| Codex | Repeats almost every refusal, a 503 thirty times in half a minute, and may lose the text. A 400 with the code `invalid_prompt` it shows at once | 400 with `invalid_prompt` for every refusal that cannot pass by itself. 426 stays, because it makes Codex go on without a WebSocket |
| Claude Code | To a 404 it says that the model may not exist, and it calls everything from 500 on temporary | 403 in place of a 404 and of a 5xx that cannot pass by itself. Other 5xx stay |

- **`x-should-retry: false`** goes with everything except `busy`, `rate_limited`, `provider_busy`, `provider_unreachable` and `provider_timeout`. For images also with a timeout: the first picture may be paid for already.
- **`retry-after`** comes only with `rate_limited` and `provider_busy`, where the wait is short.
- **After a refusal the upload is read for 5 more seconds.** A client that is still sending would see a reset instead of the text.

## Headers

**`ix/src/wire/headers.blood` names what a provider does not get, and the rest passes.** A list of what may pass would break with every release of Claude Code.

| Removed | Why |
|---|---|
| Secrets and `cookie` | They are for us. The account's own credentials are added last |
| Fields of the connection and whatever `connection` names, except `content-type` | They end with the connection. The type belongs to the body |
| `x-forwarded-*`, `cf-*`, `*client-ip`, `via` and others of a proxy | A person's address is not the provider's business. Cloudflare also refuses a request that already carries `cf-connecting-ip`, error 1000 |
| `origin`, `referer`, `sec-*` | They speak about a page in a browser |
| `openai-organization`, `anthropic-workspace-id` and the like | Whose account pays is ours to say. The owner can set them on a provider |
| `x-goog-fieldmask` | Google would cut the usage out of the answer |
| `x-http-method-override`, `x-original-url` and the like | Some servers would run another call than the one we checked |

Then `headers_for` in `ix/src/gate/headers.blood` adapts them to the provider. A translated request loses `anthropic-*`, `openai-*` and `x-codex-*`, which speak of a format the provider never sees. Headers that the owner has set for a provider replace the client's.

**No provider is asked to compress,** because the usage could not be read: we send `accept-encoding: identity`. A provider marked `keeps_encoding` gets the client's line instead, because CLIProxyAPI recognises Claude Code's helper requests by its exact words. A second line, `gzip;q=0, …`, takes the offer back. Translated requests and lists that we cut down always get `identity`.

**To the client goes everything except** `x-ix-*`, `set-cookie`, fields of the connection, and those that tell a browser something about the whole address, such as `strict-transport-security`, `clear-site-data` and `access-control-*`. That address is ours. `www-authenticate` stays behind too: it says how to log in at the provider.

**An answer must not become a page.** The console lives at the same address, and a script in an answer would act there in the person's name. A request that a browser makes to show or load something gets 404. HTML, XML, `multipart/*` and answers without a clear type also get `nosniff` and `content-security-policy: sandbox`, because without HTTPS a browser does not say what it wants the answer for.

**A redirect is not passed on.** The client would follow it and take its secret along. The next account is tried, then the refusal is `provider_failed`. 304 passes.

## The stream

The client's copy is written first. Then the observer, which reads the usage, looks at the provider's bytes. Unless the answer is translated, we add no events or comments and keep the pieces as they came.

| Event | What we do | Why |
|---|---|---|
| The provider breaks off | Pass on what has come, then break the connection | After a clean end the OpenAI SDK reports success |
| An answer without a length ends | Treat it as broken if its last event is missing | It looks the same whether the provider was done or dropped the line |
| The provider is silent for 15 minutes and 5 seconds | Refuse if the answer has not begun, else break it off | We promise 15 minutes, and a byte in the last second still counts. The whole answer has no limit: long ones are normal |
| The client reads slowly | Gather 16 KB and one piece, then let the provider wait. End after 2 minutes without progress | More memory for each client made nothing faster |
| The client leaves | Close the provider at once | Nobody should pay for an answer that nobody sees |
| Somebody stops the request, turns off its key, or blocks its person or project | Break both connections | `may_continue` asks only about what was switched off. Limits and expiry were settled at the start |

A provider's error with status 400, 403, 404 or 429 is held until its end or 8 KB are here, because its words decide whether another account is asked.

## How a request ends

A running request is a `Flight`, and that type is `linear`: code that forgets to end one, or ends it twice, does not compile. `Ending.outcome` asks in this order: what we did, what the provider said, who hung up. A client may close as soon as it has read the last event, and that is a success.

| State | Reason | When |
|---|---|---|
| `cancelled` | `stopped` | We cut it off |
| `failed` | That of the refusal | We answered instead of the provider |
| `failed` | `provider_auth`, `provider_limit`, `provider_failed`, `provider_rejected` | The provider said 401 or 403, 429, 5xx, another 4xx |
| `failed` | `stream_broken` | An error inside the answer, or no proper end |
| `cancelled` | `client_left` | The client closed, stopped reading or never finished its upload |
| `ok` | | The answer reached its own end. A compressed one: its last byte |
| `interrupted` | `interrupted` | Our process ended |

The journal calls every final 401 or 403 `provider_auth`. This name does not decide whether another account is tried: a 403 can also mean that a filter rejected this prompt. [Providers](providers.md) tells the cases apart.

## Lists of models

**At a provider's address** its own list goes out untouched, unless a rule of the key or its owner, or the lists of all open accounts, leave something out. Then it is held, up to 16 MB, and cut down with each entry as it came. A list that cannot be read is a refusal, `provider_failed`, and never the full list.

**At the shared address** the list is ours, from `ix/src/wire/catalogue.blood`: aliases and `PROVIDER/MODEL`, on one page. What we do not know is left out, because a program has a better guess of its own. The clients of OpenAI and Anthropic ask at the same path, so each entry has the fields of both.

| For | What and why |
|---|---|
| Codex | An empty catalogue. Codex asks for the settings of each model, which only its maker can write. With an empty one it uses its own, with any other answer it prints an error |
| Anthropic's clients | Only models whose native format, the one that loses nothing, is Messages. These clients offer everything on the list as Anthropic's. The other models still work by name |
| Claude Code | `display_name` repeats the id. Then it shows its own name for a model it knows |
| omp | `supported_endpoint_types` leaves out `openai` where the native format is Messages or Responses. omp takes Chat as soon as it is named, and something would be lost there |
| omp and OpenCode | The levels of reasoning twice: omp reads `supported_reasoning_levels`, OpenCode `reasoning.supported_efforts` |
| OpenCode | Prices are strings: it drops a model whose price is a number. Without `text` in `output_modalities` it does not offer a model for chat. `supported_parameters` is not sent, because a list without `tools` turns tools off |

## Sizes

A request keeps its place until it ends. Memory for its body is counted as the bytes arrive, so a client that only announces a large body holds none. That memory is free again when the provider begins to answer. The numbers are worked out once, at the start. If open files limit the places, the first lines of the log say so.

| What | How much | Why |
|---|---|---|
| Headers | 64 fields, 32 KB | Claude Code behind a proxy sends up to 36 fields |
| Body | 64 MB, read whole before the provider is called | The model and the limits are checked first |
| Time for a body | 30 seconds, and 20 more for each megabyte that arrives, never more than 30 ahead. No pause over 10 seconds | 50 KB a second is always enough. A slower client gets 408, or it would hold its place for hours |
| Places for requests to models | One for every 128 KB of the container's memory, from 256 to 8,192. Then at most one for every 4 files the process may open, but at least 4 | A request takes 15 KB, up to 90 if its client does not read. It has two connections, and as many are left over |
| Bodies together | A quarter of the memory, from 64 to 512 MB | A body is copied once if its model gets a longer name |
| One person, or one key of a project | A quarter of the places and of the memory. A single body may be larger | A person counts with all keys together, since members make as many as they like. Keys of a project come from admins, often one for each customer, so each counts alone |
| Places for the console and API | One for every 16 files the process may open, from 8 to 256. One address gets an eighth. Bodies up to 8 MB | No key is needed there, so a crowd must not take places from models |
| Connections of clients | Four for every place for a model and one for every place for the console. At most half the files the process may open, but at least one for each place | Proxies keep them open. When all are taken, one that has not sent all its headers within a second goes first, then the one idle longest |

## When the disk is slower than the journal

From 10,000 waiting records on, a request that has passed all checks is held instead of sent. Held requests go out in order as soon as the disk has caught up. After 5 seconds they get `busy`, with a text that names the disk.

- **A held request keeps its place,** so there are never more of them than places.
- **Running answers go on.** The queue has no end of its own: a full one would lose a record, and that is money.
- **Refusals and our own lists of models stay out of the journal meanwhile** and are only counted. They cost nothing.
