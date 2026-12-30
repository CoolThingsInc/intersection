---
title: Подключить Claude Code, Codex, omp или OpenCode
menu: Подключить программу
description: Одной строкой в терминале или руками
keywords: установка настройка claude code codex omp opencode settings.json config.toml models.yml проект репозиторий отменить windows powershell cursor
---

# Подключить Claude Code, Codex, omp или OpenCode

Откройте в консоли [Connect a computer](https://ix.example.com/#connect) и выберите программы:

![Окно подключения компьютера: переключатели Claude Code, Codex, omp и OpenCode и строка, которую нужно скопировать](../screens/connect.webp)

Скопируйте строку и вставьте в терминал компьютера, на котором работаете. Она выглядит так:

<!-- tabs:system -->

**macOS, Linux**

```sh
curl -fsS https://ix.example.com/connect/7KQ2M9XWPD4HTR8C | sh
```

**Windows**

```powershell
powershell -c "irm https://ix.example.com/connect/7KQ2M9XWPD4HTR8C.ps1 | iex"
```

<!-- /tabs -->

Скрипт найдёт ваши программы и покажет их списком. Стрелками и пробелом выберите, какие из них пойдут через Intersection. Пока вы не нажали Enter, ничего не меняется. Потом скрипт отправит через каждую программу пробное сообщение и напишет, какие работают.

<!-- gen:output connect -->

```text
Intersection: key "Alice laptop"

Which programs should use it?

  [x] Claude Code 2.1.357   Goes through Intersection, not your Claude sign-in
  [x] Codex 0.165.0         Always goes through Intersection
      Not installed: omp and OpenCode

  Claude Code   works, 0.6 s
  Codex         works, 0.5 s

Connected. Restart the programs that are open.
Undo:  curl -fsS https://ix.example.com/connect/undo | sh
```

<!-- /gen -->

Перезапустите программы, которые были открыты. Строка срабатывает один раз и живёт 10 минут. Опоздали — скопируйте новую.

Работает на macOS, Linux и на Windows 10 или новее. Если ваши программы стоят внутри WSL, выполните там строку для Linux.

## Выбрать, как подключить {#how}

Три программы можно подключить двумя способами. Между ними переключает стрелка вправо:

| Программа | Сначала | После стрелки вправо |
|---|---|---|
| Codex | Всегда идёт через Intersection | Только когда вы запускаете `codex -p intersection` |
| omp, OpenCode | Ваши модели называются `intersection/…` и стоят рядом с теми, что у вас уже есть | Ваши модели встают на место `anthropic/…` и `openai/…` |

С какой модели программа начинает, вы выбираете в консоли, до запуска строки или позже. Клавиша `d` покажет каждую строку, которая изменится.

Если у вашей установки своё имя, например Acme, программы называют её `acme`.

## Поменять выбор или добавить программу {#again}

Новая строка не нужна. Выполните ту же команду без кода:

<!-- tabs:system -->

**macOS, Linux**

```sh
curl -fsS https://ix.example.com/connect | sh
```

**Windows**

```powershell
powershell -c "irm https://ix.example.com/connect.ps1 | iex"
```

<!-- /tabs -->

В списке отмечено то, что подключено сейчас. Включите новую программу или снимите галочку с той, которая больше не нужна: её настройки станут прежними. Ещё эта команда чинит испорченные настройки и проверяет всё заново. С неё же начинайте, если программа вдруг перестала работать.

## Что меняется на компьютере {#changes}

| Программа | Файл | Что появится |
|---|---|---|
| Claude Code | `~/.claude/settings.json` | Адрес, ключ и выбранные модели |
| Codex | `~/.codex/config.toml` или `intersection.config.toml` рядом, если Codex идёт к нам только по просьбе | Поставщик `intersection` |
| omp | `~/.omp/agent/models.yml`, а для главной модели ещё `config.yml` | Поставщик `intersection` или адреса `anthropic` и `openai` |
| OpenCode | `~/.config/opencode/opencode.json` | То же самое |

Ключ лежит в `~/.config/intersection/key`, а копии прежних файлов рядом, в `backup`. Прочитать их может только ваш пользователь. На Windows `~` это `C:\Users\ИМЯ`.

Claude Code перестаёт пользоваться вашим входом в Claude. [Remote Control](https://code.claude.com/docs/en/remote-control) и [голосу](https://code.claude.com/docs/en/voice-dictation) нужен именно он, поэтому они перестанут работать. Отмена всё вернёт.

## Вернуть как было {#undo}

<!-- tabs:system -->

**macOS, Linux**

```sh
curl -fsS https://ix.example.com/connect/undo | sh
```

**Windows**

```powershell
powershell -c "irm https://ix.example.com/connect/undo.ps1 | iex"
```

<!-- /tabs -->

Скрипт уберёт только свои строки и вернёт прежние значения. То, что вы с тех пор поменяли в этих файлах, останется. Ключ этого компьютера перестанет работать.

Чтобы отключить одну программу, назовите её: `claude-code`, `codex`, `omp` или `opencode`. Остальные останутся подключёнными.

<!-- tabs:system -->

**macOS, Linux**

```sh
curl -fsS https://ix.example.com/connect/undo | sh -s -- omp
```

**Windows**

```powershell
powershell -c "& ([scriptblock]::Create((irm https://ix.example.com/connect/undo.ps1))) omp"
```

<!-- /tabs -->

## Записывать работу на проект {#project}

Без проекта расход записывается только на вас. Чтобы он попал и в проект, выполните в папке репозитория на подключённом компьютере:

<!-- tabs:system -->

**macOS, Linux**

```sh
curl -fsS https://ix.example.com/connect/project/support | sh
```

**Windows**

```powershell
powershell -c "irm https://ix.example.com/connect/project/support.ps1 | iex"
```

<!-- /tabs -->

Вместо `support` подставьте короткое имя своего проекта или скопируйте готовую строку со страницы проекта: **Repositories**, **Connect**. У репозитория должен быть remote с именем `origin`. Скрипт добавит файл для Claude Code и omp и ещё один для OpenCode. Закоммитьте их, и работа каждого в этом репозитории будет записана на проект. Codex файл не нужен: его проект узнают по адресу репозитория.

Репозиторий принадлежит одному проекту. Если у него уже есть другой, перенести его может только владелец или администратор.

Ключу проекта это ни к чему, он и так принадлежит своему проекту.

## Подключить руками {#manual}

Для программ, которых скрипт не знает, и для тех, кто не хочет запускать скрипт. Секрет ключа возьмите в консоли: [Keys](https://ix.example.com/#keys), ключ, **Connect**, **API key**. На вкладке **By hand** есть готовые куски для каждой программы, с тем способом и теми моделями, которые вы выберете. Здесь самые короткие.

<!-- tabs:client -->

**Claude Code**

Если файл уже есть, добавьте в него только `env`.

```json title="~/.claude/settings.json" test="claude -p ping" expect="pong"
{
  "env": {
    "ANTHROPIC_BASE_URL": "https://ix.example.com",
    "ANTHROPIC_AUTH_TOKEN": "sk-ix-…"
  }
}
```

**Codex**

Строка `model_provider` должна стоять выше первой строки в квадратных скобках.

```toml title="~/.codex/config.toml" test="INTERSECTION_KEY=sk-ix-… codex exec --skip-git-repo-check ping" expect="pong"
model_provider = "intersection"

[model_providers.intersection]
name = "Intersection"
base_url = "https://ix.example.com/v1"
env_key = "INTERSECTION_KEY"
wire_api = "responses"
```

Секрет Codex берёт из переменной. Добавьте её в `~/.zshrc` или `~/.bashrc`:

```sh
export INTERSECTION_KEY="sk-ix-…"
```

**omp**

Все модели вашего ключа появятся под именем `intersection/…`. Нужен omp 19.1 или новее.

```yaml title="~/.omp/agent/models.yml"
providers:
  intersection:
    baseUrl: https://ix.example.com/v1
    api: openai-responses
    apiKey: sk-ix-…
    discovery:
      type: proxy
```

**OpenCode**

Модели Claude и GPT пойдут через Intersection под своими обычными именами. Для остальных скопируйте кусок из консоли: OpenCode хочет видеть в файле каждую модель.

```json title="~/.config/opencode/opencode.json"
{
  "providers": {
    "anthropic": { "settings": { "baseURL": "https://ix.example.com/v1", "apiKey": "sk-ix-…" } },
    "openai": { "settings": { "baseURL": "https://ix.example.com/v1", "apiKey": "sk-ix-…" } }
  }
}
```

<!-- /tabs -->

В любой другой программе ищите настройку base URL. Если программа говорит с Anthropic, впишите `https://ix.example.com`. Если с OpenAI — `https://ix.example.com/v1`.

Руками проект называют в заголовке `x-ix-project`. Для Claude Code это файл в репозитории:

```json title=".claude/settings.json"
{
  "env": {
    "ANTHROPIC_CUSTOM_HEADERS": "x-ix-project: support"
  }
}
```

<!-- only:installation -->

## Проверить ключ {#check}

Впишите секрет и нажмите **Отправить**. Запрос настоящий: он стоит меньше цента и запишется на ключ.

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

<!-- /only -->

## Не работает {#trouble}

Пришла ошибка — вставьте её текст целиком в поиск на этом сайте.

Если адрес не открывается совсем, запрос не дошёл до Intersection. Часто шлюз открыт только через VPN компании. Начните с него.
