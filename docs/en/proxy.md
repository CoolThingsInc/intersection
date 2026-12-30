---
title: Behind Caddy, Traefik or nginx
description: Settings that keep answers streaming and long requests alive
keywords: reverse proxy caddy traefik nginx https tls buffering timeout 413 502 504 x-forwarded-for client address ingress
---

# Behind Caddy, Traefik or nginx

A model can think for minutes before the first word, and then writes slowly. Proxies are set up for fast pages, so three things need care: no buffering, at least 15 minutes of silence allowed, and requests up to 64 MB.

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

Caddy gets a certificate by itself and [sets no time limit](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy). Nothing on the server yet? [One Compose file](install.md#compose) starts Caddy and Intersection together.

**Traefik**

This file starts both, with a certificate from Let's Encrypt:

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

If you run Traefik already, take the `labels`, with your own certificate resolver in place of `le`, and the `readtimeout` line. Traefik gives a program [60 seconds to send its request](https://doc.traefik.io/traefik/reference/install-configuration/entrypoints/), which is short for large files on a slow line.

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

By default nginx [collects the answer before sending it on and gives up after 60 seconds](https://nginx.org/en/docs/http/ngx_http_proxy_module.html). This file changes both.

<!-- /tabs -->

## Any other proxy {#other}

- Do not buffer the answer.
- Allow 15 minutes without a byte.
- Allow 64 MB in a request.
- Do not compress `text/event-stream`.
- Do not retry failed requests: the second one is paid for too.
- Pass on `Host` and `X-Forwarded-For`.
- Send `Strict-Transport-Security: max-age=31536000`, so that browsers never come back without HTTPS. Leave it out if something else on the same name, on any port, speaks plain HTTP: browsers would refuse that too.

## Real addresses in the log {#client}

Intersection believes `X-Forwarded-For` only when the request comes from a proxy it trusts. By default that is only a proxy on the same computer. Anywhere else, name its address or network in `IX_TRUSTED_PROXIES`. The Compose files and the Helm chart do it already.

## Check it {#check}

This asks for a streamed answer. The words should appear a few at a time. If they come all at once at the end, something is still buffering.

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
