// The image as people use it: Docker, Compose, and an upgrade behind Traefik by the very commands written in
// deploy/compose.traefik.yaml. Needs Docker on this computer and the image under the name the files use:
//   docker load < out/release/0.0.0-try/intersection-0.0.0-try-image.tar
//   docker tag intersection:0.0.0-try ghcr.io/coolthingsinc/intersection:latest
import { $ } from "bun";
import { afterAll, afterEach, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ask, journal, people, readers, whoAsks } from "./provider";

setDefaultTimeout(120_000);
const image = "ghcr.io/coolthingsinc/intersection:latest";
const deploy = join(import.meta.dir, "../../deploy");
const work = mkdtempSync(join(tmpdir(), "ix-deploy-"));
const port = 18080;
const sh = async (command: string, env: Record<string, string> = {}) => {
  const done = await $`sh -c ${command}`.env({ ...process.env, ...env } as Record<string, string>).quiet().nothrow();
  return { status: done.exitCode, said: `${done.stdout}${done.stderr}`.trim() };
};

async function until(what: string, ready: () => boolean | Promise<boolean>, seconds = 60) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await Bun.sleep(100)) if (await ready()) return;
  throw new Error(`never: ${what}`);
}
/** Whoever may use Docker is not always root here, but in a container he is. */
const asRoot = (more: string, command: string) => sh(`docker run --rm ${more} alpine ${command}`);
const answers = (url: string) => fetch(url, { signal: AbortSignal.timeout(5000), tls: { rejectUnauthorized: false } }).then((r) => r.status, (e) => String(e));

let original = "";
beforeAll(async () => { original = (await sh(`docker image inspect -f '{{.Id}}' ${image}`)).said; expect(original).toStartWith("sha256:"); });
afterEach(async () => { await sh("docker rm -fv ix-test; docker volume rm ix-test"); });
afterAll(async () => { await sh(`docker tag ${original} ${image}`); rmSync(work, { recursive: true, force: true }); });

test("the line that everybody copies first starts it for this computer only, and it answers", async () => {
  const copied = /^docker run .+$/m.exec(readFileSync(join(import.meta.dir, "../../README.md"), "utf8"))![0];
  const ours = copied.replace("--name intersection", "--name ix-test").replace(":8080:8080", `:${port}:8080`).replace("-v intersection:", "-v ix-test:");
  expect((await sh(ours)).status).toBe(0);
  expect((await sh("docker port ix-test 8080")).said).toBe(`127.0.0.1:${port}`);
  await until("it answers", async () => (await answers(`http://127.0.0.1:${port}/healthz`)) === 200);
  await until("Docker calls it healthy", async () => (await sh("docker inspect -f '{{.State.Health.Status}}' ix-test")).said === "healthy");
  expect((await sh("docker top ix-test -o pid,user,args")).said).toMatch(/10001\s+ix start/);
  // There is no shell inside, but our own commands work.
  expect((await sh("docker exec ix-test ix version")).said).toContain('"version"');
});

test("it needs neither a writable system nor any privilege", async () => {
  await sh(`docker run -d --name ix-test --read-only --cap-drop ALL --security-opt no-new-privileges -p ${port}:8080 -v ix-test:/data ${image}`);
  await until("it answers", async () => (await answers(`http://127.0.0.1:${port}/healthz`)) === 200);
});

test("a folder of somebody else's is refused with the command that helps", async () => {
  const folder = join(work, "root-owned");
  mkdirSync(folder, { mode: 0o755 });
  const start = `docker run -d --name ix-test -p ${port}:8080 -v ${folder}:/data ${image}`;
  await sh(start);
  await until("it gives up", async () => (await sh("docker inspect -f '{{.State.ExitCode}} {{.State.Running}}' ix-test")).said === "2 false");
  const advice = /chown -R \d+ FOLDER/.exec((await sh("docker logs ix-test")).said)?.[0];
  expect(advice).toBeDefined();
  expect((await asRoot(`-v ${folder}:/folder`, advice!.replace("FOLDER", "/folder"))).status).toBe(0);
  await sh("docker rm -f ix-test");
  await sh(start);
  await until("it answers", async () => (await answers(`http://127.0.0.1:${port}/healthz`)) === 200);
  await sh("docker rm -f ix-test");
  await asRoot(`-v ${work}:/work`, "rm -rf /work/root-owned");
});

