---
title: Quick start
description: From docker run to the first answer in Claude Code or Codex
keywords: install docker run start setup first owner try getting started two minutes
---

# Quick start

You need Docker and an API key from any provider: Anthropic, OpenAI, OpenRouter or another.

1. **Start it:**

```sh
docker run -d --name intersection -p 127.0.0.1:8080:8080 -v intersection:/data ghcr.io/coolthingsinc/intersection
```

Only this computer can reach it like that. [Letting others in](install.md#address) takes a proxy with HTTPS: without one, passwords and keys would cross the network in the clear.

2. **Get the link for the first sign-in:**

```sh
docker logs intersection
```

It prints an address that ends in `/#setup/` and a code. Without that code nobody can become the first owner.

3. **Open the link** and enter your name, email and a password of at least 12 characters. You are the owner now.

4. **Add a provider.** Choose it from the list, paste its key and press **Check**, then **Add**. The key is stored encrypted and is never shown again.

5. **Connect this computer.** The console shows one line under [Connect a computer](https://ix.example.com/#connect). Paste it into the terminal, and it sets up Claude Code, Codex, omp and OpenCode. [What it changes](connect.md#changes)

6. **Ask something** in one of them. Claude Code and Codex are ready if your provider has a model of their own maker. For [any other model](providers.md#translation) choose it under **Connect** first. The request appears in the console with its model, tokens and cost. It is a real one, so the provider charges a little for it.

<!-- only:installation -->

No agent at hand? Send the first request from here. The secret of your key is under **Connect**, **API key**. This one needs a provider with Claude, such as Anthropic:

```http send
POST https://ix.example.com/v1/messages
Authorization: Bearer sk-ix-…
Content-Type: application/json
anthropic-version: 2023-06-01

{
  "model": "claude-haiku-5-5",
  "max_tokens": 300,
  "stream": true,
  "messages": [{ "role": "user", "content": "What is an LLM gateway for? Be brief." }]
}
```

And this one OpenAI:

```http send
POST https://ix.example.com/v1/responses
Authorization: Bearer sk-ix-…
Content-Type: application/json

{
  "model": "gpt-6-luna",
  "stream": true,
  "input": [{ "role": "user", "content": "What is an LLM gateway for? Be brief." }]
}
```

<!-- /only -->

If an error comes back, its text says what to do. [All causes](errors/index.md)

## What next {#next}

- Put it on a server with its own address: [Install](install.md)
- Let your team in: [A team on Claude Code and Codex](recipes/team.md)
- Connect a product: [Connect a backend or a bot](backend.md)

## Remove it {#remove}

First [undo the connection](connect.md#undo) on your computer, while the address still answers. Then remove the container. The data stays in the volume, and the command from step 1 brings everything back:

```sh
docker rm -f intersection
```

**The next command deletes all keys, spending, settings and backups for good.** An [installation for your team](install.md#docker) has a volume of the same name, so run it only if this one was a trial:

```sh
docker volume rm intersection
```
