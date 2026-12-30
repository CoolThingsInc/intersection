---
title: Models on your own machines
description: Ollama, vLLM and anything else with a compatible API
keywords: ollama vllm local self-hosted llama.cpp lm studio gpu free price host.docker.internal
---

# Models on your own machines

A server with a GPU runs open models for the team. By the end they are reached at the same address as everything else, with the same keys and the same log.

1. **Find the address as Intersection sees it.** Ollama listens on port [11434](https://docs.ollama.com/api/openai-compatibility.md), vLLM on [8000](https://docs.vllm.ai/en/latest/getting_started/quickstart.html). If Intersection runs in a container, `localhost` there means the container itself. Use the machine's name or address in your network, or with Docker Desktop `host.docker.internal`.

2. **Check it from the same place:**

```sh
curl http://gpu-server:11434/v1/models
```

3. **Open [Providers](https://ix.example.com/#providers) and add Ollama, vLLM or LM Studio** from the list. For anything else, choose **Any other address** and enter it. Programs then ask for the model by its own name, `gemma4:31b`, or with the provider in front, `ollama/gemma4:31b`.

4. **Press Check, then Add.** Is the server off right now? Press **Add anyway**.

5. **Decide whether it costs anything.** Ollama, vLLM and LM Studio are marked as free, and free models pass any money limit. [Prices of your own](../providers.md#prices) make sense when you want to share the cost of the server between projects.

## Which programs can use it {#clients}

Both Ollama and vLLM understand OpenAI's Chat Completions and Responses and Anthropic's Messages. So the OpenAI and Anthropic SDKs work, and Claude Code and Codex can start. How well they work is up to the model: these agents were made for much larger ones. Ollama [supports only part](https://docs.ollama.com/api/anthropic-compatibility.md) of both APIs.

## If the server is busy {#busy}

Your own server takes a few requests at a time and queues the rest. Intersection waits 15 minutes and then answers [`provider_timeout`](../errors/provider_timeout.md). If that happens, start fewer requests at once.
