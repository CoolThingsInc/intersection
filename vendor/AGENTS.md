# Other people's code that we changed

`http` is the HTTP package of Blood 0.0.20 with our changes. `ossl` is our small C layer over OpenSSL, for TLS to providers.

- **Fix it outside first.** Change `http` only when nothing in `ix/src` can do it.
- **Every change of ours is a row in [http/README.md](http/README.md):** what, in which files, why. When Blood is updated, that table is all we have.
- **Every change has a test** in `tests/wire` or `tests/tls` that fails without it.
- **Keep the style of the file,** and do not tidy up: every other line has to match the original.
- **C in `ossl/c`** compiles with `-Wall -Wextra -Werror` and is attacked with random calls by `mise run tls`. A new function joins `tests/tls/fuzz.c`.

The version and hash of OpenSSL are in `tools/openssl`. `ops/advisories` says whether it is still safe.
