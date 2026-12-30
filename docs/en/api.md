---
title: API
description: What the console does, for your scripts
keywords: api rest endpoints token openapi script automation terraform csv export usage requests keys
---

# API

The console works through this API, so a script can do almost everything the console can. Only somebody who has signed in can create API tokens, test a sign-in service or change how a person signs in. Create an [API token](people.md#tokens) and send it with every request. What it may do depends on its role.

```sh
curl -fsS "https://ix.example.com/api/usage?from=2026-12-01&to=2026-12-24&group=project" \
  -H "Authorization: Bearer $INTERSECTION_TOKEN"
```

## Rules {#rules}

- Everything is under `https://ix.example.com/api`.
- **Money** is in billionths of a dollar, in fields that end in `_nusd`. $5 is `5000000000`.
- **Time** is UTC, as in `2026-12-24T09:00:00Z`. The days in `from` and `to` are the installation's days, both included. Requests and the audit log also take a time there.
- **`null`** means there is no value: a cost of `null` is unknown, not zero.
- **`PATCH`** changes only the fields you send. `limits` is replaced as a whole.
- **Long lists** come in pages. Send the `next` you got as `cursor`, until it is `null`.
- **`Accept: text/csv`** gives the same rows as a table.

## Errors {#errors}

```json
{
  "error": {
    "code": "name_taken",
    "message": "There is already a key named Support bot."
  }
}
```

| Status | Code | Meaning |
|---|---|---|
| 400 | `invalid` | Something in the request is wrong, `message` says what |
| 401 | `unauthorized` | No token, or it does not work |
| 403 | `not_allowed` | The token's role may not do this, or only a person who has signed in may |
| 403 | `project_key` | A repository is tied to a project only with a personal key, and this one belongs to a project |
| 404 | `not_found` | There is no such thing |
| 409 | `name_taken`, `in_use` | The name exists already, or the thing is still in use |
| 409 | `no_models` | There is no provider yet, or none has named its models, so no program can be connected |
| 410 | `gone` | The connection line has been used, replaced or has expired. Make a new one |
| 429 | `wait` | Too many wrong passwords for this address. The `retry-after` header says for how long |
| 502 | `no_answer` | A provider did not answer |
| 503 | `storage_unavailable` | The database cannot be written, or the change is saved and the gateway has not taken it over yet. `message` says which |

These are errors of the API. A refused request to a model has [codes of its own](errors/index.md).

## All calls {#calls}

<!-- gen:api -->

### Keys {#keys}

Keys, the machines that use them, and connecting a computer.

| Call | What it does | Who may |
| --- | --- | --- |
| `GET /api/keys` | List keys | Everyone signed in |
| `POST /api/keys` | Create a key | Owner, Admin, Member |
| `GET /api/keys/{id}` | One key | Everyone signed in |
| `PATCH /api/keys/{id}` | Change a key | Owner, Admin, Member |
| `DELETE /api/keys/{id}` | Delete a key | Owner, Admin, Member |
| `POST /api/keys/{id}/connect` | Get a line that connects a computer | Owner, Admin, Member |
| `PUT /api/keys/{id}/connect/{connect}` | Change what a line sets up | Owner, Admin, Member |
| `GET /api/keys/{id}/connect/{connect}` | What a line would set up | Owner, Admin, Member |
| `POST /api/keys/{id}/devices` | Add a machine by hand | Owner, Admin, Member |
| `POST /api/keys/{id}/devices/{device}/secret` | Copy the secret of a machine again | Owner, Admin, Member |
| `DELETE /api/keys/{id}/devices/{device}` | Disconnect a machine | Owner, Admin, Member |

### Projects {#projects}

What keys belong to besides people.

| Call | What it does | Who may |
| --- | --- | --- |
| `GET /api/projects` | List projects | Everyone signed in |
| `POST /api/projects` | Create a project | Owner, Admin |
| `GET /api/projects/{id}` | One project | Everyone signed in |
| `PATCH /api/projects/{id}` | Rename, block, limit or close a project, and say what it may use | Owner, Admin |
| `DELETE /api/projects/{id}` | Delete a project | Owner, Admin |

### People {#people}

Who may do what, and invitations.

| Call | What it does | Who may |
| --- | --- | --- |
| `GET /api/people` | List people | Owner, Admin, Viewer |
| `GET /api/people/{id}` | One person | Owner, Admin, Viewer |
| `PATCH /api/people/{id}` | Change a role, suspend, block, set limits and what may be used | Owner, Admin |
| `POST /api/invites/open` | Look at an invitation | Anyone, without signing in |
| `POST /api/invites/accept` | Accept an invitation | Anyone, without signing in |
| `GET /api/invites` | Invitations that are still open | Owner, Admin |
| `POST /api/invites` | Invite somebody | Owner, Admin |
| `DELETE /api/invites/{id}` | Withdraw an invitation | Owner, Admin |
| `DELETE /api/people/{id}/sign-in/{provider}` | Take a sign-in provider off somebody's account | Owner |

### Usage {#usage}

What was spent, by whom and on what.

| Call | What it does | Who may |
| --- | --- | --- |
| `GET /api/overview` | What needs somebody, and the main numbers of a period | Everyone signed in |
| `POST /api/overview/hide` | Hide what needs somebody, for yourself | Everyone signed in |
| `POST /api/overview/show` | Show it again | Everyone signed in |
| `GET /api/usage` | What was spent between two days | Everyone signed in |

### Requests {#requests}

The journal: every request, why it failed, what it cost.

| Call | What it does | Who may |
| --- | --- | --- |
| `GET /api/requests` | List requests | Everyone signed in |
| `GET /api/requests/groups` | Requests put together | Everyone signed in |
| `GET /api/requests/{id}` | Everything about one request | Everyone signed in |
| `GET /api/requests/{id}/text/{side}` | A recorded text | Owner |
| `POST /api/requests/{id}/stop` | Stop a running request | Owner, Admin, Member |

### Providers {#providers}

Providers, their accounts, and trying one.

| Call | What it does | Who may |
| --- | --- | --- |
| `GET /api/presets` | Providers that we know | Owner, Admin |
| `GET /api/providers` | List providers and how they do | Owner, Admin, Viewer |
| `POST /api/providers` | Add a provider | Owner, Admin |
| `PATCH /api/providers/{id}` | Change a provider or its place | Owner, Admin |
| `DELETE /api/providers/{id}` | Remove a provider | Owner, Admin |
| `POST /api/providers/{id}/accounts` | Add an account | Owner, Admin |
| `PATCH /api/providers/{id}/accounts/{account}` | Change an account | Owner, Admin |
| `DELETE /api/providers/{id}/accounts/{account}` | Remove an account | Owner, Admin |
| `POST /api/providers/test` | Try an account, saved or not | Owner, Admin |

### Models {#models}

Models, prices and other names for models.

| Call | What it does | Who may |
| --- | --- | --- |
| `GET /api/aliases` | Other names for models | Everyone signed in |
| `PUT /api/aliases/{name}` | Give models another name | Owner, Admin |
| `DELETE /api/aliases/{name}` | Delete another name | Owner, Admin |
| `GET /api/models` | Every model and its price | Everyone signed in |
| `GET /api/prices` | How fresh the price list is | Owner, Admin, Viewer |
| `PUT /api/prices/{provider}/{model}` | Set a price | Owner, Admin |
| `DELETE /api/prices/{provider}/{model}` | Go back to the price list | Owner, Admin |

### Sign-in {#sign-in}

Sessions, passwords and sign-in providers.

| Call | What it does | Who may |
| --- | --- | --- |
| `GET /api/session` | Who is signed in, and how one can sign in | Anyone, without signing in |
| `POST /api/session` | Sign in with a password or a link | Anyone, without signing in |
| `DELETE /api/session` | Sign out | Anyone, without signing in |
| `POST /api/setup` | Become the first owner | Anyone, without signing in |
| `PATCH /api/me` | Change one's own name or password | Everyone signed in |
| `POST /api/me/sign-in/{id}` | Connect a sign-in provider to one's own account | Everyone signed in |
| `DELETE /api/me/sign-in/{id}` | Take a sign-in provider off one's own account | Everyone signed in |
| `GET /api/sessions` | One's own sessions | Everyone signed in |
| `DELETE /api/sessions` | End all of one's sessions, this one too | Everyone signed in |
| `DELETE /api/sessions/{id}` | End one session | Everyone signed in |
| `GET /api/sign-in` | Sign-in providers and their rules | Owner |
| `POST /api/sign-in` | Add a sign-in provider | Owner |
| `PATCH /api/sign-in/{id}` | Change a sign-in provider | Owner |
| `DELETE /api/sign-in/{id}` | Remove a sign-in provider | Owner |
| `POST /api/sign-in/{id}/test` | Go through a sign-in once | Owner |

### Settings {#settings}

The installation, API tokens, alerts and copies of the database.

| Call | What it does | Who may |
| --- | --- | --- |
| `GET /api/channels` | Where alerts go | Owner, Admin |
| `POST /api/channels` | Add a place for alerts | Owner, Admin |
| `PATCH /api/channels/{id}` | Change a place for alerts | Owner, Admin |
| `DELETE /api/channels/{id}` | Remove a place for alerts | Owner, Admin |
| `POST /api/channels/{id}/test` | Send a test alert | Owner, Admin |
| `GET /api/backups` | Copies of the database | Owner |
| `POST /api/backups` | Copy the database now | Owner |
| `GET /api/settings` | Settings of the installation | Owner, Admin |
| `PATCH /api/settings` | Change settings | Owner, Admin |
| `POST /api/settings/otlp/test` | Send a trace to the collector | Owner, Admin |
| `GET /api/tokens` | API tokens | Owner |
| `POST /api/tokens` | Create an API token | Owner |
| `DELETE /api/tokens/{id}` | Delete an API token | Owner |

### Audit log {#audit-log}

Who changed what.

| Call | What it does | Who may |
| --- | --- | --- |
| `GET /api/audit` | Who changed what | Owner, Admin, Viewer |

### Gateway {#gateway}

The gateway itself.

| Call | What it does | Who may |
| --- | --- | --- |
| `GET /api/reasons` | Every reason a request can fail | Anyone, without signing in |
| `GET /api/version` | Version of the gateway | Anyone, without signing in |
| `GET /metrics` | Metrics for Prometheus | Owner, Admin, Viewer |
| `GET /api/state` | Who asks, what they may do, how much there is of everything | Everyone signed in |

<!-- /gen -->

`docker exec intersection ix api` prints the same as an OpenAPI description, for generating a client.
