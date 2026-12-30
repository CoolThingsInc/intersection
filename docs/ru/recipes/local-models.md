---
title: Модели на своих машинах
description: Ollama, vLLM и всё остальное с совместимым API
keywords: ollama vllm локальные модели свой сервер llama.cpp lm studio gpu бесплатно цена host.docker.internal
---

# Модели на своих машинах

На сервере с видеокартой работают открытые модели для команды. В итоге они доступны по тому же адресу, что и все остальные, с теми же ключами и тем же журналом.

1. **Узнайте адрес, каким его видит Intersection.** Ollama слушает порт [11434](https://docs.ollama.com/api/openai-compatibility.md), vLLM — [8000](https://docs.vllm.ai/en/latest/getting_started/quickstart.html). Если Intersection в контейнере, `localhost` для него — сам контейнер. Берите имя или адрес машины в вашей сети, а с Docker Desktop — `host.docker.internal`.

2. **Проверьте оттуда же:**

```sh
curl http://gpu-server:11434/v1/models
```

3. **Откройте [Providers](https://ix.example.com/#providers) и добавьте Ollama, vLLM или LM Studio** из списка. Для остального выберите **Any other address** и впишите адрес. Программы просят модель по её имени, `gemma4:31b`, или вместе с поставщиком, `ollama/gemma4:31b`.

4. **Нажмите Check, потом Add.** Сервер сейчас выключен? Нажмите **Add anyway**.

5. **Решите, стоит ли он денег.** Ollama, vLLM и LM Studio отмечены бесплатными, а бесплатные модели проходят под любым лимитом в деньгах. [Свои цены](../providers.md#prices) нужны, если вы хотите разделить стоимость сервера между проектами.

## Какие программы будут работать {#clients}

И Ollama, и vLLM понимают Chat Completions и Responses от OpenAI и Messages от Anthropic. Поэтому SDK обеих компаний работают, а Claude Code и Codex запустятся. Насколько хорошо — зависит от модели: эти агенты рассчитаны на куда более крупные. Ollama [поддерживает оба API частично](https://docs.ollama.com/api/anthropic-compatibility.md).

## Если сервер занят {#busy}

Свой сервер берёт несколько запросов сразу, остальные ставит в очередь. Intersection ждёт 15 минут, а потом отвечает [`provider_timeout`](../errors/provider_timeout.md). Если так случается, запускайте меньше запросов одновременно.
