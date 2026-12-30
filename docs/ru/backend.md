---
title: Подключить бэкенд или бота
description: Адрес и ключ, имена моделей, ошибки, обрывы и ожидание
keywords: сервер server sdk api переменные окружения env openai anthropic python typescript vercel ai повтор таймаут поток картинки эмбеддинги base url заменить ключ секрет ротация
---

# Подключить бэкенд или бота

Создайте ключ, который принадлежит проекту. В окне **Connect**, на вкладке **API key**, скопируйте сам ключ, готовую команду `curl` или две переменные для своей библиотеки: адрес и ключ. Если ключом уже пользуются, сначала нажмите **Show the key**. С официальным SDK этого хватит, код менять не нужно.

<!-- tabs:sdk -->

**OpenAI**

```sh
OPENAI_BASE_URL="https://ix.example.com/v1"
OPENAI_API_KEY="sk-ix-…"
```

**Anthropic**

```sh
ANTHROPIC_BASE_URL="https://ix.example.com"
ANTHROPIC_API_KEY="sk-ix-…"
```

**Gemini**

```sh
GOOGLE_GEMINI_BASE_URL="https://ix.example.com"
GEMINI_API_KEY="sk-ix-…"
```

С поставщиком в адресе, `https://ix.example.com/gemini`, тоже работает. Нынешним библиотекам Google, `@google/genai` и `google-genai`, подходят оба адреса, версию API задавать не нужно.

**Vercel AI SDK**

Адрес Anthropic здесь тоже заканчивается на `/v1`, не как в SDK самого Anthropic.

```ts
const anthropic = createAnthropic({ baseURL: 'https://ix.example.com/v1', apiKey: 'sk-ix-…' })
const openai = createOpenAI({ baseURL: 'https://ix.example.com/v1', apiKey: 'sk-ix-…' })
```

<!-- /tabs -->

