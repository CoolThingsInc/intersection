# Benchmark

One program plays the provider and sends the load, puts a gateway in between and compares every answer byte for byte. Every gateway gets the same.

It needs LLVM: `brew install llvm lld` on macOS, the package `llvm` on Linux.

```sh
mise run release try                                          # builds what is measured
mise x -- bench/bench.sh intersection bifrost-2.10.0          # on this computer
mise x -- bench/server.sh SERVER                              # on a quiet Linux server that you reach over SSH
```

**Use a server with nothing on it:** the script deletes `/var/lib/gwbench` and makes it anew. It needs systemd, `sqlite3`, `sudo` without a password, the user `nobody` with the group `nogroup` and, for LiteLLM, PostgreSQL under `/usr/lib/postgresql`, as in Debian. LiteLLM is measured only there. Flags of the program follow the name of the server.

Results go to `bench/results`: `DATE.json` with every sample and `DATE.md` with the table. Every round installs each gateway from nothing, creates providers and keys ([setup.ts](setup.ts)), measures it and stops it. Three gateways and three rounds take about an hour.

| Variable | What |
|---|---|
| `BENCH_RELEASE` | The folder `out/release` after `mise run release try`. The console and the documentation come from it, because the program holds them in memory, and so does the size of the image |
| `BENCH_WORK` | Where programs and databases lie, `~/.cache/intersection-bench` by default. A local disk: on a network drive you would measure the network |
| `GWBENCH_FLAGS` | Flags of the program for `bench.sh` |

**Another gateway** takes a file in [targets](targets), by the pattern of [intersection.json](targets/intersection.json), and a way to give it keys in [setup.ts](setup.ts). Point it at the played provider on `127.0.0.1:18160` and use only keys made for the run: the benchmark speaks plain HTTP and writes its command line into the reports.

**Close whatever uses the processor,** keep the ports 18160 to 18165 free and a laptop plugged in. Before each measurement the program waits up to three minutes for a quiet machine. If something else took more than 12% of the processor meanwhile, it measures again and keeps the quietest. The table says how many cells stayed noisy: if it is not zero, do not trust the delays.

## What is measured

| Measurement | How |
|---|---|
| Start | The first one on nothing, until the gateway says it is ready. Every later one until the first whole answer of a model |
| First byte | The client's time minus the time the request spent at the provider. 1, 100 and 1,000 streams |
| A piece of an answer | From the provider writing it to the client reading it, each piece by itself |
| Requests per second | Short answers on 1, 16 and 128 connections, five seconds after two seconds of warming up, and a steady 300 per second |
| 100,000 requests in a row | The speed a gateway keeps up, not the one it has while a queue to the disk fills |
| Long streams | 100, 1,000 and 4,000 open together for 30 seconds, a piece every half second |
| A large request | A body of 10 MB |
| Memory | A minute after the start, with the streams open and after 100,000 requests. Of the whole process tree |
| Processor | Seconds for 1,000 requests |
| Journal | Rows, tokens and cost in the gateway's database against what the played provider counted |

**A refusal is not a request served:** the client waits 0.1 seconds and tries again, and refusals have a column of their own.

In the table a gateway shows what it adds to the direct path of the same round. What it adds to p99 is the difference of two p99s, so on a noisy machine it can be negative. The provider is reached over plain HTTP, so **the cost of TLS is not measured.**

The idea of rounds in random order with their spread beside each number is from [Open Gateway Bench](https://github.com/einfachllm/opengatewaybench).

## How each gateway is set up

Each has 20 keys with a budget and a token limit, and a journal without texts. Bifrost and LiteLLM also have a request limit. The prices are the same everywhere, so one count checks them all.

**Intersection** has keys of projects, which may each use a quarter of the places. The streams are spread over all of them.

**Bifrost** ([targets/bifrost.config.json](targets/bifrost.config.json)) is left as it comes, with SQLite for settings and journal and no retries.

- It has two providers, because it passes the Anthropic format on without translation only to the provider Anthropic.
- It loads prices and lists of models from its maker's site when it starts. The benchmark serves it copies, or the start would measure our network.

**LiteLLM** ([targets/litellm.config.yaml](targets/litellm.config.yaml), [targets/litellm.sh](targets/litellm.sh)) has the settings of [its page for production](https://docs.litellm.ai/docs/proxy/prod): a worker for each processor, spending written every 60 seconds.

- It is counted together with PostgreSQL, because it has no keys and no limits without a database. Only the size of its image is without it.
- Memory is added up over its processes, so shared pages count more than once. The row `private` leaves them out: 4.0 GB at rest instead of 4.7.
- Before it is stopped, the benchmark waits 70 seconds, so that the last batch of spending reaches the database.
- 100,000 requests in a row are left out: they would take longer than the ten minutes that the benchmark allows.
- Its [gateway in Rust](https://docs.litellm.ai/blog/rust-messages-native-gateway) is not measured. It is off by default, and with these settings it handed our requests to the one in Python.

## Results

[The latest](results/2026-12-30-server.md): Intersection 0.6.4, Bifrost 2.10.0 and LiteLLM 1.116.0 on a server with 4 cores of an AMD EPYC, no noisy cell out of 210. What the numbers mean for you: [Compared with others](https://coolthingsinc.github.io/intersection/compare#measured).

**Do not compare one run with another.** Machines of the same size differ: on [another server](results/2026-12-26-server.md) both Intersection and Bifrost were faster, in the same proportion. The run on [a busy laptop](results/2026-12-24-busy.md) is good for memory and sizes, not for times.
