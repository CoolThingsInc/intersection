---
title: API
description: То, что умеет консоль, для ваших скриптов
keywords: api rest методы токен openapi скрипт автоматизация terraform csv выгрузка расход запросы ключи
---

# API

Консоль работает через этот API, поэтому скрипт может почти всё, что может она. Только тот, кто сам вошёл в консоль, может создавать токены API, проверять систему входа и менять, как человек входит. Создайте [токен API](people.md#tokens) и присылайте его с каждым запросом. Что ему можно, зависит от роли.

```sh
curl -fsS "https://ix.example.com/api/usage?from=2026-12-01&to=2026-12-24&group=project" \
  -H "Authorization: Bearer $INTERSECTION_TOKEN"
```

## Правила {#rules}

- Всё лежит под `https://ix.example.com/api`.
- **Деньги** — в миллиардных долях доллара, в полях с окончанием `_nusd`. $5 — это `5000000000`.
- **Время** — UTC, например `2026-12-24T09:00:00Z`. Дни в `from` и `to` — это дни установки, оба включительно. Запросы и журнал аудита принимают там и время.
- **`null`** значит, что значения нет: стоимость `null` неизвестна, а не равна нулю.
- **`PATCH`** меняет только те поля, которые вы прислали. `limits` заменяется целиком.
- **Длинные списки** приходят страницами. Присылайте полученный `next` как `cursor`, пока он не станет `null`.
- **`Accept: text/csv`** отдаёт те же строки таблицей.

## Ошибки {#errors}

```json
{
  "error": {
    "code": "name_taken",
    "message": "There is already a key named Support bot."
  }
}
```

| Номер | Код | Что значит |
|---|---|---|
| 400 | `invalid` | В запросе что-то не так, что именно — в `message` |
| 401 | `unauthorized` | Токена нет, или он не работает |
| 403 | `not_allowed` | Роли токена это не разрешено, или это может только человек, который вошёл сам |
| 403 | `project_key` | Репозиторий привязывают к проекту только личным ключом, а этот принадлежит проекту |
| 404 | `not_found` | Такого нет |
| 409 | `name_taken`, `in_use` | Имя уже занято, или этим ещё пользуются |
| 409 | `no_models` | Поставщика ещё нет, или он ещё не назвал свои модели, поэтому подключать программы не к чему |
| 410 | `gone` | Строку подключения уже использовали, заменили, или её срок вышел. Сделайте новую |
| 429 | `wait` | Слишком много неверных паролей для этой почты. Сколько ждать, сказано в заголовке `retry-after` |
| 502 | `no_answer` | Поставщик не ответил |
| 503 | `storage_unavailable` | В базу не записать, или изменение сохранено, но шлюз его ещё не подхватил. Что из двух — в `message` |

Это ошибки API. У отказов на запросы к моделям [свои коды](errors/index.md).

## Все вызовы {#calls}

<!-- gen:api -->

### Ключи {#keys}

Ключи, компьютеры с ними и подключение компьютера.

| Вызов | Что делает | Кому можно |
| --- | --- | --- |
| `GET /api/keys` | Список ключей | Всем, кто вошёл |
| `POST /api/keys` | Создать ключ | Owner, Admin, Member |
| `GET /api/keys/{id}` | Один ключ | Всем, кто вошёл |
| `PATCH /api/keys/{id}` | Изменить ключ | Owner, Admin, Member |
| `DELETE /api/keys/{id}` | Удалить ключ | Owner, Admin, Member |
| `POST /api/keys/{id}/connect` | Получить строку, которая подключает компьютер | Owner, Admin, Member |
| `PUT /api/keys/{id}/connect/{connect}` | Изменить, что настроит строка | Owner, Admin, Member |
| `GET /api/keys/{id}/connect/{connect}` | Что строка настроила бы сейчас | Owner, Admin, Member |
| `POST /api/keys/{id}/devices` | Добавить машину руками | Owner, Admin, Member |
| `POST /api/keys/{id}/devices/{device}/secret` | Скопировать секрет машины снова | Owner, Admin, Member |
| `DELETE /api/keys/{id}/devices/{device}` | Отключить машину | Owner, Admin, Member |

### Проекты {#projects}

Чему принадлежат ключи, кроме людей.

| Вызов | Что делает | Кому можно |
| --- | --- | --- |
| `GET /api/projects` | Список проектов | Всем, кто вошёл |
| `POST /api/projects` | Создать проект | Owner, Admin |
| `GET /api/projects/{id}` | Один проект | Всем, кто вошёл |
| `PATCH /api/projects/{id}` | Переименовать, заблокировать, ограничить или закрыть проект и задать, что ему доступно | Owner, Admin |
| `DELETE /api/projects/{id}` | Удалить проект | Owner, Admin |

### Люди {#people}

Кому что можно и приглашения.

| Вызов | Что делает | Кому можно |
| --- | --- | --- |
| `GET /api/people` | Список людей | Owner, Admin, Viewer |
| `GET /api/people/{id}` | Один человек | Owner, Admin, Viewer |
| `PATCH /api/people/{id}` | Изменить роль, приостановить, заблокировать, задать лимиты и доступ | Owner, Admin |
| `POST /api/invites/open` | Посмотреть приглашение | Всем, вход не нужен |
| `POST /api/invites/accept` | Принять приглашение | Всем, вход не нужен |
| `GET /api/invites` | Приглашения, которые ещё открыты | Owner, Admin |
| `POST /api/invites` | Пригласить человека | Owner, Admin |
| `DELETE /api/invites/{id}` | Отозвать приглашение | Owner, Admin |
| `DELETE /api/people/{id}/sign-in/{provider}` | Отключить систему входа от чужой учётной записи | Owner |

### Расход {#usage}

Сколько потрачено, кем и на что.

| Вызов | Что делает | Кому можно |
| --- | --- | --- |
| `GET /api/overview` | Что требует внимания и главные числа за период | Всем, кто вошёл |
| `POST /api/overview/hide` | Скрыть у себя то, что требует внимания | Всем, кто вошёл |
| `POST /api/overview/show` | Показать снова | Всем, кто вошёл |
| `GET /api/usage` | Сколько потрачено между двумя днями | Всем, кто вошёл |

### Запросы {#requests}

Журнал: каждый запрос, почему не прошёл и сколько стоил.

| Вызов | Что делает | Кому можно |
| --- | --- | --- |
| `GET /api/requests` | Список запросов | Всем, кто вошёл |
| `GET /api/requests/groups` | Запросы по группам | Всем, кто вошёл |
| `GET /api/requests/{id}` | Всё об одном запросе | Всем, кто вошёл |
| `GET /api/requests/{id}/text/{side}` | Записанный текст | Owner |
| `POST /api/requests/{id}/stop` | Остановить идущий запрос | Owner, Admin, Member |

### Поставщики {#providers}

Поставщики, их аккаунты и проверка.

| Вызов | Что делает | Кому можно |
| --- | --- | --- |
| `GET /api/presets` | Поставщики, которых мы знаем | Owner, Admin |
| `GET /api/providers` | Список поставщиков и их состояние | Owner, Admin, Viewer |
| `POST /api/providers` | Добавить поставщика | Owner, Admin |
| `PATCH /api/providers/{id}` | Изменить поставщика или его место | Owner, Admin |
| `DELETE /api/providers/{id}` | Удалить поставщика | Owner, Admin |
| `POST /api/providers/{id}/accounts` | Добавить аккаунт | Owner, Admin |
| `PATCH /api/providers/{id}/accounts/{account}` | Изменить аккаунт | Owner, Admin |
| `DELETE /api/providers/{id}/accounts/{account}` | Удалить аккаунт | Owner, Admin |
| `POST /api/providers/test` | Проверить аккаунт, сохранённый или нет | Owner, Admin |

### Модели {#models}

Модели, цены и псевдонимы.

| Вызов | Что делает | Кому можно |
| --- | --- | --- |
| `GET /api/aliases` | Псевдонимы моделей | Всем, кто вошёл |
| `PUT /api/aliases/{name}` | Задать псевдоним | Owner, Admin |
| `DELETE /api/aliases/{name}` | Удалить псевдоним | Owner, Admin |
| `GET /api/models` | Все модели и их цены | Всем, кто вошёл |
| `GET /api/prices` | Насколько свеж список цен | Owner, Admin, Viewer |
| `PUT /api/prices/{provider}/{model}` | Задать цену | Owner, Admin |
| `DELETE /api/prices/{provider}/{model}` | Вернуться к списку цен | Owner, Admin |

### Вход {#sign-in}

Сессии, пароли и системы входа.

| Вызов | Что делает | Кому можно |
| --- | --- | --- |
| `GET /api/session` | Кто вошёл и как можно войти | Всем, вход не нужен |
| `POST /api/session` | Войти с паролем или по ссылке | Всем, вход не нужен |
| `DELETE /api/session` | Выйти | Всем, вход не нужен |
| `POST /api/setup` | Стать первым владельцем | Всем, вход не нужен |
| `PATCH /api/me` | Сменить своё имя или пароль | Всем, кто вошёл |
| `POST /api/me/sign-in/{id}` | Подключить систему входа к своей учётной записи | Всем, кто вошёл |
| `DELETE /api/me/sign-in/{id}` | Отключить систему входа от своей учётной записи | Всем, кто вошёл |
| `GET /api/sessions` | Свои сессии | Всем, кто вошёл |
| `DELETE /api/sessions` | Закончить все свои сессии, и эту тоже | Всем, кто вошёл |
| `DELETE /api/sessions/{id}` | Закончить одну сессию | Всем, кто вошёл |
| `GET /api/sign-in` | Системы входа и их правила | Owner |
| `POST /api/sign-in` | Добавить систему входа | Owner |
| `PATCH /api/sign-in/{id}` | Изменить систему входа | Owner |
| `DELETE /api/sign-in/{id}` | Удалить систему входа | Owner |
| `POST /api/sign-in/{id}/test` | Пройти вход один раз для проверки | Owner |

### Настройки {#settings}

Установка, токены API, уведомления и копии базы.

| Вызов | Что делает | Кому можно |
| --- | --- | --- |
| `GET /api/channels` | Куда приходят уведомления | Owner, Admin |
| `POST /api/channels` | Добавить канал уведомлений | Owner, Admin |
| `PATCH /api/channels/{id}` | Изменить канал уведомлений | Owner, Admin |
| `DELETE /api/channels/{id}` | Удалить канал уведомлений | Owner, Admin |
| `POST /api/channels/{id}/test` | Отправить пробное уведомление | Owner, Admin |
| `GET /api/backups` | Копии базы | Owner |
| `POST /api/backups` | Сделать копию базы сейчас | Owner |
| `GET /api/settings` | Настройки установки | Owner, Admin |
| `PATCH /api/settings` | Изменить настройки | Owner, Admin |
| `POST /api/settings/otlp/test` | Отправить пробную трассу приёмнику | Owner, Admin |
| `GET /api/tokens` | Токены API | Owner |
| `POST /api/tokens` | Создать токен API | Owner |
| `DELETE /api/tokens/{id}` | Удалить токен API | Owner |

### Журнал действий {#audit-log}

Кто что изменил.

| Вызов | Что делает | Кому можно |
| --- | --- | --- |
| `GET /api/audit` | Кто что изменил | Owner, Admin, Viewer |

### Шлюз {#gateway}

Сам шлюз.

| Вызов | Что делает | Кому можно |
| --- | --- | --- |
| `GET /api/reasons` | Все причины, по которым запрос может не пройти | Всем, вход не нужен |
| `GET /api/version` | Версия шлюза | Всем, вход не нужен |
| `GET /metrics` | Метрики для Prometheus | Owner, Admin, Viewer |
| `GET /api/state` | Кто спрашивает, что ему можно и сколько здесь всего | Всем, кто вошёл |

<!-- /gen -->

`docker exec intersection ix api` печатает то же в формате OpenAPI, чтобы собрать клиент.