Положите секрет к остальным секретам продукта. Потеряли — [скопируйте его снова](keys.md#copy) из списка ключей. Проект указывать не нужно: ключ ему и принадлежит.

Для каждой среды берите свой ключ: Shop production, Shop staging. Тогда расход видно по отдельности, а [лимит](limits.md) на ключе Shop staging рано остановит ошибку в тестах. Если лимит есть и у проекта, он у обоих ключей общий, и тесты могут съесть то, что нужно рабочей версии. Чтобы бюджеты не смешивались, заведите для тестов отдельный проект.

## Проверить {#check}

Этот запрос спрашивает Claude в формате Messages, поэтому нужен поставщик вроде Anthropic. Запрос настоящий и стоит немного денег.

```sh test expect="message_stop"
curl -fsS -N https://ix.example.com/v1/messages \
  -H "Authorization: Bearer sk-ix-…" \
  -H "Content-Type: application/json" \
  -H "anthropic-version: 2023-06-01" \
  -d '{
    "model": "claude-haiku-5-5",
    "max_tokens": 100,
    "stream": true,
    "messages": [{ "role": "user", "content": "ping" }]
  }'
```

## Как назвать модель {#model}

Поставщика Intersection определяет по имени модели:

- `claude-haiku-5-5` — только модель. Если она есть у нескольких поставщиков, решает [порядок в консоли](providers.md#choose), и следующий может заменить первого;
- `openai/gpt-6.3-astra` — поставщик и модель, если нужен именно этот поставщик;
- `fast` — псевдоним, который кто-то создал в консоли. Потом его можно направить на другую модель без выпуска.

Поставщика можно назвать и в адресе: `https://ix.example.com/anthropic/v1/messages`. Тогда тело дойдёт до него без единого изменённого байта. Так делают вызовы, которых общий адрес не знает.

Пишите в формате той модели, которая вам нужна чаще всего: она получит запросы без изменений. Запросы в форматах Messages и Responses доходят и до моделей других изготовителей: Intersection [их переводит](providers.md#translation). Запросы в формате Chat Completions не переводятся.

Тело, которое начинается с `{`, всегда уходит как `application/json`, как бы его ни назвала ваша программа. Поэтому `curl -d` работает и без этого заголовка.

## Что делать с ошибкой {#errors}

Сначала посмотрите, есть ли в ответе заголовок `x-ix-reason`. Есть — ответил Intersection, и в заголовке код, который никогда не меняется. Нет — это слова поставщика.

| Код или номер | Чей ответ | Что делать |
|---|---|---|
| `busy`, `provider_unreachable`, `provider_timeout` | Intersection | Повторить с растущей паузой. После двух последних можно заплатить дважды |
| Любой другой код | Intersection | Не повторять. Записать текст в журнал и сказать владельцу |
| 429, 5xx | Поставщика | Повторить. Если есть `retry-after`, подождать столько |
| 401, 403 | Поставщика | Не повторять. [Ваш ключ исправен](errors/provider_auth.md), сказать владельцу |
| 400, 404 и другие | Поставщика | Не повторять, чинить запрос |

SDK Anthropic и OpenAI так и работают: ещё две попытки там, где это имеет смысл.

Текст отказа показывайте разработчикам, а не пользователям: в нём имя ключа и сумма. Решайте по коду, слова могут измениться.

<!-- tabs:language -->

**TypeScript**

```ts
try {
  await openai.responses.create({ model, input })
} catch (error) {
  if (!(error instanceof OpenAI.APIError)) throw error
  const reason = error.headers?.get('x-ix-reason')
  if (reason === 'budget_exceeded') return pauseUntilTomorrow()
  log.error({ reason, request: error.headers?.get('x-ix-request-id') }, error.message)
  throw error
}
```

**Python**

```python
try:
    client.responses.create(model=model, input=text)
except openai.APIStatusError as error:
    reason = error.response.headers.get("x-ix-reason")
    if reason == "budget_exceeded":
        return pause_until_tomorrow()
    log.error("%s %s %s", reason, error.response.headers.get("x-ix-request-id"), error.message)
    raise
```

<!-- /tabs -->

`x-ix-request-id` есть и в удачном ответе. Пишите его в свой журнал: по этому номеру запрос находится в консоли.

Все коды: [Почему запрос не прошёл](errors/index.md)

## Дождаться конца ответа {#end}

Ответ по частям закончен, только когда пришло последнее событие: `message_stop` в Messages, `response.completed` в Responses, `[DONE]` в Chat Completions.

Если поставщик оборвал ответ, Intersection тоже закрывает соединение и ничего не дописывает. SDK бросит ошибку соединения, а не отказ с кодом. Повтор — это новый запрос, и за него придётся заплатить.

## Сколько ждать {#timeouts}

Intersection ждёт начала ответа 15 минут и столько же — каждой следующей части. Программа обычно сдаётся раньше.

- **SDK [Anthropic](https://platform.claude.com/docs/en/api/sdks/typescript) и [OpenAI](https://github.com/openai/openai-node#timeouts)** ждут 10 минут. `fetch` в Node.js сам закрывает соединение [после 5 минут тишины](https://github.com/nodejs/undici/blob/main/docs/docs/api/Client.md).
- **Модель, которая долго рассуждает,** может молчать минутами. Просите ответ по частям и поднимайте таймаут.
- **Картинка** рисуется до двух минут, и за это время не приходит ни байта.
- **Большому запросу на медленной связи** дано 30 секунд и ещё 20 за каждый пришедший мегабайт, а паузы не дольше 10 секунд. 50 КБ в секунду хватает всегда. Кто медленнее, получает номер 408.

## Картинки {#images}

Каждая повторная попытка рисует новую картинку за новые деньги. Выключите повторы: `maxRetries: 0` в TypeScript, `max_retries=0` в Python.

Ответ может весить несколько мегабайт. Проверьте, что ваш прокси и журнал это выдержат.

## Речь, распознавание и rerank {#sound}

Вызовы те же, что ввели OpenAI и Cohere. Модель называют как везде, псевдоним тоже подойдёт:

| Вызов | Что делает |
|---|---|
| `POST /v1/audio/speech` | Читает текст вслух |
| `POST /v1/audio/transcriptions` | Записывает речь текстом |
| `POST /v1/audio/translations` | Записывает её текстом на английском |
| `POST /v1/rerank` | Ставит документы по порядку: лучший ответ на вопрос первым |

```bash
curl https://ix.example.com/v1/audio/transcriptions \
  -H "Authorization: Bearer $IX_KEY" \
  -F model=openai/whisper-1 -F file=@meeting.m4a
```

В SDK OpenAI это `audio.speech`, `audio.transcriptions` и `audio.translations`. Для Cohere добавьте поставщика через **Any other address** с адресом `https://api.cohere.com/v2`.

Запись может весить до 64 МБ, у поставщика предел обычно ниже. [Как считается цена](usage.md#sound)

## Точный расход в Chat Completions {#usage}

Когда ответ идёт по частям, поставщик сообщает число токенов, только если попросить:

```json
{ "stream": true, "stream_options": { "include_usage": true } }
```

В Vercel AI SDK с `openai-compatible` это `includeUsage: true`. Без этого запрос пройдёт, но стоимость останется неизвестной, а [в лимиты пойдёт оценка](usage.md#marks).

Тогда в конце придёт ещё один кусок с пустым `choices`. Проверьте, что ваш код это переживёт.

## Сменить секрет без остановки {#rotate}

1. Нажмите у того же ключа **Connect** ещё раз, потом **Add another secret**. Появится второй секрет, а старый продолжит работать.
2. Выпустите продукт с новым секретом.
3. На странице ключа, в разделе Devices, нажмите **Disconnect** рядом со старым.
