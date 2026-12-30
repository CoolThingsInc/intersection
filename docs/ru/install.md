---
title: Установка
description: Docker, Compose, Kubernetes или Linux без контейнеров
keywords: docker compose kubernetes helm systemd linux сервер развернуть https домен переменные требования файл настроек terraform
---

# Установка

Intersection — это один контейнер, один порт 8080 и один том `/data`. Ни база, ни файл настроек не нужны. Хватит самого маленького сервера: шлюз занимает около 55 МБ памяти, а [когда идёт 1000 ответов сразу, меньше 100 МБ](compare.md#measured). Работает на `amd64` и `arm64`, не от root и с корневой файловой системой только для чтения.

<!-- tabs:install -->

**Docker**

```sh
docker run -d --name intersection --restart unless-stopped --stop-timeout 3600 \
  -p 127.0.0.1:8080:8080 -v intersection:/data \
  -e IX_PUBLIC_URL=https://ix.example.com \
  ghcr.io/coolthingsinc/intersection
```

Не убирайте `--stop-timeout 3600`. Без него Docker оборвёт начатые ответы через 10 секунд после остановки контейнера.

До порта 8080 достаёт только этот компьютер, для прокси на нём этого хватит. Чтобы пустить всю сеть без прокси, а значит и без шифрования, напишите `-p 8080:8080`. Такой порт открыт, [даже если его закрывает ufw](https://docs.docker.com/engine/network/packet-filtering-firewalls/#docker-and-ufw).

**Compose**

**С сертификатом.** Для сервера, у которого есть своё имя. Впереди стоит Caddy и сам получает сертификат. Для этого порты 80 и 443 должны быть открыты из интернета.

<!-- gen:file deploy/compose.caddy.yaml compose.yaml -->

```yaml title="compose.yaml"
services:
  caddy:
    image: caddy:2.11
    restart: unless-stopped
    environment:
      DOMAIN: ${DOMAIN:?}
    configs: [{source: caddyfile, target: /etc/caddy/Caddyfile}]
    ports: ['80:80', '443:443']
    volumes: ['certificates:/data']
  intersection:
    image: ghcr.io/coolthingsinc/intersection:latest
    restart: unless-stopped
    environment:
      IX_PUBLIC_URL: https://${DOMAIN:?}
      # Only the proxy on this network may say who the client is.
      IX_TRUSTED_PROXIES: 172.30.81.0/24
    volumes: ['data:/data']
    stop_grace_period: 1h
    read_only: true
    cap_drop: [ALL]
    security_opt: [no-new-privileges:true]
configs:
  caddyfile:
    content: |
      {$$DOMAIN} {
        # Browsers that have been here come back over HTTPS only. This holds for every port of the name: leave it out
        # if something else on it speaks plain HTTP.
        header Strict-Transport-Security max-age=31536000
        reverse_proxy {
          # Every copy that runs now.
          dynamic a intersection 8080 {
            refresh 1s
          }
          # A copy that has just closed its port: ask the other one. Nothing was sent to it yet.
          lb_try_duration 5s
          flush_interval -1
        }
      }
networks:
  default:
    ipam:
      # Any free range does. If this one is taken, change it here and in IX_TRUSTED_PROXIES.
      config: [{subnet: 172.30.81.0/24}]
volumes:
  data:
  certificates:
```

<!-- /gen -->

```sh
echo "DOMAIN=ix.example.com" > .env
docker compose up -d
```

**Без него.** Если прокси уже работает на этом компьютере или вы пробуете прямо на нём. Другие компьютеры до порта не достанут:

<!-- gen:file deploy/compose.yaml -->

```yaml title="compose.yaml"
services:
  intersection:
    image: ghcr.io/coolthingsinc/intersection:latest
    restart: unless-stopped
    # Only this computer reaches it, for example a proxy here (deploy/proxy) with a certificate. Without
    # "127.0.0.1:" the whole network does, unencrypted.
    ports: ['127.0.0.1:8080:8080']
    environment:
      # Docker passes requests on from this address, and the port lets in nobody but this computer.
      IX_TRUSTED_PROXIES: 172.30.80.1
    volumes: ['data:/data']
    # Docker would cut running answers after 10 seconds.
    stop_grace_period: 1h
    read_only: true
    cap_drop: [ALL]
    security_opt: [no-new-privileges:true]
networks:
  default:
    ipam:
      # Any free range does. If this one is taken, change it here and in IX_TRUSTED_PROXIES.
      config: [{subnet: 172.30.80.0/24}]
volumes:
  data:
```

<!-- /gen -->

```sh
docker compose up -d
```

**Kubernetes**

```sh
helm install intersection oci://ghcr.io/coolthingsinc/charts/intersection --values values.yaml
```

```yaml title="values.yaml"
ingress:
  host: ix.example.com
  className: nginx
  tlsSecret: ix-example-com
  annotations:
    nginx.ingress.kubernetes.io/proxy-buffering: "off"
    nginx.ingress.kubernetes.io/proxy-read-timeout: "3600"
    nginx.ingress.kubernetes.io/proxy-send-timeout: "3600"
    nginx.ingress.kubernetes.io/proxy-body-size: 64m
storage:
  size: 10Gi
envFromSecret: intersection
```

Аннотации нужны для ingress-nginx. Без них он копит ответы и обрывает долгие. У другого контроллера [настройки свои](proxy.md#other).

`ingress.host` станет и `IX_PUBLIC_URL`. `envFromSecret` — имя Secret с переменными `IX_…`, например `IX_PROVIDER_OPENAI`. Если их нет, уберите эту строку.

Один под с постоянным томом. Два пода на разных узлах работать не будут: база — это файл.

**Linux**

Скачайте архив для своего процессора, `amd64` или `arm64`, и файл `SHA256SUMS` из [последнего выпуска](https://github.com/CoolThingsInc/intersection/releases/latest). В командах поставьте вместо `1.2.3` его версию, а для `arm64` ещё и `arm64` вместо `amd64`. Папка для обоих процессоров называется `intersection-1.2.3`. Первая команда распакует архив, только если он цел. От root:

```sh
sha256sum --check --ignore-missing SHA256SUMS && tar -xzf intersection-1.2.3-linux-amd64.tar.gz -C /opt
ln -sfn intersection-1.2.3 /opt/intersection
cp /opt/intersection/systemd/intersection.service /etc/systemd/system/
ln -sfn /opt/intersection/systemd/ix /usr/local/bin/ix
systemctl enable --now intersection
```

Настройки пишут в `/etc/intersection.env`, по одной на строке, например `IX_PUBLIC_URL=https://ix.example.com`. Данные лежат в `/var/lib/intersection`. Вторая ссылка даёт пользователю root команду `ix`, ей нужен пакет `dbus`.

До порта 8080 достаёт только этот компьютер, для прокси на нём этого хватит. Чтобы пустить всю сеть без прокси, а значит и без шифрования, добавьте `IX_ANY_ADDRESS=1`.

<!-- /tabs -->

Если вместо `/data` вы подключаете свою папку, в неё должен уметь писать пользователь 10001. Если он не может, запуск остановится, а в журнале будет готовая команда `chown`.

Потом возьмите в журнале ссылку для первого входа и продолжайте с [быстрого старта](quick-start.md):

| Установлен через | Журнал |
|---|---|
| Docker | `docker logs intersection` |
| Compose | `docker compose logs intersection` |
| Kubernetes | `kubectl logs deployment/intersection` |
| Linux | `journalctl -u intersection` |

Команды на этих страницах начинаются с `docker exec intersection`. [Как набирать их в других случаях](reference.md)

## Дать ему адрес {#address}

Поставьте впереди свой прокси с HTTPS: [Caddy, Traefik, nginx](proxy.md). Сам он HTTPS не обслуживает.

`IX_PUBLIC_URL` — адрес, которым будут пользоваться люди. Он стоит в строках подключения и в ссылках внутри ошибок. Без него ссылки ведут на `http://127.0.0.1:8080`, пока владелец не откроет консоль. Тогда Intersection возьмёт тот адрес, по которому он пришёл.

Открывать ли его в интернет? [О чём подумать](security.md#network)

## Настройки {#settings}

Почти всё настраивается в консоли. Переменные нужны для того, что надо знать до запуска: [полный список](reference.md#settings). Опечатка в имени переменной с `IX_` остановит запуск, и журнал её назовёт.

## Без рук {#unattended}

Для установки, которую настраивает скрипт:

- `IX_PROVIDER_OPENAI=sk-…` добавляет поставщика при запуске, пока ни одного ещё не было. Так же и с остальными, кому хватает ключа, например `IX_PROVIDER_ANTHROPIC`. Потом эти переменные не читаются.
- [Четыре переменные](sso/index.md#env) задают вход компании и первого владельца.
- [Файл в Git](setup-file.md) описывает поставщиков, проекты, лимиты и вход, а `ix apply` приводит к нему установку.

## Проверить {#check}

```sh
docker exec intersection ix doctor
```

Проверит диск, базу, копии, каждый аккаунт поставщиков, цены, часы и адрес и скажет, что чинить.
