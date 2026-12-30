---
title: The provider had an error
description: Something broke on the provider's side
keywords: 500 502 503 504 provider error internal server error outage
fix: Try again later, or use another provider
---

# The provider had an error

<!-- gen:status provider_failed -->

`provider_failed` · HTTP 5xx · the provider’s answer, passed on unchanged

<!-- /gen -->

Your program almost always gets the provider's answer word for word. This code is then not in it; you see it only in the console. If the text says "did not give a usable answer", [the words are ours](#ours).

The provider admits the fault is its own. Your request is most likely fine.

## If you use the key

Try again in a minute. Claude Code and the SDKs do it a few times by themselves. If it does not pass, use another model or provider.

## If you run the gateway

Look at how many people see it. If it is everyone on one provider, open its status page and tell the team which model to use meanwhile. If it is one request over and over, compare it with others: a few providers answer 500 to a request they do not understand.

## If the text says "did not give a usable answer" {#ours}

Then Intersection kept the provider's answer back and wrote this text, with a link and HTTP 502. Sending the request again does not help until someone fixes the cause.

**"It sent us to another address."** The provider answered with a redirect. Intersection neither follows it nor passes it on, because the provider's key or yours would go along. If you run the gateway, open the provider and compare its address with the provider's own documentation. Often it begins with `http://` instead of `https://`, or it is out of date. If the address was right and nobody has changed it, do not enter the new one: a stranger may be answering in the provider's place.

**"Its model list could not be read."** This happens only when a program asks for the list of models with a key that may use some of them. Intersection could not cut the list down to those, so it shows none. Requests to the models themselves still work.

## What it looks like

<!-- gen:look provider_failed -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: 500 ‹the provider’s words›. This is a server-side issue, usually temporary — try again in a moment. If it persists, check your inference gateway (ix.example.com).
```

**Codex**

```text
ERROR: We’re currently experiencing high demand, which may cause temporary errors.
```

**SDK**

Anthropic’s SDK throws `InternalServerError`, OpenAI’s `InternalServerError`.

<!-- /tabs -->

<!-- /gen -->
