---
title: Commands, settings and metrics
description: Everything the program itself can list
keywords: reference cli commands ix environment variables settings ix_ metrics prometheus list
---

# Commands, settings and metrics

Where you type a command depends on how you installed Intersection. The pages show the first way.

| Installed with | Command |
|---|---|
| Docker | `docker exec intersection ix doctor` |
| Compose | `docker compose exec intersection ix doctor` |
| Linux without containers | `ix doctor`, as root |
| Kubernetes | `kubectl exec deployment/intersection -- ix doctor` |

## Commands {#commands}

<!-- gen:commands -->

| Command | What it does |
| --- | --- |
| `ix start` | Run everything: the port, the gateway behind it, hourly copies of the database |
| `ix serve` | Run the gateway |
| `ix dev` | Try everything here and now: a gateway, a fake provider, a made-up company, a ready key |
| `ix tail` | Follow requests as they happen. Reads the database only, so the gateway notices nothing |
| `ix show` | Show everything about one request, also while the gateway is down |
| `ix replay` | Play a recorded exchange again and show the first byte that is not as it was |
| `ix apply` | Bring providers, projects, people, sign-in and settings to what a file says |
| `ix export` | Print the setup as a file for `ix apply`, without secrets |
| `ix setup` | Print the link that makes the first owner |
| `ix login` | Print a link that signs somebody in, once and for ten minutes |
| `ix fake` | Run a fake provider; the model's name picks its behaviour |
| `ix backup` | Copy the database and check the copy |
| `ix restore` | Put a copy in the place of the database; the present one is kept beside it |
| `ix doctor` | Check this installation and say what to do |
| `ix health` | Exit 0 when the local gateway answers |
| `ix reasons` | Print every reason a request can fail, as JSON |
| `ix config` | Print the settings in force, as JSON |
| `ix api` | Print the API as OpenAPI 3.1, as JSON |
| `ix metrics` | Print every metric of /metrics, as JSON |
| `ix version` | Print version, commit and build time, as JSON |

<!-- /gen -->

## Settings {#settings}

Variables for what has to be known before the start. Everything else is in the console.

<!-- gen:settings -->

| Variable | Default | What it is |
| --- | --- | --- |
| `IX_PUBLIC_URL` | `http://127.0.0.1:8080` | The address people use, for links and connection lines. Until it is set here or in the console, it is the one an owner first opens the console with |
| `IX_NAME` | `Intersection` | What this installation calls itself. The console can change it |
| `IX_LISTEN` | `8080` | Port |
| `IX_DATA` | `/data` | Folder with everything that must survive: the database, backups, recorded requests |
| `IX_SECRET_KEY_FILE` | `/data/secret.key` | File with the key that provider secrets are encrypted with. It is made on the first start. Keep a copy apart from the backups |
| `IX_SECRETS_DIR` |  | A folder beside /run/secrets from which file:/PATH may read a secret |
| `IX_TRUSTED_PROXIES` | `127.0.0.0/8,::1/128` | Networks of your proxies, separated by commas: only what comes from there may say who the client is |
| `IX_CA_FILE` |  | PEM file with your own certificate authority, for providers inside your network |
| `IX_PROXY` |  | Proxy between this gateway and the internet, such as http://proxy.example.com:3128 or socks5://name:password@10.0.0.5:1080. Names without a dot and private addresses are called without it |
| `IX_NO_PROXY` |  | Who else is called without the proxy, separated by commas: example.com stands for everything below it too |
| `IX_OWNER_EMAIL` |  | Whoever first signs in through single sign-on with this email becomes the owner |
| `IX_OIDC_ISSUER` |  | Address of your OpenID Connect provider, to sign in without opening the console first |
| `IX_OIDC_CLIENT_ID` |  | Client ID it gave to this installation |
| `IX_OIDC_CLIENT_SECRET` |  | Client secret it gave to this installation |
| `IX_PROVIDER_…` |  | Key of a provider to begin with, such as IX_PROVIDER_OPENAI. Read on the first start only |
| `IX_PRICES_URL` | `https://raw.githubusercontent.com/CoolThingsInc/intersection/prices/prices.json` | Where a newer price list is fetched every day. A company without internet names its own copy; empty fetches nothing |

<!-- /gen -->

## Metrics {#metrics}

At `https://ix.example.com/metrics`, with an [API token](people.md#tokens).

<!-- gen:metrics -->

| Metric | Labels | What it shows |
| --- | --- | --- |
| `ix_requests_total` | `provider`, `status`, `reason` | Requests by how they ended |
| `ix_overhead_seconds` |  | Time the gateway itself took before a request left for its provider |
| `ix_first_byte_seconds` | `provider` | Time from sending a request to the first byte of the answer |
| `ix_streams` |  | Requests running now |
| `ix_cost_usd_total` | `provider`, `billing` | Cost at list price, in dollars |
| `ix_tokens_total` | `provider`, `kind` | Tokens by kind. No token is counted under two kinds |
| `ix_retries_total` | `provider`, `why` | Attempts that failed and were followed by another one: the status of the answer, or no_connection |
| `ix_account_resting` | `provider`, `account` | 1 while an account is left alone because it did not work |
| `ix_store_queue` |  | Records waiting for the disk |
| `ix_store_commit_seconds` |  | Time one write to the disk took |
| `ix_usage_missing_total` |  | Answers whose usage the provider did not tell, or told in part |
| `ix_price_missing_total` |  | Answers that cost nobody knows how much, because their model has no price |
| `ix_log_lines_lost_total` |  | Log lines that nobody read in time |
| `ix_exports_lost_total` |  | Requests and audit lines that did not reach the OpenTelemetry collector |

<!-- /gen -->