test("a crash inside is over before Docker notices", async () => {
  await sh(`docker run -d --name ix-test -p ${port}:8080 -v ix-test:/data ${image}`);
  await until("it answers", async () => (await answers(`http://127.0.0.1:${port}/healthz`)) === 200);
  expect((await asRoot("--pid container:ix-test", "pkill -KILL -f 'ix serve'")).status).toBe(0);
  expect(await answers(`http://127.0.0.1:${port}/healthz`)).toBe(200);
  expect((await sh("docker inspect -f '{{.RestartCount}}' ix-test")).said).toBe("0");
});

test("a copy goes out and comes back", async () => {
  await sh(`docker run -d --name ix-test -p ${port}:8080 -v ix-test:/data ${image}`);
  await until("it answers", async () => (await answers(`http://127.0.0.1:${port}/healthz`)) === 200);
  await sh(`docker exec ix-test sqlite3 /data/ix.db "PRAGMA journal_mode=WAL; CREATE TABLE sample(x); INSERT INTO sample VALUES ('then')"`);
  expect(await sh("docker exec ix-test ix backup /data/backups/mine.db")).toEqual({ status: 0, said: "/data/backups/mine.db" });
  await sh(`docker exec ix-test sqlite3 /data/ix.db "UPDATE sample SET x = 'now'"`);
  expect(await sh("docker exec ix-test ix restore /data/backups/mine.db")).toEqual({ status: 0, said: "The copy is in place." });
  expect((await sh(`docker exec ix-test sqlite3 /data/ix.db "SELECT x FROM sample"`)).said).toBe("then");
});

/** What a gateway says to a stranger. Not the health check: a copy that is about to stop answers that one with 503. */
const stranger = { path: "/v1/models", status: 401 };

/** Requests as fast as `clients` can send them, over connections that are kept, as real programs do. */
function load(hit: () => Promise<number | string>, clients = 16) {
  let going = true;
  const failed: Record<string, number> = {};
  let answered = 0;
  const loops = Array.from({ length: clients }, async () => {
    while (going) { const got = await hit(); if (got === stranger.status) answered++; else failed[got] = (failed[got] ?? 0) + 1; }
  });
  const stop = async () => { going = false; await Promise.all(loops); return { answered, failed }; };
  return Object.assign(stop, { answered: () => answered });
}

