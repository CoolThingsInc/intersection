// What others made and a release contains: a file with the terms of every part, which most licenses ask to pass on,
// and a list in SPDX, by which scanners look for known holes. Both are read from what is really built in, so a new
// dependency needs nothing here. A part that brings no text of its own has it in ops/licenses.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fail, repo, text } from "./lib";
import { type Part, parts, sysroot } from "./parts";

/** `terms`: the text of the license with the names of the authors. `npm`: scanners know the part by its name there. */
type Foreign = { name: string; version: string; license: string; url: string; sha256?: string; terms: string; npm?: boolean };

const read = (...path: string[]) => readFileSync(join(...path), "utf8").replaceAll("\r\n", "\n").trim();
/** A name for a file, and in SPDX. */
const slug = (name: string) => name.replace(/[^\w.-]+/g, "-").replace(/^-/, "");

/** The text for a part that brings none. */
function kept(name: string): string {
  const file = join(repo, "ops/licenses", `${slug(name)}.txt`);
  return existsSync(file) ? read(file) : fail(`${name} comes without the text of its license. Put it into ops/licenses/${slug(name)}.txt`);
}

function fixed({ name, version, license, url, sha256 }: Part, terms = kept(name)): Foreign {
  return { name, version, license, url: url.replace("PLATFORM", "amd64"), sha256: typeof sha256 === "string" ? sha256 : sha256.amd64, terms };
}

function fromNpm(name: string, version: string, license = "", terms = ""): Foreign {
  if (!license) fail(`${name} ${version} does not say under which license it is`);
  return { name, version, license, terms: terms.trim() || kept(name), npm: true, url: `https://registry.npmjs.org/${name}/-/${name.replace(/.*\//, "")}-${version}.tgz` };
}

function installed(folder: string, name: string): Foreign {
  const own = join(folder, "node_modules", name), about = JSON.parse(read(own, "package.json"));
  const file = readdirSync(own).find((f) => /^licen[cs]e/i.test(f));
  return fromNpm(name, about.version, about.license, file && read(own, file));
}

