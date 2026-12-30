---
title: Upgrade and back up
description: New versions without cut answers, backups, going back
keywords: update version upgrade rollback restore backup volume downtime release migrate server
---

# Upgrade and back up

## Upgrade {#upgrade}

<!-- tabs:install -->

**Docker**

```sh
docker pull ghcr.io/coolthingsinc/intersection
docker stop intersection
docker rm intersection
```

Then start it with [the same command](install.md#docker) as the first time. Everything is in the volume. `docker stop` waits for running answers, up to an hour if you gave it `--stop-timeout 3600`. New requests cannot get in meanwhile, so choose a quiet moment.

**Compose**

```sh
docker compose pull
docker compose up -d
```

It waits for running answers as long as `stop_grace_period` allows. New requests cannot get in meanwhile, unless you [run two copies](#two-copies).

**Kubernetes**

```sh
helm upgrade intersection oci://ghcr.io/coolthingsinc/charts/intersection --reuse-values
```

The new pod takes new requests while the old one finishes its answers, for up to an hour. Nothing is cut.

**Linux**

Download the new archive and `SHA256SUMS` from the [latest release](https://github.com/CoolThingsInc/intersection/releases/latest), unpack it next to the old one and move the link. Put its version in place of `1.2.3` and, on `arm64`, `arm64` in place of `amd64`; the name of the folder has no processor in it:

```sh
sha256sum --check --ignore-missing SHA256SUMS && tar -xzf intersection-1.2.3-linux-amd64.tar.gz -C /opt
ln -sfn intersection-1.2.3 /opt/intersection
systemctl reload intersection
```

The port stays open during the change. The old version finishes its answers next to the new one. Nothing is cut.

<!-- /tabs -->

![The old version finishes its answers while the new one already takes new requests](diagrams/release.svg)

## Compose without refused requests {#two-copies}

With the Compose file for [Caddy](install.md#compose) or [Traefik](proxy.md#traefik), the new version starts next to the old one, on the same volume. The proxy sends new requests to it while the old one finishes its answers.

```sh
docker compose pull intersection
old=$(docker compose ps -q intersection)
docker compose up -d --wait --no-recreate --scale intersection=2 intersection
sleep 10
docker kill --signal TERM $old
docker wait $old && docker rm $old
```

The ten seconds give the proxy time to notice the new copy. The last line waits until the old one has finished, an hour at most.

## Go back to the previous version {#rollback}

Start the previous version on the same volume: put its number after the image name, as in `intersection:1.2.3`. On Linux, point the link back to the old folder and reload. The database is only ever added to, so the older version works with it, and your keys, limits and spending stay as they are now. It only does not show what the newer version added. A backup is made before the first start of every new version.

You do not need `ix restore` for this: a database that a newer version has written is not damaged. [Restore a backup](#restore) only when `ix doctor` says that the database is damaged, or when you want the data of an earlier moment back and can do without everything since.

## Backups {#backup}

Intersection makes one every hour in `/data/backups` and checks that it opens. It keeps a day of hourly and a month of daily ones. Recorded texts are not in them.

Copy that folder to another machine with any tool you like. The files in it are always complete. Do not copy the database file itself while Intersection is running: such a copy can be broken.

> [!WARNING]
> Keep `/data/secret.key` as well, but apart from the backups. It decrypts your providers' keys. Without it a backup restores everything except them.

A backup right now, which is never deleted by itself:

```sh
docker exec intersection ix backup
```

<!-- gen:output backup -->

```text
/data/backups/by-hand-2026-12-24T11-20-05.db
```

<!-- /gen -->

## Restore {#restore}

**This cuts running answers, and everything that happened after the backup is lost:** spending, new keys, changed limits. Computers connected since then have to be connected again. To go back to the previous version you [do not need it](#rollback).

Take a name from the list of [backups](https://ix.example.com/#settings/backups), or give the path of any other file. In a container the file has to be inside it, for example in `/data/backups`, and on Linux in `/var/lib/intersection/backups`:

```sh
docker exec intersection ix restore 2026-12-24T11.db
```

<!-- gen:output restore -->

```text
The copy is in place.
```

<!-- /gen -->

The backup is checked first, and if the gateway does not start with it, the present database comes back by itself. If even that fails, no gateway is started, and the command says where the files are and what to do. In any case the present one is kept in `/data`, in a folder that begins with `before-restore-`.

## Move to another server {#move}

1. Stop Intersection.
2. Copy the whole volume, `secret.key` included.
3. Start it on the new server with the same `IX_PUBLIC_URL`, and point the address there.

Nobody has to connect again.
