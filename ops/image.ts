// Builds the container image for every platform as an OCI layout: a folder that `crane push` sends to a
// registry and that, packed, `docker load` accepts. Needs no Docker.
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { everyPlatform, type Platform } from "./lib";

/** Not root, and a number nobody uses by accident: a folder mounted from outside must belong to it. */
const user = 10001;

export type Entry = { name: string; mode: number; owner?: number; data?: Uint8Array };

export function tar(entries: Entry[]): Uint8Array {
  const blocks: Uint8Array[] = [];
  for (const { name, mode, owner = 0, data } of entries) {
    // Long paths are split at a slash: the end goes to one field, the beginning to another.
    let [start, end] = ["", name];
    if (Buffer.byteLength(name) > 99) {
      const cut = name.indexOf("/", name.length - 100);
      [start, end] = [name.slice(0, cut), name.slice(cut + 1)];
      if (cut < 0 || Buffer.byteLength(start) > 154 || Buffer.byteLength(end) > 99) throw new Error(`${name} is too long for the archive`);
    }
    const head = Buffer.alloc(512);
    const octal = (value: number, at: number, width: number) => head.write(value.toString(8).padStart(width - 1, "0"), at);
    head.write(end, 0);
    octal(mode, 100, 8);
    octal(owner, 108, 8);
    octal(owner, 116, 8);
    octal(data?.length ?? 0, 124, 12);
    octal(0, 136, 12);
    head.fill(" ", 148, 156);
    head.write(data ? "0" : "5", 156);
    head.write("ustar\x0000", 257);
    head.write(start, 345);
    octal(head.reduce((sum, byte) => sum + byte, 0), 148, 7);
    blocks.push(head);
    if (data) blocks.push(data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  return Buffer.concat([...blocks, Buffer.alloc(1024)]);
}

/** Every file of a folder, in an order that does not depend on the computer. */
export function* walk(folder: string, name: string): Generator<Entry> {
  yield { name: `${name}/`, mode: 0o755 };
  for (const child of readdirSync(folder).sort()) {
    const path = join(folder, child);
    if (statSync(path).isDirectory()) yield* walk(path, `${name}/${child}`);
    else yield { name: `${name}/${child}`, mode: statSync(path).mode & 0o100 ? 0o755 : 0o644, data: readFileSync(path) };
  }
}

type Descriptor = { mediaType: string; digest: string; size: number; platform?: object; annotations?: Record<string, string> };

export type Release = {
  version: string;
  commit: string;
  builtAt: string;
  /** The folder with `ix` and `sqlite3` for a platform. */
  programs: (platform: Platform) => string;
  /** What the program serves and reads: console, documentation, prices, time zones, certificate authorities. */
  app: string;
};

/** Writes the layout into `folder` and returns the compressed size for each platform. */
export function image(release: Release, folder: string, name: string): Record<Platform, number> {
  const blobs = join(folder, "blobs/sha256");
  mkdirSync(blobs, { recursive: true });
  const sha = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
  const put = (data: Uint8Array, mediaType: string): Descriptor => {
    writeFileSync(join(blobs, sha(data)), data);
    return { mediaType, digest: `sha256:${sha(data)}`, size: data.length };
  };
  const json = (value: unknown) => Buffer.from(JSON.stringify(value));
  const labels = {
    "org.opencontainers.image.title": "Intersection",
    "org.opencontainers.image.version": release.version,
    "org.opencontainers.image.revision": release.commit,
    "org.opencontainers.image.created": release.builtAt,
    "org.opencontainers.image.source": "https://github.com/CoolThingsInc/intersection",
    "org.opencontainers.image.licenses": "Apache-2.0",
  };
  const sizes = {} as Record<Platform, number>;
  const manifests: Descriptor[] = [];

  for (const platform of everyPlatform) {
    const programs = release.programs(platform);
    const program = (tool: string): Entry => ({ name: `usr/local/bin/${tool}`, mode: 0o755, data: readFileSync(join(programs, tool)) });
    // Nothing below: no system, no shell, nothing to update but ourselves. The program changes with every
    // release and the files less often, so they are layers of their own.
    const contents = [
      tar([...walk(release.app, "app")]),
      tar([program("sqlite3")]),
      // Docker gives a new volume the owner this folder has.
      tar([program("ix"), { name: "data/", mode: 0o700, owner: user }]),
    ];
    const layers = contents.map((layer) => put(Bun.gzipSync(layer, { level: 9 }), "application/vnd.oci.image.layer.v1.tar+gzip"));
    const seconds = (n: number) => n * 1e9;
    const config = put(json({
      architecture: platform,
      os: "linux",
      created: release.builtAt,
      config: {
        User: `${user}:${user}`,
        Env: ["PATH=/usr/local/bin", "IX_ANY_ADDRESS=1"],
        Entrypoint: ["ix"],
        Cmd: ["start"],
        WorkingDir: "/data",
        // Someone who forgets the volume keeps the data at least until the container is removed.
        Volumes: { "/data": {} },
        ExposedPorts: { "8080/tcp": {} },
        StopSignal: "SIGTERM",
        Healthcheck: { Test: ["CMD", "ix", "health"], Interval: seconds(30), Timeout: seconds(5), StartPeriod: seconds(30), StartInterval: seconds(1), Retries: 3 },
        Labels: labels,
      },
      rootfs: { type: "layers", diff_ids: contents.map((layer) => `sha256:${sha(layer)}`) },
      history: ["files", "sqlite3", "ix"].map((what) => ({ created: release.builtAt, created_by: `ops/release: ${what}` })),
    }), "application/vnd.oci.image.config.v1+json");
    manifests.push({
      ...put(json({ schemaVersion: 2, mediaType: "application/vnd.oci.image.manifest.v1+json", config, layers }), "application/vnd.oci.image.manifest.v1+json"),
      platform: { architecture: platform, os: "linux" },
    });
    sizes[platform] = layers.reduce((sum, layer) => sum + layer.size, 0);
  }

  const index = put(json({ schemaVersion: 2, mediaType: "application/vnd.oci.image.index.v1+json", manifests, annotations: labels }), "application/vnd.oci.image.index.v1+json");
  writeFileSync(join(folder, "oci-layout"), json({ imageLayoutVersion: "1.0.0" }));
  writeFileSync(join(folder, "index.json"), json({
    schemaVersion: 2,
    mediaType: "application/vnd.oci.image.index.v1+json",
    manifests: [{ ...index, annotations: { "io.containerd.image.name": `${name}:${release.version}`, "org.opencontainers.image.ref.name": release.version } }],
  }));
  return sizes;
}
