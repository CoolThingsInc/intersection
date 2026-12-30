// The examples in deploy/proxy carry what models need: pieces at once, long silence, large requests.
// Needs Docker on a Linux whose ports 443 and 8080 are free, and the image as in docker.test.ts.
import { $ } from "bun";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ask as read, here, people, provider, whoAsks } from "./provider";

const work = mkdtempSync(join(tmpdir(), "ix-proxy-"));
const example = (name: string) => readFileSync(join(import.meta.dir, "../../deploy/proxy", name), "utf8");
const domain = "ix.example.com";
const sh = async (command: string) => {
  const done = await $`sh -c ${command}`.quiet().nothrow();
  return { status: done.exitCode, said: `${done.stdout}${done.stderr}`.trim() };
};
const ask = (body: string) => fetch("https://127.0.0.1/v1/messages", {
  method: "POST", body, headers: { host: domain, "content-type": "application/json", "x-api-key": "k", "anthropic-version": "2023-06-01" },
  tls: { rejectUnauthorized: false }, signal: AbortSignal.timeout(170_000),
});
const question = (model: string, text = "hi") => JSON.stringify({ model, max_tokens: 100, stream: true, messages: [{ role: "user", content: text }] });

/** How each proxy is started with its example. Only certificates differ: nobody signs one for this name here. */
const proxies: Record<string, (whole?: boolean) => string> = {
  caddy: () => {
    writeFileSync(join(work, "Caddyfile"), `{\n\tlocal_certs\n\tdefault_sni ${domain}\n}\n${example("Caddyfile")}`);
    return `-v ${work}/Caddyfile:/etc/caddy/Caddyfile caddy:2.11`;
  },
  nginx: () => {
    writeFileSync(join(work, "nginx.conf"), example("nginx.conf"));
    return `-v ${work}/nginx.conf:/etc/nginx/conf.d/default.conf -v ${work}/live:/etc/letsencrypt/live/${domain} nginx:1.31-alpine`;
  },
  traefik: (whole = false) => {
    mkdirSync(join(work, "traefik"), { recursive: true });
    // The fake provider stands where the gateway does, and has no address for health.
    writeFileSync(join(work, "traefik/ix.yaml"), whole ? example("traefik.yaml") : example("traefik.yaml").replace("/healthz", "/v1/models"));
    return `-v ${work}/traefik:/d traefik:v3.8.3 --entrypoints.websecure.address=:443 --providers.file.directory=/d --entrypoints.websecure.transport.respondingtimeouts.readtimeout=10m`;
  },
};

beforeAll(async () => {
  mkdirSync(join(work, "live"));
  await sh(`openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 2 -subj /CN=${domain} -keyout ${work}/live/privkey.pem -out ${work}/live/fullchain.pem`);
  await sh("docker rm -f ix-fake; docker run -d --name ix-fake --network host ghcr.io/coolthingsinc/intersection:latest fake --port 8080");
});
afterAll(async () => { await sh("docker rm -f ix-fake ix-proxy"); rmSync(work, { recursive: true, force: true }); }, 60_000);

test.each(Object.keys(proxies))("%s passes pieces at once, waits through silence and takes 40 MB", async (name) => {
  await sh(`docker rm -f ix-proxy; docker run -d --name ix-proxy --network host ${proxies[name]!()}`);
  for (let i = 0; ; i++) {
    const status = await ask(question("fake-ok")).then(async (r) => { await r.text(); return r.status; }, () => 0);
    if (status === 200) break;
    if (i === 100) throw new Error(`${name} does not lead anywhere: ${(await sh("docker logs --tail 5 ix-proxy")).said}`);
    await Bun.sleep(100);
  }

  const slow = await ask(question("fake-slow-300ms"));
  const pieces: number[] = [];
  for await (const _ of slow.body!) pieces.push(performance.now());
  const gaps = pieces.slice(1).map((at, i) => at - pieces[i]!);
  // Held back, they would come together at the end.
  expect(gaps.filter((ms) => ms > 150).length).toBeGreaterThanOrEqual(3);

  // Longer than the minute most proxies wait unless told otherwise.
  const [silent, large] = await Promise.all([ask(question("fake-silent-75s")).then((r) => r.text()), ask(question("fake-ok", "x".repeat(40 << 20)))]);
  expect(silent).toContain("message_stop");
  expect(large.status).toBe(200);
}, 200_000);

test.each(Object.keys(proxies))("%s tells who asks, and people can sign in", async (name) => {
  const slow = provider();
  try {
    await sh("docker rm -f ix-fake ix-proxy; docker volume rm ix-fake");
    await sh(`docker run -d --name ix-fake --network host -v ix-fake:/data -e IX_ANY_ADDRESS=0 -e IX_PUBLIC_URL=https://${domain} ghcr.io/coolthingsinc/intersection:latest`);
    await sh(`docker run -d --name ix-proxy --network host ${proxies[name]!(true)}`);
    const run = (...command: string[]) => $`docker exec ix-fake ${command}`.quiet().text();
    // By its own address and not as 127.0.0.1, or a proxy that says nothing would look right.
    const origin = `https://${here}`;
    for (let i = 0, last = ""; last !== "whole"; i++) {
      if (i === 60) throw new Error(last);
      if (i === 5) await run("sqlite3", "/data/ix.db", people(`http://${here}:${slow.port}`));
      last = await read(origin, domain);
      if (last !== "whole") await Bun.sleep(500);
    }
    expect(await whoAsks(origin, domain, run)).toEqual({ address: here, page: `https://${domain}`, status: 200, isGuarded: true, keepsHttps: true, knowsMe: true });
  } finally { slow.stop(true); await sh("docker rm -f ix-fake ix-proxy; docker volume rm ix-fake"); }
}, 120_000);
