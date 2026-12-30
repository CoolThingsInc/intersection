# Installing and releasing

`deploy/` is what people copy to install Intersection, `ops/` builds what is published. What is inside the container and how an upgrade works: [internals/running.md](../internals/running.md).

- **The files here are run by the tests as they are,** commands in their comments included. A changed command needs `mise run deploy-test`.
- **An upgrade loses no request.** The old version finishes its answers while the new one takes the rest. A change of ports, signals, health checks or the volume has to be tried with streams running.
- **A stranger's first installation needs no settings.** New ones have a default that is safe on a public address, and a row in the documentation.
- **What is downloaded has a hash** in `tools/openssl` or `ops/parts.ts`. No packages at build time.
- **Nothing of whoever builds it gets into a release:** no names, no folders, no time of day.
- **What others made goes out with its terms.** `ops/notices.ts` reads them from what is built in. Where a part brings no text of its license, the release stops and says which file to add to `ops/licenses`.

```sh
mise run release try    # image, archives and chart of what is in this folder, never published
mise run deploy-test    # with real Docker, after `release try`
```

`mise run release VERSION` is for maintainers: it takes about twenty minutes, and with `IX_REGISTRY` it publishes. Agents run it only when a maintainer has named the version.