/** Every part of others in a release built from `source`, where the console is built already. */
export async function foreign(source: string): Promise<Foreign[]> {
  // The standard library and the packages of Blood have one repository and one license. It lists what it took from others.
  const locked = read(source, "package.lock").split("LockedDep {").slice(1).filter((dep) => !dep.includes("test_only: true"));
  const packages = locked.map((dep) => {
    const [, name = "", url] = /name: "(.+?)"\s+url: "(.+?)"/.exec(dep) ?? [];
    return url === "https://github.com/anomalyco/blood.git" ? name : fail(`${name} comes from ${url}: ops/notices.ts knows only the license of Blood`);
  });
  const blood = await text(["mise", "current", "github:anomalyco/blood"], { cwd: source });
  const toolchain = await text(["mise", "where", "github:anomalyco/blood"], { cwd: source });
  const openssl = JSON.parse(await text(["tools/openssl", "--about"], { cwd: source })) as Part;
  const zig = await text(["zig", "version"]);
  // It shortens a path below the folder it is asked in.
  const library = resolve("/", /\.lib_dir = "(.+?)"/.exec(await text(["zig", "env"], { cwd: "/" }))?.[1] ?? fail("zig env does not say where its library is"));

  const web = join(source, "console"), docs = join(source, "tools/docs");
  const bundled = JSON.parse(read(web, "dist/licenses.json")) as { name: string; version: string; identifier?: string; text?: string }[];
  // Styles bring packages along that are in no script: the font.
  const styled = [...read(web, "src/styles/index.css").matchAll(/^@import ['"]([^.'"][^'"]*)['"]/gm)].map(([, name]) => name!);
  const { metafile } = await Bun.build({ entrypoints: [join(docs, "client/main.ts")], metafile: true, target: "browser" });
  const inDocs = new Set(Object.keys(metafile!.inputs).flatMap((path) => /.*node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(path)?.[1] ?? []));

  return [
    {
      name: "Blood", version: blood, license: "MIT", url: `https://github.com/anomalyco/blood/releases/tag/v${blood}`,
      terms: [
        `The standard library, the packages ${packages.join(", ")}, and a changed copy of the package http.`,
        read(toolchain, "LICENSE"), read(toolchain, "THIRD-PARTY-NOTICES.md"), read(toolchain, "UNICODE-LICENSE.txt"),
      ].join("\n\n"),
    },
    fixed(openssl),
    fixed(parts.musl, read(await sysroot("amd64"), "usr/share/doc/musl-dev/copyright")),
    fixed(parts.gcc),
    fixed(parts.sqlite),
    {
      name: "Zig", version: zig, license: "MIT", url: `https://ziglang.org/download/${zig}/release-notes.html`,
      terms: ["Its C library, which is musl, and its compiler functions are in the program sqlite3.", read(library, "../LICENSE"), read(library, "libc/musl/COPYRIGHT")].join("\n\n"),
    },
    fixed(parts.zones),
    fixed(parts.authorities),
    { name: "models.dev", version: JSON.parse(read(source, "config/prices.json")).fetched, license: "MIT", url: "https://github.com/anomalyco/models.dev", terms: kept("models.dev") },
    ...bundled.map((p) => fromNpm(p.name, p.version, p.identifier, p.text)),
    ...styled.map((name) => installed(web, name)),
    ...[...inDocs].map((name) => installed(docs, name)),
  ];
}

/** THIRD-PARTY-NOTICES.txt. Parts with the same text stand together. */
export function notices(version: string, all: Foreign[]): string {
  const groups = [...Map.groupBy(all, (p) => p.terms)].map(([terms, group]) =>
    `${"=".repeat(100)}\n${group.map((p) => `${p.name} ${p.version}, ${p.license}\n${p.url}\n`).join("")}\n${terms}\n`);
  return `Intersection ${version} comes under the Apache License 2.0: see LICENSE and NOTICE beside this file.\n`
    + `It contains the work of others, listed here with the terms of each.\n\n${groups.join("\n")}`;
}

/** The same parts in SPDX. */
export function contents(version: string, commit: string, builtAt: string, all: Foreign[]) {
  const ours = {
    SPDXID: "SPDXRef-intersection", name: "intersection", versionInfo: version, licenseDeclared: "Apache-2.0", downloadLocation: "NOASSERTION", filesAnalyzed: false,
  };
  const packages = all.map((p) => ({
    SPDXID: `SPDXRef-${slug(`${p.name}-${p.version}`)}`, name: p.name, versionInfo: p.version, licenseDeclared: p.license, downloadLocation: p.url, filesAnalyzed: false,
    ...(p.sha256 && { checksums: [{ algorithm: "SHA256", checksumValue: p.sha256 }] }),
    ...(p.npm && { externalRefs: [{ referenceCategory: "PACKAGE-MANAGER", referenceType: "purl", referenceLocator: `pkg:npm/${p.name.replace("@", "%40")}@${p.version}` }] }),
  }));
  return {
    spdxVersion: "SPDX-2.3", dataLicense: "CC0-1.0", SPDXID: "SPDXRef-DOCUMENT", name: `intersection-${version}`,
    documentNamespace: `https://github.com/CoolThingsInc/intersection/releases/${version}/${commit}`,
    creationInfo: { created: builtAt.replace(/\.\d+Z$/, "Z"), creators: ["Tool: ops/release"] },
    hasExtractedLicensingInfos: [{ licenseId: "LicenseRef-public-domain", extractedText: kept(parts.zones.name) }],
    packages: [ours, ...packages],
    relationships: [
      { spdxElementId: "SPDXRef-DOCUMENT", relationshipType: "DESCRIBES", relatedSpdxElement: ours.SPDXID },
      ...packages.map((p) => ({ spdxElementId: ours.SPDXID, relationshipType: "CONTAINS", relatedSpdxElement: p.SPDXID })),
    ],
  };
}
