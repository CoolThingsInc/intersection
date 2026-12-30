// Writes `crypto.json`: what the cryptography of Blood has to answer. `ix/src/vault/crypto_tests.blood` compares.
//
//   bun tests/vectors/crypto.ts
//
// Two kinds of cases. Official ones are fetched from where they are published. Drawn ones come from a seed, and
// implementations that have nothing in common with Blood answer them: OpenSSL (3.2 or newer) for Argon2id, Bun's
// BoringSSL for AES-256-GCM and SHA-256. The same seed always gives the same file.
import { createCipheriv, createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";

const RFC9106 = "https://www.rfc-editor.org/rfc/rfc9106.txt";
/** Copyright Google LLC and the contributors of Project Wycheproof, Apache-2.0. We take the cases for our key size, and of them the fields we need. */
const WYCHEPROOF = "https://raw.githubusercontent.com/C2SP/wycheproof/cb2308fa39a7451e03405ef4796d62dc9924d82d/testvectors_v1/aes_gcm_test.json";
const NIST = "https://csrc.nist.gov/CSRC/media/Projects/Cryptographic-Algorithm-Validation-Program/documents";

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const raw = (h: string) => Buffer.from(h, "hex");

const fetched = async (url: string) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
};

// Drawn bytes: SHA-256 of the seed and a counter, so that a new run gives the same file.
let counter = 0;
const draw = (n: number): Buffer => {
  const parts: Buffer[] = [];
  for (let left = n; left > 0; left -= 32) parts.push(createHash("sha256").update(`intersection crypto ${counter++}`).digest());
  return Buffer.concat(parts).subarray(0, n);
};
const below = (n: number) => draw(6).readUIntBE(0, 6) % n;

// Argon2id

type Argon = { password: string; salt: string; secret: string; data: string; memory: number; passes: number; lanes: number; tag: string };

const openssl = async (a: Omit<Argon, "tag">, length: number): Promise<string> => {
  const options = [`hexpass:${a.password}`, `hexsalt:${a.salt}`, `iter:${a.passes}`, `memcost:${a.memory}`, `lanes:${a.lanes}`];
  if (a.secret) options.push(`hexsecret:${a.secret}`);
  if (a.data) options.push(`hexad:${a.data}`);
  const args = options.flatMap((o) => ["-kdfopt", o]);
  return hex(await $`openssl kdf -keylen ${length} ${args} -binary ARGON2ID`.quiet().then((r) => r.stdout));
};

const rfcTag = (text: string): string => {
  const section = text.slice(text.lastIndexOf("5.3.  Argon2id Test Vectors"));
  const lines = /Tag: ((?:[0-9a-f]{2}\s+){32})/.exec(section);
  if (!lines) throw new Error("the RFC has no tag where it used to be");
  return lines[1].replace(/\s+/g, "");
};

/** At the size `ix.vault` uses, 46 MiB. On its own: a test without optimisation needs seconds for one. */
const large = async (): Promise<Argon[]> => {
  const a = { password: hex(draw(12)), salt: hex(draw(16)), secret: "", data: "", memory: 47104, passes: 2, lanes: 1 };
  return [{ ...a, tag: await openssl(a, 32) }];
};

const argon2id = async () => {
  const official: Argon = {
    password: "01".repeat(32), salt: "02".repeat(16), secret: "03".repeat(8), data: "04".repeat(12),
    memory: 32, passes: 3, lanes: 4, tag: rfcTag(new TextDecoder().decode(await fetched(RFC9106))),
  };
  const drawn: Argon[] = [];
  for (let i = 0; i < 240; i++) {
    const lanes = 1 + below(4);
    const a = {
      // OpenSSL's command line takes no empty password.
      password: hex(draw(1 + below(i % 8 === 0 ? 300 : 40))), salt: hex(draw(8 + below(25))),
      secret: "", data: "", memory: 8 * lanes + below(200), passes: 1 + below(4), lanes,
    };
    drawn.push({ ...a, tag: await openssl(a, 4 + below(i % 12 === 0 ? 125 : 45)) });
  }
  return { official: [official], drawn, large: await large() };
};

// AES-256-GCM. `sealed` is the ciphertext and then the tag; `ok: false` must be refused.

type Gcm = { key: string; nonce: string; aad: string; plain: string; sealed: string; ok: boolean };

