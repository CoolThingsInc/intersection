---
title: Security
description: What is stored, who can read it, and what to protect
keywords: security encryption secrets network vpn internet exposed privacy gdpr certificate ca blood language audit data stored
---

# Security

## What to protect {#protect}

Whoever has the volume `/data` together with `secret.key` has your providers' keys and the API keys that can be copied again. Keep the key apart with `IX_SECRET_KEY_FILE` if others can reach the volume or its backups.

## What is stored and how {#stored}

| What | How |
|---|---|
| Secrets that programs present, sessions, API tokens | A SHA-256 fingerprint, and of keys and tokens the last four characters. They cannot be restored |
| API keys that you made in the console with **Show the key** | The fingerprint too, and the key itself encrypted with AES-256-GCM, so that it can be [copied again](keys.md#copy) |
| Providers' keys | Encrypted with AES-256-GCM. Or not stored at all, if you [read them from a file or a variable](providers.md#add) |
| Passwords | Argon2id |
| Text of requests and answers | Not stored. Exceptions: a provider's error, up to 2 KB, and [keys an owner is recording](keys.md#record) |
| Records of requests: who, when, from which address, model, cost | 30 days, or as long as you [choose](https://ix.example.com/#settings/storage) |
| Audit log | For good |

Intersection sends nothing about you or itself to us. Apart from what you have set up yourself, such as providers, sign-in systems, alerts and telemetry, it calls one address: the price list, once a day, and you can turn that off.

Remember that your prompts go to the providers, and their terms apply there.

## Secrets from elsewhere {#secrets}

The key of a provider, the secret of a sign-in system and the address of a webhook can be read from a file or a variable. Only an owner can name such a place, because whoever names it also decides where the secret is sent. An admin could otherwise have everything in the server's variables and files sent to an address of their own. Some places are closed to owners too:

- **Files** have to be below `/run/secrets`, or below one more folder that you name in `IX_SECRETS_DIR`. That folder cannot be inside `/data`. Links that lead out of it do not work.
- **Variables** can have any name that does not begin with `IX_`.

A saved key cannot be got out by a detour either. If a provider's address gets another host, port or scheme, its saved keys are erased, and [you enter them again](providers.md#add). The same goes for the secret of a sign-in system and the headers of an OpenTelemetry receiver.

## Open to the internet or not {#network}

If you can, keep it inside your network or VPN. A key found in somebody's code is then useless from outside.

If it has to be open, for a cloud backend or a cloud directory with SCIM:

- serve it only over HTTPS: once its address begins with `https://`, nobody can sign in over plain HTTP;
- turn off passwords and use [your company's sign-in](sso/index.md);
- give every key a limit, so a stolen one stops early.

Nobody can take over a new installation before you: the first owner needs the code from the server's log.

Admins can add a provider at any address, also inside your network, so their rights reach as far as the server does. Only the addresses where clouds give a machine its credentials, such as `169.254.169.254` or `168.63.129.16` at Azure, are never called.

## Certificates {#ca}

Certificates of providers and sign-in systems are always checked, and there is no switch to stop that. If a server in your network uses your own authority, give its certificate in PEM format:

```sh
IX_CA_FILE=/run/secrets/company-ca.pem
```

## Through your company's proxy {#proxy}

If servers in your network reach the internet only through a proxy, name it before the start. HTTP proxies and SOCKS5 work, with a name and a password if yours wants them:

```sh
IX_PROXY=http://proxy.example.com:3128
IX_NO_PROXY=models.example.com
```

Everything that leaves the gateway goes through it: requests to providers, sign-in, notifications, prices. Names without a dot, such as `ollama`, and private addresses are called without it, and so is what you list in `IX_NO_PROXY`: `example.com` stands for everything below it too.

The proxy sees which server is called and nothing more, because the encryption runs from the gateway to the provider. A proxy that opens the traffic and signs it with its own certificate works once that authority is in [`IX_CA_FILE`](#ca).

An HTTP proxy has to allow `CONNECT` to the ports of your providers. If it does not, `Test` at the provider shows what the proxy has answered.

## What it is built with {#built}

Intersection is written in [Blood](https://github.com/anomalyco/blood), a language that came out in December 2026. Its makers call it early pre-alpha. Its cryptography and TLS are unaudited, and they [advise against using them in production](https://github.com/anomalyco/blood#readme). So encryption and certificates on every connection out are the business of OpenSSL, and the TLS of Blood is not in the program. The standard `sqlite3` checks every backup.

From Blood's cryptography we still use SHA-256 for fingerprints of secrets, Argon2id for passwords, AES-256-GCM for the secrets we store, a comparison in constant time, and random numbers for new secrets. SHA-256, Argon2id and AES-256-GCM are tested against official test vectors and against OpenSSL or BoringSSL. That is a test, not an audit: no outside security audit of Intersection has been made.

An error that crashes the process is still possible. A supervisor starts it again within a second and keeps the port open. Answers running at that moment are cut, but finished requests stay counted.

OpenSSL is part of the same process, next to your providers' keys. If a hole in it becomes known, the fix comes with a new version of Intersection, so [upgrade](upgrade.md) soon after a security release.
