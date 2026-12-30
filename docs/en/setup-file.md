---
title: Keep the setup in a file
menu: Setup in a file
description: Providers, projects and sign-in in Git, applied with one command
keywords: config as code gitops json ix apply export terraform declarative version control ci
---

# Keep the setup in a file

If you keep your infrastructure in Git, you can keep this in Git too. Write what should be there into a file, and `ix apply` brings the installation to it.

```json title="setup.json"
{
  "settings": { "name": "Acme", "time_zone": "Europe/Berlin" },
  "providers": { "items": [
    {
      "id": "openai",
      "preset": "openai",
      "accounts": [{ "name": "Main", "secret": "env:OPENAI_API_KEY" }]
    },
    {
      "id": "ollama",
      "preset": "ollama",
      "address": "http://gpu-server:11434",
      "accounts": [{ "name": "Main", "secret": "none" }]
    }
  ] },
  "projects": { "items": [
    { "id": "support", "name": "Support", "limits": [{ "usd": 200, "per": "month" }] }
  ] }
}
```

`preset` fills in everything we know about a provider, and what you write next to it is taken instead. Servers of your own need their `address`, and so do Azure OpenAI, Amazon Bedrock, Vertex AI and CLIProxyAPI.

1. **See what would change:**

```sh
docker exec -i intersection ix apply - < setup.json
```

Without `--yes` nothing is written. You get the difference in words, what was and what will be.

2. **Apply it:**

```sh
docker exec -i intersection ix apply --yes - < setup.json
```

With `--yes` the file is applied at once, and the difference is printed afterwards. All of it is applied or none. If something goes wrong afterwards, while people get new roles from their groups, the exit code is 3 and the file is applied. A running gateway gives out the rest within a minute. A running gateway takes it over within a second. If you run it again, nothing changes.

## Start from what you have {#export}

```sh
docker exec intersection ix export > setup.json
```

The file has no secrets in it. Secrets that were typed into the console are listed separately. Before you use the file for another installation, write in it where they are.

## What to know {#rules}

