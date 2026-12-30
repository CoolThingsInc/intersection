---
title: Intersection остановился во время ответа
description: Пока шёл ответ, остановился сам шлюз
keywords: interrupted перезапуск падение шлюз сервер перезагрузка обрыв
fix: Отправить запрос ещё раз
---

# Intersection остановился во время ответа

<!-- gen:status interrupted -->

`interrupted` · ответ уже шёл и оборвался, поэтому номера HTTP у этого нет

<!-- /gen -->

Ответ оборвался у нас, а не у поставщика: Intersection упал или перезагрузился сервер. Шлюз поднимается сам меньше чем за секунду. Стоимость такого запроса неизвестна, так он и показан. Поставщик при этом мог взять деньги.

## Если вы пользуетесь ключом

Отправьте запрос ещё раз. В Claude Code достаточно написать `continue`.

## Если вы управляете шлюзом

Если в эту минуту вы ставили новую версию, причина в этом: [дайте начатым ответам закончиться](../upgrade.md). Если нет, посмотрите в журнале контейнера или службы, не было ли перед этим падения или нехватки памяти.

## Как это выглядит

<!-- gen:look interrupted -->

<!-- tabs:client -->

**Claude Code**

```text
API Error: Connection lost mid-response. The response above may be incomplete.
```

**Codex**

```text
ERROR: stream disconnected before completion: stream closed before response.completed
```

<!-- /tabs -->

<!-- /gen -->
