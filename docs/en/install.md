---
title: Install
description: Docker, Compose, Kubernetes, or Linux without containers
keywords: docker compose kubernetes helm systemd linux server deploy https domain variables requirements config file terraform
---

# Install

Intersection is one container with one port, 8080, and one volume, `/data`. It needs no database and no settings file. The smallest server is enough: it takes about 55 MB of memory, and [less than 100 MB with 1,000 answers at once](compare.md#measured). It runs on `amd64` and `arm64`, not as root, and works with a read-only root file system.

<!-- tabs:install -->

**Docker**

```sh
docker run -d --name intersection --restart unless-stopped --stop-timeout 3600 \
  -p 127.0.0.1:8080:8080 -v intersection:/data \
  -e IX_PUBLIC_URL=https://ix.example.com \
  ghcr.io/coolthingsinc/intersection
```

Keep `--stop-timeout 3600`. Without it Docker cuts running answers 10 seconds after you stop the container.

Only this computer can reach port 8080, which is enough for a proxy on it. To let the network in without a proxy, and so without encryption, write `-p 8080:8080`. Such a port is open [even when ufw closes it](https://docs.docker.com/engine/network/packet-filtering-firewalls/#docker-and-ufw).

**Compose**

**With a certificate.** For a server that has a name of its own. Caddy stands in front and gets the certificate by itself. Ports 80 and 443 have to be open to the internet for that.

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

**Without one.** For a proxy that already runs on this computer, or to try it here. Other computers cannot reach the port:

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

The annotations are for ingress-nginx. Without them it holds answers back and cuts long ones. Another ingress controller has [settings of its own](proxy.md#other).

`ingress.host` also becomes `IX_PUBLIC_URL`. `envFromSecret` names a Secret with `IX_…` variables, such as `IX_PROVIDER_OPENAI`. Leave it out if you have none.

One pod with a persistent volume. Two pods on different nodes will not work: the database is a file.

**Linux**

Download the archive for your processor, `amd64` or `arm64`, and the file `SHA256SUMS` from the [latest release](https://github.com/CoolThingsInc/intersection/releases/latest). In the commands, put its version in place of `1.2.3` and, for `arm64`, `arm64` in place of `amd64`. The folder is called `intersection-1.2.3` for both processors. The first command unpacks the archive only if it is whole. As root:

```sh
sha256sum --check --ignore-missing SHA256SUMS && tar -xzf intersection-1.2.3-linux-amd64.tar.gz -C /opt
ln -sfn intersection-1.2.3 /opt/intersection
cp /opt/intersection/systemd/intersection.service /etc/systemd/system/
ln -sfn /opt/intersection/systemd/ix /usr/local/bin/ix
systemctl enable --now intersection
```

Settings go into `/etc/intersection.env`, one on a line, such as `IX_PUBLIC_URL=https://ix.example.com`. The data is in `/var/lib/intersection`. The second link gives root the command `ix`, which needs the package `dbus`.

Only this computer can reach port 8080, which is enough for a proxy on it. To let the network in without a proxy, and so without encryption, add `IX_ANY_ADDRESS=1`.

<!-- /tabs -->

If you mount a folder of your own as `/data`, user 10001 has to be able to write to it. If it cannot, the start stops, and the log shows the `chown` command that helps.

Then take the first sign-in link from the log and go on with the [quick start](quick-start.md):

| Installed with | Log |
|---|---|
| Docker | `docker logs intersection` |
| Compose | `docker compose logs intersection` |
| Kubernetes | `kubectl logs deployment/intersection` |
| Linux | `journalctl -u intersection` |

The commands on these pages begin with `docker exec intersection`. [How to type them elsewhere](reference.md)

## Give it an address {#address}

Put your proxy with HTTPS in front: [Caddy, Traefik, nginx](proxy.md). It does not serve HTTPS itself.

`IX_PUBLIC_URL` is the address people will use. It appears in connection lines and in the links inside errors. Without it, links lead to `http://127.0.0.1:8080` until an owner opens the console. Then Intersection takes the address the owner used.

Should it be open to the internet? [What to consider](security.md#network)

## Settings {#settings}

Almost everything is set in the console. Variables are for what has to be known before it starts: [the full list](reference.md#settings). A misspelled `IX_` variable stops the start and is named in the log.

## Without clicking {#unattended}

For an installation set up by a script:

- `IX_PROVIDER_OPENAI=sk-…` adds a provider at the start, as long as there has never been one. The same works for every provider that needs only a key, such as `IX_PROVIDER_ANTHROPIC`. After that these variables are ignored.
- [Four variables](sso/index.md#env) set up company sign-in and the first owner.
- [A file in Git](setup-file.md) describes providers, projects, limits and sign-in, and `ix apply` brings the installation to it.

## Check it {#check}

```sh
docker exec intersection ix doctor
```

It checks the disk, the database, backups, every provider account, prices, the clock and the address, and says what to fix.