- **Keys are never in the file,** because nobody could be shown their secrets. Create them in the console or through the [API](api.md).
- **What the file does not mention stays as it is.** To remove everything else in a section, write `"only": true` next to its `items`. Then providers, aliases, projects and sign-ins that are not listed are deleted, and people are suspended.
- **A list inside an entry is replaced whole,** such as `limits`, `members` or the `models` of an account.
- **`models` says what an account may be asked for,** for example `["*:free"]`. `["*"]` opens it for everything again. An empty list is refused: to stop an account, write `"enabled": false`. [How the names work](recipes/accounts.md#models)
- **`access` says what a person or a project may use,** and `member_access` in the settings what every member may: `{ "providers": [{ "id": "openai" }, { "id": "openrouter", "accounts": ["Main"] }], "models": ["*mini*"] }`. Accounts go by their names. What you leave out is not restricted, and the rule replaces the old one whole. `"none"` takes a rule away: a member then has the one from the settings. `{}` is a rule too, and it opens everything to this person. [How rules work together](keys.md#rules)
- **Secrets are never in the file,** only where to find them: `env:OPENAI_API_KEY` for a variable of the container, `file:/run/secrets/openai` for a file in it. [Which places are allowed](security.md#secrets)
- **The export writes what is switched off, but not what is switched on.** That way an old file does not bring back something a colleague has stopped.
- **The rules are the same as in the console,** with one exception. The last owner stays, and a project with keys is not deleted. But if you give a provider another address, its accounts keep their keys, and the difference says `the key of Main goes to a new address`. The same holds for the client secret of a sign-in provider with another `issuer`, and for the header fields of an OpenTelemetry collector. Check that this address is yours before you add `--yes`.

## A long file {#long}

While a file is being applied, a running gateway cannot write anything down. So after 10 seconds `ix apply` takes everything back and says how many entries it got to. How many fit depends on the computer and on what else it is doing. Do one of two things:

- **Split the file,** and leave out `"only"`: it would remove what the other parts name.
- **Stop the gateway first.** Then there is no limit of time, but until you start it again, all requests fail.

<!-- tabs:install -->

**Docker**

```sh
docker stop intersection
docker run --rm -i --volumes-from intersection -e OPENAI_API_KEY \
  "$(docker inspect -f '{{.Image}}' intersection)" apply --yes - < setup.json
docker start intersection
```

Pass every variable that the file names with `-e`, as `OPENAI_API_KEY` here, also those that have not changed. If one is missing, nothing is applied. If the gateway has `IX_DATA` or `IX_SECRETS_DIR`, pass them too. The long part in quotes takes the same version that you have stopped: a newer one does nothing until it has been [started once](upgrade.md).

**Compose**

```sh
docker compose stop intersection
docker compose run --rm -T intersection apply --yes - < setup.json
docker compose start intersection
```

Compose passes the variables and volumes by itself.

<!-- /tabs -->

If it still speaks of a running gateway, wait a minute and run the second command again. A gateway that was killed instead of ending by itself counts as running for that long.

One file can never have more than 20,000 people, 20,000 projects, 20,000 aliases, 50,000 members of projects together, and 200 each of providers, sign-ins and channels. It can be up to 4 MB.

## All fields {#fields}

<!-- gen:setup -->

### `settings` {#settings}

| Field | Type | What it is |
| --- | --- | --- |
| `name` | string | What the installation calls itself |
| `public_url` | string | The address people use, without a slash at the end |
| `time_zone` | string | Whose clocks say when a day, a week and a month begin |
| `passwords` | boolean | Allow signing in with a password. It can be switched off after an owner has signed in another way |
| `own_keys` | boolean | Members may make keys for themselves |
| `member_limit_usd` | number | What each member may spend in a month with all keys together, unless the person has a limit of their own. Owners and admins have none. 0: no limit |
| `member_access` | object or `"none"` | What each member may use with all keys together, unless the person has a rule of their own. Owners and admins have none. "none": everything |
| `member_access.providers` | object[] or null | Only these providers, not one that is added later. Left out: all of them. []: none |
| `member_access.providers[].id` | string | ID of the provider · required |
| `member_access.providers[].accounts` | string[] or null | Only these accounts of it, by name. Left out: all of them |
| `member_access.models` | string[] or null | Only these models: names, aliases or patterns like openai/* and *:free. Left out: all of them. []: none |
| `request_days` | integer | How many days single requests are kept |
| `text_days` | integer | How many days recorded text is kept |
| `fresh_prices` | boolean | Fetch the price list every day |
| `otlp_url` | string | OpenTelemetry collector. Empty: none |
| `otlp_texts` | boolean | Send recorded text to the collector too |

### `providers` {#providers}

Providers of models. Their order here is their order on the shared address.

| Field | Type | What it is |
| --- | --- | --- |
| `id` | string | First segment of its path and prefix of its models. Never changes · required |
| `preset` | `anthropic`, `openai`, `gemini`, `azure`, `bedrock`, `vertex`, `openrouter`, `mistral`, `deepseek`, `xai`, `groq`, `together`, `fireworks`, `cerebras`, `nvidia`, `opencode`, `cliproxy`, `ollama`, `vllm`, `lmstudio` | A vendor that we know: fills in name, kind, address, formats, paths, billing and prices. Fields written here are taken instead |
| `name` | string | What people see |
| `kind` | `anthropic`, `openai`, `azure`, `gemini`, `openrouter`, `opencode-go`, `vertex`, `compatible` | How it is spoken to |
| `address` | string | Without a slash at the end |
| `formats` | several of `messages`, `responses`, `chat`, `embeddings`, `images`, `speech`, `transcriptions`, `rerank`, `gemini` | Which APIs it speaks. Without this and without a preset, Intersection finds out as soon as the provider answers |
| `paths` | object | APIs that do not stand below the address, each with its own path on the same host |
| `billing` | `billed`, `subscription`, `free` | billed: real money. subscription: counted at list price, already paid. free: costs nothing |
| `prices` | string | Whose price list applies: the name of one, or maker for that of whoever made each model. Empty: only prices of your own. Without this and without a preset it becomes maker, once the provider lists models of several makers |
| `zone` | string | Region it serves from, where that changes the price |
| `native` | object[] | In which format single models are asked for, whatever is known of them. The first that fits decides |
| `native[].models` | string | A model by the provider's own name, or a pattern: prod-chat, local-* · required |
| `native[].format` | `messages`, `responses`, `chat`, `embeddings`, `images`, `speech`, `transcriptions`, `rerank`, `gemini` | One of the provider's formats · required |
| `keeps_encoding` | boolean | true passes on the client's own accept-encoding. Some gateways know programs by the exact words of their header fields |
| `headers` | object[] | Sent with every request to it, in the place of the same one from a program. Not for keys |
| `headers[].name` | string | required |
| `headers[].value` | string | required |
| `most_at_once` | integer | How many requests it gets at the same time at most. 0: as many as come |
| `proxy` | string | A proxy without a password, or env:NAME for one with a password. "none": straight, "general": as the whole gateway |
| `enabled` | boolean | false switches it off. `ix export` writes only false |
| `accounts` | object[] | Keys of the provider. An account that is not named stays, unless the section says "only" |
| `accounts[].name` | string | Tells the accounts of one provider apart · required |
| `accounts[].secret` | string | Where the key is: env:NAME, file:/run/secrets/NAME, or none for a server that asks for no key |
| `accounts[].models` | string[] | The only models it may be asked for, by the provider's own names or as patterns: *:free, google/*. ["*"] is every one |
| `accounts[].weight` | integer | Its share of conversations among the accounts of this provider. 0: only when the others do not work |
| `accounts[].enabled` | boolean | false switches it off |

### `aliases` {#aliases}

Names of your own for models.

| Field | Type | What it is |
| --- | --- | --- |
| `name` | string | What programs ask for · required |
| `targets` | string[] | provider/model. The first is the main one, the others stand in for it in this order · required |
| `shares` | integer[] | One number for each target: its part of the conversations, such as 80 and 20. 0: it only stands in for the others |

### `people` {#people}

People by email address. With "only", everybody else is suspended.

| Field | Type | What it is |
| --- | --- | --- |
| `email` | string | Who it is · required |
| `name` | string | Used when the person is not here yet; later it is theirs |
| `role` | `owner`, `admin`, `member`, `viewer` | A new person is a member unless this says otherwise |
| `active` | boolean | false suspends: no console, and their keys do not work |
| `blocked` | boolean | true stops their keys, the console still works |
| `limits` | object[] | For all keys of this person together. All of them hold. The list replaces the old one; [] takes the limits away |
| `limits[].usd` | number | Dollars, up to nine digits after the point |
| `limits[].tokens` | integer | Tokens of every kind together, those from the cache too |
| `limits[].requests` | integer | Requests that go to a provider. Only per minute |
| `limits[].per` | `minute`, `hour`, `day`, `week`, `month` | By the calendar, in the time zone of the installation. Dollars not per minute · required |
| `limits[].only` | string | Only these models count: openai/*, *opus*. Not per minute |
| `limits[].each` | `amount`, `equal` | Only for projects, in dollars. amount: for each person apart. equal: an equal part of the project's own limit for the same time, without an amount here |
| `access` | object or `"none"` | What all keys of this person together may use. The rule replaces the old one. "none": no rule of their own, so a member has the one from the settings |
| `access.providers` | object[] or null | Only these providers, not one that is added later. Left out: all of them. []: none |
| `access.providers[].id` | string | ID of the provider · required |
| `access.providers[].accounts` | string[] or null | Only these accounts of it, by name. Left out: all of them |
| `access.models` | string[] or null | Only these models: names, aliases or patterns like openai/* and *:free. Left out: all of them. []: none |

### `projects` {#projects}

What money is spent on.

| Field | Type | What it is |
| --- | --- | --- |
| `id` | string | What programs send as x-ix-project. Never changes · required |
| `name` | string | What people see. A new project needs one |
| `open` | boolean | true lets everybody name it with a personal key. Leave out members then |
| `members` | string[] | Only these people may name it with a personal key. The list replaces the old one |
| `blocked` | boolean | true stops everything that counts towards it |
| `expires_at` | string | When it ends with all its keys, like 2027-01-23T09:00:00Z. "never" takes the end away |
| `pays_alone` | boolean | true counts work with a personal key only for the project, not for the person and the key. The project needs a limit in dollars |
| `limits` | object[] | For everything that counts towards the project. All of them hold. The list replaces the old one; [] takes the limits away |
| `limits[].usd` | number | Dollars, up to nine digits after the point |
| `limits[].tokens` | integer | Tokens of every kind together, those from the cache too |
| `limits[].requests` | integer | Requests that go to a provider. Only per minute |
| `limits[].per` | `minute`, `hour`, `day`, `week`, `month` | By the calendar, in the time zone of the installation. Dollars not per minute · required |
| `limits[].only` | string | Only these models count: openai/*, *opus*. Not per minute |
| `limits[].each` | `amount`, `equal` | Only for projects, in dollars. amount: for each person apart. equal: an equal part of the project's own limit for the same time, without an amount here |
| `access` | object or `"none"` | What the project's keys, and every request that counts towards it, may use. The rule replaces the old one. "none": no rule |
| `access.providers` | object[] or null | Only these providers, not one that is added later. Left out: all of them. []: none |
| `access.providers[].id` | string | ID of the provider · required |
| `access.providers[].accounts` | string[] or null | Only these accounts of it, by name. Left out: all of them |
| `access.models` | string[] or null | Only these models: names, aliases or patterns like openai/* and *:free. Left out: all of them. []: none |

### `sign_in` {#sign-in}

Ways to sign in through OpenID Connect, in the order of their buttons.

| Field | Type | What it is |
| --- | --- | --- |
| `id` | string | Part of the address people come back to. Never changes · required |
| `name` | string | On the button |
| `issuer` | string | https, exactly as the provider writes it |
| `client_id` | string | What the provider calls this installation |
| `client_secret` | string | Where the secret is: env:NAME, file:/run/secrets/NAME, or none for a public client |
| `scopes` | string | Separated by spaces, openid among them. Empty: openid profile email, and the scope named like groups_claim if the provider offers one |
| `groups_claim` | string | Field of the token with the groups |
| `domains` | string[] | Only addresses in these domains. Empty: any |
| `default_role` | `owner`, `admin`, `member`, `viewer`, `none` | What somebody becomes whom no rule fits. none: they do not come in |
| `trust_email` | boolean | Believe addresses that the provider does not call verified. Microsoft Entra needs it |
| `enabled` | boolean | false hides the button and closes the way |
| `rules` | object[] | What groups give. The list replaces the old one |
| `rules[].group` | string | As the provider sends it · required |
| `rules[].role` | `owner`, `admin`, `member`, `viewer` | The highest of several roles counts |
| `rules[].project` | string | ID of a project that this group may name |

### `channels` {#channels}

Where notifications go.

| Field | Type | What it is |
| --- | --- | --- |
| `name` | string | What people see · required |
| `kind` | `slack`, `webhook` | How messages look |
| `address` | string | Where the address is: env:NAME or file:/run/secrets/NAME. Whoever knows it can write there |
| `events` | several of `limit_near`, `limit_reached`, `provider_in_trouble`, `account_refused`, `key_expires`, `backup_late`, `disk_low` | What it is told about. A new channel needs this list |
| `enabled` | boolean | false switches it off |

<!-- /gen -->