const wycheproof = async (): Promise<Gcm[]> => {
  const file = JSON.parse(new TextDecoder().decode(await fetched(WYCHEPROOF)));
  return file.testGroups
    .filter((g: any) => g.keySize === 256 && g.ivSize === 96 && g.tagSize === 128)
    .flatMap((g: any) => g.tests)
    .map((t: any) => ({ key: t.key, nonce: t.iv, aad: t.aad, plain: t.msg, sealed: t.ct + t.tag, ok: t.result === "valid" }));
};

/** Records of a NIST file: the fields of a `[section]`, then a blank line between cases. */
const nistCases = (text: string) => {
  const cases: Record<string, string>[] = [];
  let section: Record<string, string> = {};
  let one: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const head = /^\[(\w+) = (\d+)\]$/.exec(line);
    const field = /^(\w+) = ?(.*)$/.exec(line);
    if (head) section = { ...section, [head[1]]: head[2] };
    else if (field) one[field[1]] = field[2];
    else if (line === "" && Object.keys(one).length > 0) {
      cases.push({ ...section, ...one });
      one = {};
    }
  }
  return cases;
};

const unzipped = async (url: string, name: string) => {
  const file = join(mkdtempSync(join(tmpdir(), "ix-crypto-")), "file.zip");
  writeFileSync(file, await fetched(url));
  return await $`unzip -p ${file} ${name}`.quiet().text();
};

const nistGcm = async (): Promise<Gcm[]> => {
  const all = nistCases(await unzipped(`${NIST}/mac/gcmtestvectors.zip`, "gcmEncryptExtIV256.rsp"));
  // Fifteen cases of each combination of lengths; two of each say as much.
  return all
    .filter((c) => c.IVlen === "96" && c.Taglen === "128" && Number(c.Count) < 2)
    .map((c) => ({ key: c.Key, nonce: c.IV, aad: c.AAD, plain: c.PT, sealed: c.CT + c.Tag, ok: true }));
};

const gcm = async () => {
  const drawn: Gcm[] = [];
  for (let i = 0; i < 250; i++) {
    const [key, nonce, aad, plain] = [draw(32), draw(12), draw(below(40)), draw(below(i % 25 === 0 ? 900 : 80))];
    const c = createCipheriv("aes-256-gcm", key, nonce).setAAD(aad);
    const sealed = Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]);
    const ok = i % 5 !== 4;
    // One bit turned over, anywhere in the ciphertext or the tag.
    if (!ok) sealed[below(sealed.length)] ^= 1 << below(8);
    drawn.push({ key: hex(key), nonce: hex(nonce), aad: hex(aad), plain: hex(plain), sealed: hex(sealed), ok });
  }
  return { wycheproof: await wycheproof(), nist: await nistGcm(), drawn };
};

// SHA-256

const sha256 = async () => {
  const url = `${NIST}/shs/shabytetestvectors.zip`;
  const short = nistCases(await unzipped(url, "shabytetestvectors/SHA256ShortMsg.rsp"));
  const long = nistCases(await unzipped(url, "shabytetestvectors/SHA256LongMsg.rsp"));
  const official = [...short, ...long.filter((_, i) => i % 6 === 0 && i < 30)]
    // An empty message is written as one zero byte.
    .map((c) => ({ data: c.Len === "0" ? "" : c.Msg, digest: c.MD }));
  const drawn = Array.from({ length: 300 }, (_, i) => {
    const data = draw(below(i % 30 === 0 ? 700 : 135));
    return { data: hex(data), digest: hex(createHash("sha256").update(data).digest()) };
  });
  return { official, drawn };
};

const file = { argon2id: await argon2id(), gcm: await gcm(), sha256: await sha256() };
// One case to a line: a change stays readable.
const lines = (rows: unknown[]) => `[\n${rows.map((r) => `   ${JSON.stringify(r)}`).join(",\n")}\n  ]`;
const group = (g: Record<string, unknown[]>) => `{\n${Object.entries(g).map(([k, v]) => `  ${JSON.stringify(k)}: ${lines(v)}`).join(",\n")}\n }`;
const text = `{\n${Object.entries(file).map(([k, v]) => ` ${JSON.stringify(k)}: ${group(v)}`).join(",\n")}\n}\n`;
writeFileSync(join(import.meta.dir, "crypto.json"), text);
JSON.parse(text);
for (const [k, v] of Object.entries(file)) for (const [n, rows] of Object.entries(v)) console.log(`${k}.${n}: ${rows.length}`);
