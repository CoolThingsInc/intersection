---
title: Something is wrong with the installation
menu: Troubleshooting
description: Find the cause with doctor, show and tail
keywords: troubleshooting debug doctor logs down not working slow unavailable tail show replay diagnose
---

# Something is wrong with the installation

If one person's request failed, start with [its error](errors/index.md). This page is for whoever runs the server.

## Start with the doctor {#doctor}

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

Each line is a check. The ones that failed say what to do. For a script there is `--json`, and the exit code is 0 when there is nothing to do, 1 when something is broken, 2 for wrong settings and 3 for what will break soon.

**Requests with an unknown cost.** The number beside each model counts only requests whose cost is unknown. A model can have a price and still have an unknown cost if the answer broke off before the provider sent its usage. Open those requests in the console or use `ix show NUMBER`. Set a price only if one is missing. A price cannot recover missing usage, so those costs remain unknown and sums stay incomplete.

## What you see {#symptoms}

**Nothing answers.** See whether the container is running, `docker ps`, and why it stopped, `docker logs intersection`. A misspelled variable, a full disk or a volume it may not write to is named in the last lines. For the volume, the command that helps is there too.

**The console opens, but programs cannot connect.** Compare the address in the program with the one in [Settings](https://ix.example.com/#settings). If your proxy is in between, look for [its limits](proxy.md).

**Answers arrive all at once instead of word by word.** A [proxy is buffering](proxy.md#check).

**Everybody's requests fail at one provider.** Open [Providers](https://ix.example.com/#providers), open that provider and press **Test**. [What each answer means](errors/index.md#provider)

**Requests are slow.** Open one in [Requests](https://ix.example.com/#requests). It shows how long the gateway took and how long the provider did. Almost always it is the provider.

**Programs get `busy`.** One person or one key of a project has taken a quarter of the gateway, all places are taken, or the disk is too slow. [How to tell](errors/busy.md)

**A refused request is not in the list.** The list keeps 60 refusals a minute for each key and reason. The last one shows how many more there were. With less than 500 MB free on the disk, or less than a twentieth of a small one, none are kept. Your [metrics](telemetry.md#prometheus) count all of them.

**The first sign-in link is lost.** `docker exec intersection ix setup` prints a new one, as long as there is no owner.

**Nobody can sign in.** [Make a one-time link](people.md#locked-out).

**"This connection is not encrypted, so nobody can sign in here."** The address of this installation begins with `https://`, but you opened it over `http://`. Open the address in the message. If that one is wrong, correct it on the server:

```sh
echo '{"settings":{"public_url":"https://ix.example.com"}}' | docker exec -i intersection ix apply --yes -
```

## One request from start to finish {#show}

Take its number from the error or from the `x-ix-request-id` header. The beginning of it, the provider's own number or the whole pasted error work too, also while the gateway is down.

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

## Watch requests as they come {#tail}

```sh
docker exec intersection ix tail --failed
```

Narrow it down with `--key`, `--project` or `--model`.

## Look inside the container {#inside}

The image has no shell, so `docker exec -it intersection sh` fails. The `ix` commands work. To look at the files or the processes, start another container next to it:

```sh
docker run --rm -it --pid container:intersection --volumes-from intersection alpine
```

## Report a bug {#report}

[Open an issue on GitHub](https://github.com/CoolThingsInc/intersection/issues) with the version, `docker exec intersection ix version`, what `ix doctor` prints and what `ix show` prints for a failed request. There are no secrets and no texts in them. But everybody can read an issue, and the names of keys, people and projects, network addresses and the provider's own error message are in there, so replace them first.

If somebody could get at keys or data through it, do not open an issue. Report it privately: [Security](https://github.com/CoolThingsInc/intersection/security), **Report a vulnerability**.
