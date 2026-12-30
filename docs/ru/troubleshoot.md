---
title: Что-то не так с установкой
menu: Разбор неполадок
description: Найти причину с помощью doctor, show и tail
keywords: разбор неполадок doctor журнал не работает медленно упал недоступен tail show диагностика
---

# Что-то не так с установкой

Если не прошёл запрос одного человека, начните с [его ошибки](errors/index.md). Эта страница для того, кто отвечает за сервер.

## Начните с doctor {#doctor}

```sh
docker exec intersection ix doctor
```

<!-- gen:output doctor -->

```text
ok       data         /data can be written to by user 501
ok       disk         /data is on apfs, a disk of this computer
ok       space        115 GB of 460 GB are free, the database takes 768 KB
ok       database     /data/ix.db, 768 KB, read through and whole, with the tables of this version
ok       backup       none yet; the first one comes within an hour of the start
ok       secret key   /data/secret.key fits, and nothing is encrypted with it yet. Is there a copy
                      of it, apart from the backups?
ok       gateway      version dev answers on port 18210, running for 1 second
ok       address      https://ix.example.com leads here
ok       streaming    5 events of a test stream came through one by one, in 801 ms
ok       account      Anthropic, account Main, is accepted, and has 17 models. It took 0 ms
broken   account      OpenAI, account Old. OpenAI does not accept this key. Check that it was copied
                      whole, and that nobody has withdrawn it.
           do this    Put it right in the console, under Providers. Until then its requests go to
                      the other accounts of OpenAI.
ok       account      OpenAI, account Main, is accepted, and has 17 models. It took 0 ms
unknown  clock        nobody outside told the time
ok       prices       the price list is from 2026-12-23

Of 14 checks: 1 to repair, 1 not looked at.
```

<!-- /gen -->

Каждая строка — проверка. Там, где плохо, написано, что делать. Для скриптов есть `--json`, а код завершения говорит то же одним числом: 0 — делать нечего, 1 — что-то сломано, 2 — неверные настройки, 3 — скоро сломается.

**Запросы с неизвестной стоимостью.** Число рядом с моделью учитывает только такие запросы. Цена у модели может быть: если ответ оборвался до сведений об использовании, стоимость всё равно неизвестна. Откройте эти запросы в консоли или через `ix show NUMBER`. Задавайте цену только там, где её нет. Цена не восстановит использование, которого поставщик не прислал: стоимость этих запросов останется неизвестной, а суммы — неполными.

## Что вы видите {#symptoms}

**Не отвечает ничего.** Посмотрите, работает ли контейнер, `docker ps`, и почему он остановился, `docker logs intersection`. Опечатка в переменной, полный диск или том, в который нельзя писать, названы в последних строках. Для тома там же стоит команда, которая поможет.

**Консоль открывается, а программы не соединяются.** Сравните адрес в программе с адресом в [Settings](https://ix.example.com/#settings). Если между ними ваш прокси, проверьте [его ограничения](proxy.md).

**Ответ приходит разом, а не по словам.** [Прокси копит ответ](proxy.md#check).

**У всех падают запросы к одному поставщику.** Откройте [Providers](https://ix.example.com/#providers), выберите этого поставщика и нажмите **Test**. [Что значит каждый ответ](errors/index.md#provider)

**Запросы медленные.** Откройте один в [Requests](https://ix.example.com/#requests). Там видно, сколько времени взял шлюз, а сколько поставщик. Почти всегда это поставщик.

**Программы получают `busy`.** Один человек или один ключ проекта занял четверть шлюза, заняты все места, или диск слишком медленный. [Как отличить](errors/busy.md)

**Отказа нет в списке запросов.** Список хранит по 60 отказов за минуту на каждый ключ и причину. На последнем написано, сколько было ещё. Если на диске осталось меньше 500 МБ, а на маленьком меньше двадцатой части, отказы не хранятся совсем. В [метриках](telemetry.md#prometheus) учтены все.

**Потеряна ссылка для первого входа.** `docker exec intersection ix setup` напечатает новую, пока владельца ещё нет.

**Никто не может войти.** [Сделайте одноразовую ссылку](people.md#locked-out).

**«This connection is not encrypted, so nobody can sign in here».** Адрес установки начинается с `https://`, а вы открыли её по `http://`. Откройте адрес из этого сообщения. Если неверен он сам, исправьте его на сервере:

```sh
echo '{"settings":{"public_url":"https://ix.example.com"}}' | docker exec -i intersection ix apply --yes -
```

## Один запрос от начала до конца {#show}

Возьмите его номер из ошибки или из заголовка `x-ix-request-id`. Подойдёт и его начало, и номер поставщика, и вся ошибка целиком, даже когда шлюз не работает.

```sh
docker exec intersection ix show ixr_01JFX4
```

<!-- gen:output show -->

```text
ixr_01MAK5BKYZ0000T36PNC9AJZ88  ok  200

When       Dec 24, 04:36:11 (UTC), just now
Key        Alice's laptop, of Alice, on MacBook
Program    curl/8.14.1, from 127.0.0.1
Request    POST /v1/chat/completions, 79 bytes
Model      fast, which led to anthropic/claude-haiku-5-5
Their id   req_291d2926a1913257ed8e0c62

    0.0 ms  the key, its limits and the model are checked
    0.0 ms  sent to openai, account Old, for gpt-6-luna
    0.2 ms  it answered 401, so it does not accept this account's key; went on to the next account
    0.2 ms  sent to openai, account Main, for gpt-6-luna
    0.5 ms  it answered 529, so it is overloaded; went on to the next account
    0.5 ms  sent to anthropic, account Main, for claude-haiku-5-5
    0.7 ms  the answer begins, 200
    0.8 ms  the first token
    0.8 ms  the answer is over, 577 bytes, because of stop

Cost       $0.0002125, by the price list
       1,000 input               $0.10 a million     $0.0001
       5,000 cache read          $0.01 a million    $0.00005
         300 cache write        $0.125 a million  $0.0000375
          50 output              $0.50 a million   $0.000025
          20 of them for thinking
           The amount is close, not exact: the provider left out something that changes the price

Recorded   until Dec 27, 04:36 (UTC). Play it again: ix replay ixr_01MAK5BKYZ0000T36PNC9AJZ88
Console    https://ix.example.com/#requests/ixr_01MAK5BKYZ0000T36PNC9AJZ88
```

<!-- /gen -->

## Смотреть запросы на ходу {#tail}

```sh
docker exec intersection ix tail --failed
```

Сузить можно через `--key`, `--project` или `--model`.

## Заглянуть внутрь контейнера {#inside}

В образе нет командной оболочки, поэтому `docker exec -it intersection sh` не сработает. Команды `ix` работают. Чтобы посмотреть файлы или процессы, запустите рядом ещё один контейнер:

```sh
docker run --rm -it --pid container:intersection --volumes-from intersection alpine
```

## Сообщить об ошибке {#report}

[Напишите на GitHub](https://github.com/CoolThingsInc/intersection/issues) и приложите версию, `docker exec intersection ix version`, вывод `ix doctor` и вывод `ix show` для запроса, который не прошёл. Секретов и текстов в них нет. Но прочитать это сможет кто угодно, а имена ключей, людей и проектов, сетевые адреса и слова поставщика об ошибке там есть, поэтому сначала замените их.

Если через эту ошибку можно добраться до чужих ключей или сведений, не пишите о ней открыто. Сообщите о ней закрыто: [Security](https://github.com/CoolThingsInc/intersection/security), **Report a vulnerability**.
