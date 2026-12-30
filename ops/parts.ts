// What goes into a release and is not ours. This list is the only place with their versions: look here for
// updates. Every download is pinned by hash and comes from a place where no version ever disappears.
// OpenSSL has a script of its own, tools/openssl. Packages of npm and of Blood are in their lock files. All of
// them end up in the notices of a release: ops/notices.ts.
import { $ } from "bun";
import { copyFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { copyFolder, download, once, type Platform, platforms, run } from "./lib";

export type Part = { name: string; version: string; license: string; url: string; sha256: string | Record<Platform, string> };

const debian = "https://snapshot.debian.org/archive/debian/20261220T000000Z/pool/main";
export const parts = {
  /** The C library `ix` is linked with. */
  musl: {
    name: "musl", version: "1.2.5-3.1~deb13u1", license: "MIT",
    url: `${debian}/m/musl/musl-dev_1.2.5-3.1~deb13u1_PLATFORM.deb`,
    sha256: { amd64: "a3f7d47e452129bb65aae201d6c115abf4d5d3efb136b38b7c6b4fa03ec065e9", arm64: "384ea029e3694baac696d3993d93246f9a4b3741c493697e1ceb7256d8820748" },
  },
  /** The compiler's own functions, which Blood asks for beside the C library. */
  gcc: {
    name: "libgcc", version: "14.2.0-19", license: "GPL-3.0-or-later WITH GCC-exception-3.1",
    url: `${debian}/g/gcc-14/libgcc-14-dev_14.2.0-19_PLATFORM.deb`,
    sha256: { amd64: "ca6f2d36d96b19b3eb71405b0b80134d8c89380b02204a2512e5c58ceb090628", arm64: "64b8ebc7182a69aa9525df6eab5e7eb849b947e350d821549f8a8a3e9b19e5ba" },
  },
  /** The real `sqlite3`, which makes and checks copies of the database. */
  sqlite: {
    name: "SQLite", version: "3.55.0", license: "blessing",
    url: "https://www.sqlite.org/2026/sqlite-autoconf-3550000.tar.gz",
    sha256: "1d9c4569215c99f8e8e1c4a8aa405a89105de45bb1ce010a6bfba9dfa74049e8",
  },
  /** Rules of time zones. Governments change them several times a year. */
  zones: {
    name: "tzdata", version: "2026f-0+deb13u1", license: "LicenseRef-public-domain",
    url: `${debian}/t/tzdata/tzdata_2026f-0%2Bdeb13u1_all.deb`,
    sha256: "2c1c561091402883430d0d47c57a3c0aa00b44afc8a6239265065a87211a5c11",
  },
  /** Whom to believe about certificates of providers: Mozilla's list, as curl publishes it. */
  authorities: {
    name: "Mozilla CA certificates", version: "2026-12-03", license: "MPL-2.0",
    url: "https://curl.se/ca/cacert-2026-12-03.pem",
    sha256: "e356a5219f234da64b8589947e3a6f1ed9fc0906358c8d354d804bf3c0ff2f12",
  },
} satisfies Record<string, Part>;

/** Unpacks a Debian package into `folder`. */
async function unpack(url: string, sha256: string, folder: string) {
  const file = join(folder, "package.deb");
  await download(url, sha256, file);
  await $`ar p package.deb data.tar.xz | tar -xJf -`.cwd(folder).quiet();
  rmSync(file);
}

/** The static C library: the folder for BLOOD_MUSL_SYSROOT. */
export const sysroot = (platform: Platform) => once(`musl-${parts.musl.version}-${platform}`, async (folder) => {
  const { gnu, musl } = platforms[platform];
  for (const part of [parts.musl, parts.gcc]) await unpack(part.url.replace("PLATFORM", platform), part.sha256[platform], folder);
  for (const name of ["crtbeginT.o", "crtend.o", "libgcc.a", "libgcc_eh.a"]) {
    copyFileSync(join(folder, "usr/lib/gcc", gnu, "14", name), join(folder, "usr/lib", musl, name));
  }
  rmSync(join(folder, "usr/lib/gcc"), { recursive: true });
});

/** The folder with a static `sqlite3`, which runs on any Linux. */
export const sqlite = (platform: Platform) => once(`sqlite-${parts.sqlite.version}-${platform}`, async (folder) => {
  await download(parts.sqlite.url, parts.sqlite.sha256, join(folder, "source.tar.gz"));
  await run(["tar", "-xzf", "source.tar.gz", "--strip-components", "1"], { cwd: folder });
  // One thread and no extensions: a shell for copies needs neither.
  await run(["zig", "cc", "-target", platforms[platform].musl, "-static", "-Os", "-s", "-w", "-DSQLITE_THREADSAFE=0",
    "-DSQLITE_OMIT_LOAD_EXTENSION", "-o", "sqlite3", "shell.c", "sqlite3.c"], { cwd: folder });
  for (const name of readdirSync(folder)) if (name !== "sqlite3") rmSync(join(folder, name), { recursive: true });
});

/** The folder with `zoneinfo`. The library that reads it does not follow links, so links become files. */
export const zones = () => once(`tzdata-${parts.zones.version}`, async (folder) => {
  await unpack(parts.zones.url, parts.zones.sha256, folder);
  await copyFolder(join(folder, "usr/share/zoneinfo"), join(folder, "zoneinfo"));
  rmSync(join(folder, "usr"), { recursive: true });
  for (const name of readdirSync(join(folder, "zoneinfo"))) {
    if (/\.tab$|\.zi$|\.list$|^leap|^posix|^right|^localtime$/.test(name)) rmSync(join(folder, "zoneinfo", name), { recursive: true });
  }
});

/** The folder with `ca.pem`. */
export const authorities = () => once(`authorities-${parts.authorities.version}`, (folder) =>
  download(parts.authorities.url, parts.authorities.sha256, join(folder, "ca.pem")));
