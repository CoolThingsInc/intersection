---
title: За Caddy, Traefik или nginx
description: Настройки, с которыми ответ идёт по частям, а долгие запросы не обрываются
keywords: обратный прокси caddy traefik nginx https tls буфер таймаут 413 502 504 x-forwarded-for адрес клиента ingress
---

# За Caddy, Traefik или nginx

Модель может думать минутами до первого слова, а потом пишет медленно. Прокси настроены на быстрые страницы, поэтому важны три вещи: не копить ответ, терпеть хотя бы 15 минут тишины и пропускать запросы до 64 МБ.

<!-- tabs:proxy -->

**Caddy**

<!-- gen:file deploy/proxy/Caddyfile /etc/caddy/Caddyfile -->

```text title="/etc/caddy/Caddyfile"
ix.example.com {
	# Browsers that have been here come back over HTTPS only. This holds for every port of the name: leave it out if
	# something else on it speaks plain HTTP.
	header Strict-Transport-Security max-age=31536000
	reverse_proxy 127.0.0.1:8080 {
		# Every piece of an answer goes on at once.
		flush_interval -1
	}
}
```

<!-- /gen -->

Caddy сам получает сертификат и [не ограничивает время](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy). На сервере пока ничего нет? [Один файл Compose](install.md#compose) запустит Caddy вместе с Intersection.

**Traefik**

Этот файл запускает оба сразу, с сертификатом от Let's Encrypt:

<!-- gen:file deploy/compose.traefik.yaml compose.yaml -->

```yaml title="compose.yaml"
services:
  traefik:
    image: traefik:v3.8.3
    restart: unless-stopped
    command:
      - --providers.docker=true
      - --providers.docker.exposedbydefault=false
      - --entrypoints.web.address=:80
      - --entrypoints.web.http.redirections.entrypoint.to=websecure
      - --entrypoints.websecure.address=:443
      # Time to receive a whole request. A minute, the default, is short for a large one on a slow line.
      - --entrypoints.websecure.transport.respondingtimeouts.readtimeout=10m
      - --certificatesresolvers.le.acme.email=${EMAIL:?}
      - --certificatesresolvers.le.acme.storage=/certificates/acme.json
      - --certificatesresolvers.le.acme.tlschallenge=true
    ports: ['80:80', '443:443']
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
      - certificates:/certificates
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
    labels:
      traefik.enable: 'true'
      traefik.http.routers.intersection.rule: Host(`${DOMAIN}`)
      traefik.http.routers.intersection.entrypoints: websecure
      traefik.http.routers.intersection.tls.certresolver: le
      # Browsers that have been here come back over HTTPS only. This holds for every port of the name: leave it out if
      # something else on it speaks plain HTTP.
      traefik.http.routers.intersection.middlewares: https-only
      traefik.http.middlewares.https-only.headers.stsseconds: '31536000'
      traefik.http.services.intersection.loadbalancer.server.port: '8080'
      # A copy that is about to stop says so here, and Traefik leaves it alone within a second.
      traefik.http.services.intersection.loadbalancer.healthcheck.path: /healthz
      traefik.http.services.intersection.loadbalancer.healthcheck.interval: 1s
      # There is only one copy most of the time. A slow answer on a busy computer must not take it away.
      traefik.http.services.intersection.loadbalancer.healthcheck.timeout: 30s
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
printf "DOMAIN=ix.example.com\nEMAIL=alice@example.com\n" > .env
docker compose up -d
```

Если Traefik у вас уже есть, возьмите `labels`, поставив вместо `le` имя своего certificate resolver, и строку с `readtimeout`. На приём запроса Traefik даёт программе [60 секунд](https://doc.traefik.io/traefik/reference/install-configuration/entrypoints/), а этого мало для больших файлов по медленной связи.

**nginx**

<!-- gen:file deploy/proxy/nginx.conf /etc/nginx/conf.d/intersection.conf -->

```nginx title="/etc/nginx/conf.d/intersection.conf"
server {
    listen 443 ssl;
    http2 on;
    server_name ix.example.com;
    ssl_certificate     /etc/letsencrypt/live/ix.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/ix.example.com/privkey.pem;

    # Browsers that have been here come back over HTTPS only. This holds for every port of the name: leave it out if
    # something else on it speaks plain HTTP.
    add_header Strict-Transport-Security "max-age=31536000" always;

    # Requests with images and long conversations are large.
    client_max_body_size 64m;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header Connection "";
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;

        # Every piece of an answer goes on at once.
        proxy_buffering off;
        proxy_request_buffering off;

        # A model may think for many minutes without a word.
        proxy_read_timeout 1h;
        proxy_send_timeout 1h;
    }
}
```

<!-- /gen -->

Без настройки nginx [сначала копит ответ, а через 60 секунд тишины сдаётся](https://nginx.org/en/docs/http/ngx_http_proxy_module.html). Этот файл меняет и то и другое.

<!-- /tabs -->

## Любой другой прокси {#other}

- Не копить ответ.
- Терпеть 15 минут без единого байта.
- Пропускать запросы до 64 МБ.
- Не сжимать `text/event-stream`.
- Не повторять неудачные запросы: второй тоже стоит денег.
- Передавать `Host` и `X-Forwarded-For`.
- Посылать `Strict-Transport-Security: max-age=31536000`, чтобы браузеры не возвращались без HTTPS. Не посылайте его, если на том же имени, хоть и на другом порту, что-то ещё работает по простому HTTP: туда браузеры тоже перестанут ходить.

## Настоящие адреса в журнале {#client}

Intersection верит `X-Forwarded-For`, только если запрос пришёл от прокси, которому он доверяет. По умолчанию это только прокси на том же компьютере. Если он в другом месте, назовите его адрес или сеть в `IX_TRUSTED_PROXIES`. В файлах Compose и Helm chart это уже сделано.

## Проверить {#check}

Эта команда просит ответ по частям. Слова должны появляться понемногу. Если они приходят разом в конце, кто-то по пути всё ещё копит ответ.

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
