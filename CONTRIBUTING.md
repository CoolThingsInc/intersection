# Contributing

Pull requests are welcome, all of them: a fix, a new provider or program, a better sentence in the documentation, a feature we have not thought of.

**Small changes** can go straight to a pull request. **For something large,** such as a new subsystem, a change of the database or the API, [open an issue](https://github.com/CoolThingsInc/intersection/issues/new/choose) first and say what you have in mind, so that nobody builds the same thing twice.

## Set up

Supported systems: macOS 15 or newer on Apple silicon; Linux on arm64, or on x86-64 with an Intel Haswell, AMD Zen, or later processor.

### 1. Install the system packages

On Linux, run the command as root.

**macOS**

```sh
xcode-select --install
```

**Debian 13, Ubuntu 24.04**

```sh
apt install clang curl git lld make perl sqlite3
```

**Fedora**

```sh
dnf install clang curl git lld make perl sqlite
```

**Arch Linux**

```sh
pacman -S --needed clang curl git lld make perl sqlite
```

**Alpine Linux**

```sh
apk add bash build-base clang curl gcompat git linux-headers lld perl sqlite tzdata
```

The Blood compiler is built for glibc. On Alpine, set the musl target in the shell used for the build:

```sh
export BLOOD_NATIVE_TARGET=$(uname -m)-unknown-linux-musl
```

### 2. Install mise

[mise](https://mise.jdx.dev) installs the compiler and the other tools in the versions the project uses.

```sh
curl https://mise.run | sh
export PATH="$HOME/.local/bin:$PATH"
```

### 3. Build

```sh
git clone https://github.com/CoolThingsInc/intersection
cd intersection
mise trust
mise run build
(cd console && mise x -- bun install && mise x -- bun run build)
```

The first build downloads about 330 MB and compiles OpenSSL, which takes several minutes.

### 4. Run

```sh
out/ix dev
```

This starts a gateway with a simulated provider and a test key.

### 5. Check a change

```sh
mise run check           # types, lints, tests and a release build
mise run console-check   # the console
mise run docs            # the documentation
```

## Folders

```
ix/        the server, in Blood
console/   the console, in React
connect/   the script that sets up a computer, for sh and PowerShell
docs/      the documentation in English and Russian, served by every gateway
internals/ how each part works inside, and why
deploy/    Docker Compose, Helm, systemd and examples for proxies
config/    presets of providers and the list of prices
bench/     the benchmark and its results
tests/     tests of the whole program from outside
ops/       what builds a release
tools/     documentation engine, prices, pictures
vendor/    the HTTP package of Blood with our fixes, and the layer over OpenSSL
```

[ARCHITECTURE.md](ARCHITECTURE.md) shows the main parts of the gateway, and [internals](internals/README.md) explains the decisions behind each of them. [AGENTS.md](AGENTS.md) says for each folder what to know and what to run; it is written for coding agents and works for people too.

## A pull request

- **One change each.** Two small pull requests are merged sooner than a big one.
- **Say what changes and why, in your own words.** One honest line is enough.
- **Try it yourself** and write what you saw. For a bug, a test that fails without the fix helps most. For the console, a picture. For speed, numbers from before and after.
- **The title says what changes for the person who uses it:** `Say which limit has run out`.
- **Not finished, or stuck?** Open it as a draft and ask. We help with the rest: tests, the Russian page, a name.

`mise run check`, `mise run console-check` and `mise run docs` run on every pull request. The longer suites are run by a maintainer.

## With the help of an agent

Welcome, this project is written that way too. Read what it wrote before you send it: you are the one who answers questions about it.

## Security

Found a hole? Please do not open an issue: [SECURITY.md](SECURITY.md).

## License

What you send comes under the license of the project, [Apache-2.0](LICENSE). There is nothing to sign.
