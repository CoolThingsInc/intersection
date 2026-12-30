---
title: Быстрый старт
description: От docker run до первого ответа в Claude Code или Codex
keywords: установка docker run запустить начать попробовать первый владелец две минуты
---

# Быстрый старт

Нужны Docker и ключ API любого поставщика: Anthropic, OpenAI, OpenRouter или другого.

1. **Запустите:**

```sh
docker run -d --name intersection -p 127.0.0.1:8080:8080 -v intersection:/data ghcr.io/coolthingsinc/intersection
```

Так до него достаёт только этот компьютер. [Чтобы пустить остальных](install.md#address), нужен прокси с HTTPS: без него пароли и ключи пойдут по сети открытым текстом.

2. **Возьмите ссылку для первого входа:**

```sh
docker logs intersection
```

Там будет адрес, который заканчивается на `/#setup/` и код. Без этого кода никто не станет первым владельцем.

3. **Откройте ссылку** и впишите имя, почту и пароль не короче 12 знаков. Теперь вы владелец.

4. **Добавьте поставщика.** Выберите его из списка, вставьте ключ, нажмите **Check**, потом **Add**. Ключ хранится зашифрованным, и посмотреть его ещё раз нельзя.

5. **Подключите этот компьютер.** Консоль покажет одну строку в [Connect a computer](https://ix.example.com/#connect). Вставьте её в терминал, и она настроит Claude Code, Codex, omp и OpenCode. [Что она меняет](connect.md#changes)

6. **Спросите что-нибудь** у одной из них. Claude Code и Codex готовы, если у поставщика есть модель их изготовителя. [Любую другую](providers.md#translation) сначала выберите в **Connect**. Запрос появится в консоли: модель, токены, стоимость. Он настоящий, поэтому поставщик возьмёт за него немного денег.

<!-- only:installation -->

Нет под рукой агента? Отправьте первый запрос отсюда. Секрет вашего ключа лежит в **Connect**, **API key**. Для этого запроса нужен поставщик, у которого есть Claude, например Anthropic:

```http send
POST https://ix.example.com/v1/messages
Authorization: Bearer sk-ix-…
Content-Type: application/json
anthropic-version: 2023-06-01

{
  "model": "claude-haiku-5-5",
  "max_tokens": 300,
  "stream": true,
  "messages": [{ "role": "user", "content": "Зачем нужен шлюз к моделям? Коротко." }]
}
```

А для этого — OpenAI:

```http send
POST https://ix.example.com/v1/responses
Authorization: Bearer sk-ix-…
Content-Type: application/json

{
  "model": "gpt-6-luna",
  "stream": true,
  "input": [{ "role": "user", "content": "Зачем нужен шлюз к моделям? Коротко." }]
}
```

<!-- /only -->

Если пришла ошибка, в её тексте написано, что делать. [Все причины](errors/index.md)

## Что дальше {#next}

- Поставить на сервер со своим адресом: [Установка](install.md)
- Пустить команду: [Команда на Claude Code и Codex](recipes/team.md)
- Подключить продукт: [Подключить бэкенд или бота](backend.md)

## Удалить {#remove}

Сначала [отмените подключение](connect.md#undo) на своём компьютере, пока адрес ещё отвечает. Потом удалите контейнер. Данные останутся в томе, и команда из первого шага всё вернёт:

```sh
docker rm -f intersection
```

**Следующая команда навсегда удаляет все ключи, расход, настройки и копии.** У [установки для команды](install.md#docker) том называется так же, поэтому выполняйте её, только если эта была пробной:

```sh
docker volume rm intersection
```
