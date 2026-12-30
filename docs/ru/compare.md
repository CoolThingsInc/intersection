---
title: "Сравнение: Bifrost, LiteLLM и OpenRouter"
menu: Сравнение
description: Что у кого лучше, со ссылками на их собственную документацию
keywords: альтернатива замена bifrost litellm openrouter portkey enterprise бесплатно sso цена отличия
---

# Сравнение: Bifrost, LiteLLM и OpenRouter

Проверено 26 декабря 2026 года по документации самих проектов. Нашли устаревшее — [напишите нам](https://github.com/CoolThingsInc/intersection/issues), исправим.

## Шлюзы, которые запускают у себя

| | Intersection | Bifrost 2.9 | LiteLLM 1.115 |
|---|---|---|---|
| Вход через Google, Okta, Entra | Есть, по OpenID Connect | [Enterprise](https://docs.getbifrost.ai/enterprise/user-provisioning.md) | [Бесплатно до 5 человек](https://docs.litellm.ai/docs/enterprise) |
| Проекты со своим бюджетом | Есть | [Enterprise](https://docs.getbifrost.ai/enterprise/projects.md) | [Enterprise](https://docs.litellm.ai/docs/enterprise) |
| Бюджеты без проектов | На ключи и людей | [На виртуальные ключи, команды и клиентов](https://docs.getbifrost.ai/features/governance/budget-and-limits.md) | [На ключи, пользователей и команды](https://docs.litellm.ai/docs/proxy/budgets) |
| Что можно открыть одному ключу | [Поставщиков, отдельные учётные записи и модели](keys.md#models) | [Поставщиков, их ключи API и модели](https://docs.getbifrost.ai/features/governance/virtual-keys.md) | [Модели](https://docs.litellm.ai/docs/proxy/model_access) |
| Журнал действий | Есть | [Enterprise](https://docs.getbifrost.ai/enterprise/audit-logs.md) | [Enterprise](https://docs.litellm.ai/docs/enterprise) |
| Уведомления в Slack и на вебхук | Есть | [Enterprise](https://docs.getbifrost.ai/enterprise/alerting/overview.md) | [Есть](https://docs.litellm.ai/docs/proxy/alerting) |
| Хранилище | Один том | [Один том или PostgreSQL](https://docs.getbifrost.ai/deployment-guides/overview.md) | [PostgreSQL для ключей](https://docs.litellm.ai/docs/proxy/virtual_keys), [Redis для нескольких копий](https://docs.litellm.ai/docs/proxy/prod) |
| Несколько копий как один шлюз | Нет | [С одним файлом настроек на всех](https://docs.getbifrost.ai/deployment-guides/how-to/multinode.md), а согласует их между собой только [Enterprise](https://docs.getbifrost.ai/enterprise/clustering.md) | [Есть](https://docs.litellm.ai/docs/proxy/prod) |
| Поставщики | Любые с API как у OpenAI, Anthropic или Gemini | [Больше 20](https://docs.getbifrost.ai/overview.md) | [Больше 100](https://docs.litellm.ai/docs/enterprise) |
| Один формат для всех поставщиков | [Для программ, которые пишут в Messages или Responses](providers.md#translation) | [Есть](https://docs.getbifrost.ai/overview.md) | [Есть](https://docs.litellm.ai/docs/enterprise) |
| Повторяет неудачный запрос | Только на другом аккаунте, у другого поставщика с той же моделью или на запасной модели и только если поставщик точно не начал работу | [Повторы и запасные модели, настраиваются](https://docs.getbifrost.ai/features/fallbacks.md) | [Повторы и запасные модели, настраиваются](https://docs.litellm.ai/docs/routing) |
| Инструменты (MCP) | Нет | [Есть](https://docs.getbifrost.ai/mcp/overview.md) | [Есть](https://docs.litellm.ai/docs/mcp) |
| Проверка содержания | Нет | [Enterprise](https://docs.getbifrost.ai/enterprise/guardrails.md) | [Есть, часть по лицензии](https://docs.litellm.ai/docs/enterprise) |
| Готовые ответы из кэша | Нет | [Есть](https://docs.getbifrost.ai/features/semantic-caching.md) | [Есть](https://docs.litellm.ai/docs/proxy/caching) |

## Замеры рядом {#measured}

Intersection 0.6.4, Bifrost 2.10.0 и LiteLLM 1.116.0 мерили на одном свободном сервере: 4 ядра AMD EPYC 9V45, 16 ГБ памяти, Debian 13. Запросы слала и поставщика изображала наша программа на той же машине. У каждого было 20 ключей с лимитом в долларах и в токенах и включённый журнал запросов без текстов. Остальное в Bifrost осталось как есть. LiteLLM настроен по [его странице для рабочей установки](https://docs.litellm.ai/docs/proxy/prod): по одному процессу на ядро, расход пишется раз в 60 секунд.

| | Intersection | Bifrost 2.10.0 | LiteLLM 1.116.0 |
|---|---:|---:|---:|
| Образ Docker, сжатый | 14 МБ | 130 МБ | 534 МБ |
| Первый запуск | 0,18 с | 6,5 с | 30 с |
| Память без работы | 60 МБ | 487 МБ | 4,7 ГБ |
| Память, 1000 ответов идут сразу | 96 МБ | 1,9 ГБ | 7,4 ГБ |
| Память, 4000 ответов идут сразу | 131 МБ | 5,9 ГБ | 9,7 ГБ |
| Задержка перед началом ответа, по одному | 0,4 мс | 1,2 мс | 23 мс |
| Задержка перед началом ответа, по 100 сразу | 0,1 мс | 27 мс | 430 мс |
| Коротких запросов в секунду | 16 078 | 4 977 | 149 |
| Процессор на 1000 коротких запросов | 0,10 с | 0,70 с | 23 с |
| Процессор без работы | 0,3% одного ядра | 0,3% | 0,3% |
| Ответы, переданные байт в байт | 2 109 338 из 2 109 338 | 0 из 824 842 | 13 560 из 34 401 |
| Запросы, найденные в его журнале | 100% | 53% | 100% |

Каждое число — среднее по величине из трёх прогонов, а в двух строках про ответы, которые идут сразу, — среднее двух. LiteLLM посчитан вместе с PostgreSQL, без которого у него нет ключей и лимитов, и только образ — без него. [Все числа](https://github.com/CoolThingsInc/intersection/blob/main/bench/results/2026-12-30-server.md) и [программа, которая мерила](https://github.com/CoolThingsInc/intersection/tree/main/bench), лежат в репозитории. Чтобы повторить замер с той версией, которая у вас в папке, назовите свободный сервер с Linux, `sqlite3` и PostgreSQL, куда вы заходите по SSH и где `sudo` не спрашивает пароль:

```sh
mise run release try
bench/server.sh SERVER
```

- **Между Intersection и Bifrost вы заметите память, а не скорость.** Модель думает сотни миллисекунд, так что ни один из них не замедляет её заметно для человека. LiteLLM столько же добавляет сам, когда сто ответов начинаются одновременно.
- **LiteLLM рассчитан на то, что серверов станет больше.** Его авторы советуют [закладывать около 100 запросов в секунду](https://docs.litellm.ai/docs/benchmarks) на четыре процесса, у нас он держал 149, когда всё стояло на одной машине. Журнал у него полный, стоимость верная.
- **Bifrost терял записи журнала под полной нагрузкой,** когда тысячи запросов в секунду шли минутами. Как он ведёт себя в спокойный день, мы не мерили. Intersection отказывает в запросе, который не может записать.
- **Bifrost писал каждый ответ заново** на адресах, по которым мы его спрашивали, `/openai` и `/anthropic`, а LiteLLM — все, кроме потоковых ответов Claude в формате Messages. Текст и число токенов были целы, отличались только байты. У Bifrost есть и [адреса, которые пропускают запрос насквозь](https://docs.getbifrost.ai/integrations/passthrough.md), их мы не мерили.
- **Не измерено:** сколько стоит шифрование между шлюзом и поставщиком, как ведут себя Bifrost с PostgreSQL и LiteLLM с Redis, и [шлюз на Rust](https://docs.litellm.ai/blog/rust-messages-native-gateway), который есть у LiteLLM и включается отдельно. По его собственному описанию, он отвечает на запросы к Claude в формате Messages от ключей без денежного лимита, а остальное отдаёт шлюзу на Python.

## OpenRouter

OpenRouter — сервис, его не устанавливают. Вы покупаете у него кредиты, а он платит поставщикам. Запросы стоят [столько же, сколько у самого поставщика](https://openrouter.ai/docs/faq). За кредиты берётся [комиссия](https://openrouter.ai/pricing): на тарифе Business 8%, на Standard 5,5%, причём [картой не меньше $0.80, а криптовалютой 5%](https://openrouter.ai/docs/faq). Вход через свою систему учётных записей есть [на тарифе Enterprise](https://openrouter.ai/pricing).

Их можно использовать вместе: добавьте OpenRouter как поставщика, а ключи и лимиты для команды держите здесь.

## Возьмите другое, если

- **Код пишет в Chat Completions, а нужен Claude от Anthropic.** [Bifrost](https://docs.getbifrost.ai/overview.md) и [LiteLLM](https://docs.litellm.ai/docs/enterprise) это переведут. Intersection [переводит](providers.md#translation) то, что написано в Messages и Responses.
- **Шлюз должен пережить потерю сервера.** Intersection — один процесс и один файл базы. Он сам поднимается меньше чем за секунду, но на двух машинах сразу не работает. Это в планах.
- **Проверка содержания, инструменты или готовые ответы нужны в самом шлюзе.** Проверка содержания в планах, остальное нет.
- **В вашей компании вход только через SAML.** Intersection умеет OpenID Connect.
- **Вы не хотите держать сервер.** Берите OpenRouter.
- **Нужны годы работы у других.** Intersection новый.

## Возьмите Intersection, если

- Ваши люди работают в Claude Code. Он [теряет часть функций, если шлюз выбрасывает заголовки или поля, которых не знает](https://code.claude.com/docs/en/llm-gateway-protocol). Если поставщик назван в адресе, здесь в теле не меняется ни байта.
- Нужны вход через SSO, проекты и журнал действий, а покупать ради них лицензию не хочется.
- Нужны лимиты, на которые можно положиться. Модель без цены при лимите в деньгах получает отказ, а не считается бесплатной.