// Both files tell the reader how to upgrade. Here their own words are carried out.
test.each(["traefik", "caddy"])("the recipe for %s upgrades without losing a request", async (proxy) => {
  const project = join(work, proxy);
  cpSync(deploy, project, { recursive: true });
  const file = `compose.${proxy}.yaml`;
  // No certificate exists for this name, and nobody outside is to be asked for one.
  const nobody = "extra_hosts: ['acme-v02.api.letsencrypt.org:127.0.0.1', 'acme.zerossl.com:127.0.0.1']";
  writeFileSync(join(project, "compose.override.yaml"), `services: {${proxy}: {${nobody}}}\n`);
  // `localhost` gets a certificate of Caddy's own.
  const domain = proxy === "caddy" ? "localhost" : "llm.test";
  // Only from the file, as the comments say: a terminal opened months later knows none of it.
  const settings = readFileSync(join(deploy, file), "utf8").split("\n").filter((l) => l.startsWith("#   echo ")).map((l) => l.slice(4));
  expect((await sh(`cd ${project} && ${settings.join(" && ").replace("ix.example.com", domain)}`)).status).toBe(0);
  const env = { COMPOSE_FILE: `${file}:compose.override.yaml`, COMPOSE_PROJECT_NAME: `ix-test-${proxy}` };
  // The commands as they stand in the file, but nothing is downloaded and the file above is used too.
  const recipe = readFileSync(join(deploy, file), "utf8").split("# To upgrade")[1]!.split("\n").filter((l) => /^#   (docker|old|sleep)/.test(l))
    .map((l) => l.slice(4).replaceAll(` -f ${file}`, "")).filter((l) => !/ pull /.test(l));
  expect(recipe.at(-1)).toContain("docker wait");
  const hit = () => fetch(`https://${proxy === "caddy" ? "localhost" : "127.0.0.1"}${stranger.path}`, {
    headers: { host: domain }, signal: AbortSignal.timeout(20_000), tls: { rejectUnauthorized: false },
  }).then(async (r) => { await r.arrayBuffer(); return r.status as number | string; }, (e) => String(e));
  try {
    const up = await sh(`cd ${project} && docker compose up -d --wait`, env);
    expect(up).toMatchObject({ status: 0 });
    await until("the proxy leads to it", async () => (await hit()) === stranger.status);
    const old = (await sh(`cd ${project} && docker compose ps -q intersection`, env)).said;
    await sh(`printf 'FROM ${image}\\nLABEL test=${proxy}' | docker build -t ${image} -`);

    // Not through a shell: it would eat the quotes of SQL.
    const inside = (...command: string[]) => $`docker compose exec -T intersection ${command}`.cwd(project).env({ ...process.env, ...env }).quiet().text();
    // Beside the gateway and not on this computer, whose firewall may let no container in.
    const beside = `--network ${env.COMPOSE_PROJECT_NAME}_default -v ${import.meta.dir}:/tests:ro oven/bun:${Bun.version}-slim`;
    expect(await sh(`docker run -d --name ix-provider ${beside} bun /tests/provider.ts`)).toMatchObject({ status: 0 });
    await inside("sqlite3", "/data/ix.db", people("http://ix-provider:8080"));
    const origin = `https://${proxy === "caddy" ? "localhost" : "127.0.0.1"}`;
    let first = "";
    await until("a key works", async () => (first = await ask(origin, domain)) === "whole", 60).catch(() => { throw new Error(first); });
    const network = JSON.parse((await sh(`docker network inspect ix-test-${proxy}_default`)).said)[0].IPAM.Config[0];
    expect(await whoAsks(origin, domain, inside)).toEqual({
      // Requests from this computer reach the proxy from the network's own address.
      address: network.Gateway ?? network.Subnet.replace("0/24", "1"), page: `https://${domain}`, status: 200, isGuarded: true, keepsHttps: true, knowsMe: true,
    });
    const finish = readers(origin, domain);
    const stop = load(hit);
    const done = await sh(`cd ${project} && set -e\n${recipe.join("\n")}`, env);
    // Enough requests to mean something, on a slow computer too.
    await until("five thousand answers", () => stop.answered() > 5000);
    const { answered, failed } = await stop();
    const read = await finish();
    await Bun.sleep(2000);
    const written = Number(await inside("sqlite3", "/data/ix.db", journal));
    console.log(`${proxy}: answers in pieces ${JSON.stringify(read)}, in the journal ${written}`);
    expect(read).toEqual({ whole: expect.any(Number) });
    expect(written).toBe(read.whole! + 1);
    console.log(`${proxy}: ${answered} answered, lost ${JSON.stringify(failed)}`);

    expect(done.status).toBe(0);
    const now = (await sh(`cd ${project} && docker compose ps -q intersection`, env)).said;
    expect(now).not.toBe(old);
    expect((await sh(`docker inspect -f '{{index .Config.Labels "test"}}' ${now}`)).said).toBe(proxy);
    expect(failed).toEqual({});
    expect(answered).toBeGreaterThan(5000);
  } finally {
    await sh("docker rm -f ix-provider");
    await sh(`cd ${project} && docker compose down -v`, env);
  }
}, 300_000);

test("stopping a container nobody balances takes a moment, not seconds", async () => {
  await sh(`docker run -d --name ix-test -v ix-test:/data ${image}`);
  await until("it is healthy", async () => (await sh("docker inspect -f '{{.State.Health.Status}}' ix-test")).said === "healthy");
  const began = Date.now();
  await sh("docker stop ix-test");
  // With a balancer it would be more than five.
  expect(Date.now() - began).toBeLessThan(5000);
  expect((await sh("docker inspect -f '{{.State.ExitCode}}' ix-test")).said).toBe("0");
}, 60_000);
