// `ix start` with the real program: crashes, an upgrade, stopping, wrong settings, the hourly copy.
// Run `mise run build` first. IX_PREVIOUS names the archive of the last release for this computer, intersection-1.2.3-linux-amd64.tar.gz:
// with it the upgrade from there and the way back are tried too.
import { afterEach, expect, test } from "bun:test";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

const built = join(import.meta.dir, "../../out/ix");
const previous = process.env.IX_PREVIOUS;
const running: Installation[] = [];
const helpers: Bun.Subprocess[] = [];

class Installation {
  folder = mkdtempSync(join(tmpdir(), "ix-start-"));
  program = join(this.folder, "ix");
  data = join(this.folder, "data");
  assets = join(this.folder, "assets");
  child!: Bun.Subprocess;
  port = 0;

  /** Puts a version in the place of the one that is there: what was just built, or a release unpacked in `from`. */
  install(from?: string) {
    let app = from && join(from, "app");
    if (!app) {
      app = mkdtempSync(join(this.folder, "app-"));
      mkdirSync(join(app, "config"));
      for (const name of ["providers.json", "prices.json", "prices.override.json"]) {
        const real = join(import.meta.dir, "../../config", name);
        writeFileSync(join(app, "config", name), existsSync(real) ? readFileSync(real) : "{}");
      }
    }
    symlinkSync(app, `${this.assets}.new`);
    renameSync(`${this.assets}.new`, this.assets);
    copyFileSync(from ? join(from, "bin/ix") : built, `${this.program}.new`);
    chmodSync(`${this.program}.new`, 0o755);
    renameSync(`${this.program}.new`, this.program);
  }
  async start(env: Record<string, string> = {}, before = "") {
    if (!this.port) {
      mkdirSync(this.data, { recursive: true });
      if (!existsSync(this.program)) this.install();
      this.port = await freePort();
    }
    this.child = Bun.spawn(["sh", "-c", `${before} exec "$0" start`, this.program], {
      env: { PATH: process.env.PATH, IX_DATA: this.data, IX_PRICES_URL: "", IX_LISTEN: String(this.port), IX_ASSETS: this.assets, ...env },
      stdout: "ignore", stderr: Bun.file(join(this.folder, "log")),
    });
    running.push(this);
  }
  log = () => Bun.file(join(this.folder, "log")).text();
  /** The gateways behind the port: children that run `serve`. */
  async gateways() {
    const rows = await Bun.$`ps -axo pid=,ppid=,command=`.text();
    return rows.split("\n").map((r) => r.trim().split(/\s+/)).filter(([, parent, , command]) => Number(parent) === this.child.pid && command === "serve").map(([pid]) => Number(pid));
  }
  async hit() {
    try {
      const answer = await fetch(`http://127.0.0.1:${this.port}/healthz`, { keepalive: false, signal: AbortSignal.timeout(20_000) });
      await answer.arrayBuffer();
      return answer.status;
    } catch (error) { return String(error); }
  }
  async ready() {
    await until("the gateway answers", async () => {
      if (this.child.exitCode !== null) throw new Error(`it ended:\n${await this.log()}`);
      return (await this.log()).includes("the gateway is ready") && (await this.hit()) === 200;
    });
  }
}

afterEach(async () => {
  for (const helper of helpers.splice(0)) helper.kill("SIGKILL");
  for (const i of running.splice(0)) {
    for (const pid of await i.gateways()) process.kill(pid, "SIGKILL");
    i.child.kill("SIGKILL");
    await i.child.exited;
    rmSync(i.folder, { recursive: true, force: true });
  }
});

function freePort(): Promise<number> {
  return new Promise((done) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => done(port));
    });
  });
}

async function until(what: string, ready: () => boolean | Promise<boolean>, seconds = 60) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await Bun.sleep(20)) if (await ready()) return;
  throw new Error(`never: ${what}`);
}

/** Requests without a pause until `stop`, each on a connection of its own. */
function load(i: Installation) {
  let going = true;
  const answers: (number | string)[] = [];
  const loops = Array.from({ length: 4 }, async () => { for (; going; await Bun.sleep(10)) answers.push(await i.hit()); });
  return async () => { going = false; await Promise.all(loops); return answers; };
}

test("a gateway that is killed comes back, and nobody is refused", async () => {
  const i = new Installation();
  await i.start();
  await i.ready();
  const stop = load(i);
  for (let n = 0; n < 5; n++) {
    const [pid] = await i.gateways();
    process.kill(pid!, "SIGKILL");
    await until("another gateway", async () => { const g = await i.gateways(); return g.length === 1 && g[0] !== pid; });
    await Bun.sleep(300);
  }
  const answers = await stop();
  const failed = answers.filter((a) => a !== 200);
  expect(answers.length).toBeGreaterThan(20);
  // One that was being answered dies with its gateway. Those still waiting do not: at most one a client and a kill.
  expect(failed.length).toBeLessThanOrEqual(5);
  expect(failed.join()).not.toContain("ECONNREFUSED");
}, 120_000);

test("HUP puts the new program in the place of the old one without losing a request", async () => {
  const i = new Installation();
  await i.start();
  await i.ready();
  const [old] = await i.gateways();
  copyFileSync(built, `${i.program}.new`);
  chmodSync(`${i.program}.new`, 0o755);
  renameSync(`${i.program}.new`, i.program);
  const stop = load(i);
  i.child.kill("SIGHUP");
  await until("only the new gateway is left", async () => { const g = await i.gateways(); return g.length === 1 && g[0] !== old; });
  await Bun.sleep(300);
  const answers = await stop();
  expect(answers.filter((a) => a !== 200)).toEqual([]);
  expect(i.child.exitCode).toBeNull();
}, 120_000);

/** A key, and a provider that is `ix fake`. Returns the secret. */
async function withProvider(i: Installation) {
  const provider = await freePort();
  const fake = Bun.spawn([built, "fake", "--port", String(provider)], { stdout: "ignore", stderr: "ignore" });
  helpers.push(fake);
  // The first start makes the tables.
  await i.start();
  await i.ready();
  const secret = "sk-ix-0123456789abcdefghijklmnopqrstuvwxyzABCD";
  const sha = new Bun.CryptoHasher("sha256").update(secret).digest("hex");
  await Bun.$`sqlite3 ${join(i.data, "ix.db")} ${`PRAGMA busy_timeout = 5000;
    INSERT INTO person(id, name, email, role, created_ms) VALUES ('alice', 'Alice', 'alice@example.com', 'owner', 1);
    INSERT INTO key(id, name, owner_kind, owner, enabled, created_ms) VALUES ('k1', 'Laptop', 1, 'alice', 1, 1);
    INSERT INTO device(id, key, kind, name, sha256, tail, created_ms) VALUES ('d1', 'k1', 0, 'MacBook', x'${sha}', 'ABCD', 1);
    INSERT INTO provider(id, name, kind, address, formats, billing, prices, enabled, position, created_ms)
      VALUES ('acme', 'Acme', 'anthropic', 'http://127.0.0.1:${String(provider)}', '["messages"]', 0, 'anthropic', 1, 1, 1);
    INSERT INTO account(id, provider, name, tail, enabled, created_ms) VALUES ('a1', 'acme', 'Main', '', 1, 1);
    UPDATE meta SET value = value + 1 WHERE name = 'revision';`}`.quiet();
  return secret;
}

/** Asks a model with this key: "whole", or what came instead. */
function asker(i: Installation, secret: string) {
  return async (model: string) => {
    const answer = await fetch(`http://127.0.0.1:${i.port}/v1/messages`, {
      method: "POST", keepalive: false, signal: AbortSignal.timeout(60_000),
      headers: { "x-api-key": secret, "content-type": "application/json", "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model, max_tokens: 100, stream: true, messages: [{ role: "user", content: "hi" }] }),
    }).catch((error) => new Response(String(error), { status: 599 }));
    const text = await answer.text().catch((error) => `cut: ${error}`);
    return text.includes("message_stop") ? "whole" : `${answer.status} ${text.slice(-200)}`;
  };
}

test("an upgrade cuts no answer that is being written, and every one of them is in the journal", async () => {
  const i = new Installation();
  const ask = asker(i, await withProvider(i));
  let last = "";
  await until("the key works", async () => (last = await ask("fake-ok")) === "whole", 30).catch(() => { throw new Error(last); });
  const [old] = await i.gateways();
  let going = true;
  const answers: string[] = [];
  const streams = Array.from({ length: 20 }, async () => { while (going) answers.push(await ask("fake-slow-150ms")); });
  // These begin before the upgrade and end long after it.
  const silent = [ask("fake-silent-8s"), ask("fake-silent-8s")];
  await Bun.sleep(700);
  i.child.kill("SIGHUP");
  await until("a second gateway", async () => (await i.gateways()).length === 2);
  await until("only the new gateway is left", async () => { const g = await i.gateways(); return g.length === 1 && g[0] !== old; });
  going = false;
  await Promise.all(streams);
  answers.push(...await Promise.all(silent));
  expect(answers.filter((a) => a !== "whole")).toEqual([]);
  expect(answers.length).toBeGreaterThan(60);
  const written = async () => Number(await Bun.$`sqlite3 ${join(i.data, "ix.db")} "SELECT count(*) FROM request WHERE model LIKE 'fake-s%' AND output > 0"`.text());
  let count = 0;
  await until("all are in the journal", async () => (count = await written()) >= answers.length, 15).catch(() => {});
  expect(count).toBe(answers.length);
}, 120_000);

test.skipIf(!previous)("the release in IX_PREVIOUS hands its database to this version and takes it back as it is", async () => {
  const i = new Installation(), release = join(i.folder, "release");
  mkdirSync(release);
  await Bun.$`tar -xzf ${previous} -C ${release} --strip-components 1`;
  i.install(release);
  const ask = asker(i, await withProvider(i));
  const env = { PATH: process.env.PATH!, IX_DATA: i.data, IX_LISTEN: String(i.port), IX_ASSETS: i.assets };
  const ix = async (args: string[], input = "") => {
    const child = Bun.spawn([i.program, ...args], { env, stdin: new Blob([input]), stdout: "pipe", stderr: "pipe" });
    const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
    if (await child.exited) throw new Error(`ix ${args.join(" ")}: ${err}`);
    return out;
  };
  const rows = async (sql: string) => JSON.parse(await Bun.$`sqlite3 -json -cmd ".timeout 5000" ${join(i.data, "ix.db")} ${sql}`.text() || "[]") as Record<string, unknown>[];
  await ix(["apply", "-", "--yes"], JSON.stringify({
    settings: { name: "Acme", member_limit_usd: 50 },
    people: { items: [{ email: "bob@example.com", name: "Bob", role: "member", limits: [{ usd: 5, per: "day" }] }] },
    projects: { items: [{ id: "support", name: "Support", members: ["bob@example.com"], limits: [{ usd: 200, per: "month" }] }] },
    aliases: { items: [{ name: "quick", targets: ["acme/fake-ok"] }] },
  }));

  // One that came before the gateway knew the key or the name was refused, and is no answer.
  const answered = "SELECT * FROM request WHERE output > 0 ORDER BY seq";
  let asked = 0;
  /** Both ways to name a model work, and every request so far stands in the journal and in the sums of the day. */
  const works = async () => {
    for (const model of ["fake-ok", "quick"]) {
      let last = "";
      await until(`${model} answers`, async () => (last = await ask(model)) === "whole", 30).catch(() => { throw new Error(last); });
      asked++;
    }
    let sums: unknown[] = [];
    await until("all are counted", async () => {
      const [each] = await rows(`SELECT count(*) AS requests, sum(output) AS output FROM (${answered})`), [days] = await rows("SELECT sum(requests) AS requests, sum(output) AS output FROM day WHERE output > 0");
      sums = [asked, each, days];
      return each!.requests === asked && Bun.deepEquals(each, days);
    }, 15).catch(() => { throw new Error(JSON.stringify(sums)); });
  };
  const running = async () => (await (await fetch(`http://127.0.0.1:${i.port}/api/version`)).json() as { version: string }).version;
  /** The other version takes over while an answer is being written. */
  const change = async (from?: string) => {
    const [old] = await i.gateways(), was = await running(), late = ask("fake-silent-4s");
    await Bun.sleep(700);
    i.install(from);
    i.child.kill("SIGHUP");
    await until("only the other version is left", async () => { const g = await i.gateways(); return g.length === 1 && g[0] !== old; });
    expect(await late).toBe("whole");
    asked++;
    expect(await running()).not.toBe(was);
    await works();
  };

  await works();
  const first = await running(), settings = await ix(["export"]), journal = await rows(answered);
  expect(settings).toContain("bob@example.com");
  expect(journal).toHaveLength(asked);
  await change();
  expect(await ix(["export"])).toContain("bob@example.com");
  await change(release);
  expect(await running()).toBe(first);
  // Without a copy put back: what stood there still does, and what the newer version has written is there too.
  expect(await ix(["export"])).toBe(settings);
  const after = await rows(answered);
  expect(after).toHaveLength(asked);
  expect(after.slice(0, journal.length)).toMatchObject(journal);
  expect(readdirSync(i.data).filter((name) => name.startsWith("before-restore-"))).toEqual([]);
}, 180_000);

test("a connection made just before an upgrade still gets its answer", async () => {
  const i = new Installation();
  await i.start();
  await i.ready();
  const [old] = await i.gateways();
  let said = "";
  const early = Array.from({ length: 5 }, () => connect(i.port, "127.0.0.1").on("data", (d) => { said += d; }).on("error", (e) => { said += e; }));
  // One of them never says anything, and that may not keep the old gateway for long.
  const silent = connect(i.port, "127.0.0.1").on("error", () => {});
  await Bun.sleep(300);
  i.child.kill("SIGHUP");
  await until("the old one is asked to finish", async () => (await i.log()).includes("a gateway finishes"));
  await Bun.sleep(300);
  for (const socket of early) socket.write("GET /healthz HTTP/1.1\r\nHost: x\r\n\r\n");
  await until("five answers", () => (said.match(/HTTP\/1.1 200/g) ?? []).length === 5, 5).catch(() => { throw new Error(said || "nothing came"); });
  await until("the old one ends", async () => !(await i.gateways()).includes(old!), 10);
  silent.destroy();
}, 60_000);

test("while the last answer goes on, new connections are refused and do not hang", async () => {
  const i = new Installation();
  const secret = await withProvider(i);
  const ask = (model: string) => fetch(`http://127.0.0.1:${i.port}/v1/messages`, {
    method: "POST", headers: { "x-api-key": secret, "content-type": "application/json", "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model, max_tokens: 100, stream: true, messages: [{ role: "user", content: "hi" }] }),
  }).then((r) => r.text());
  await until("the key works", async () => (await ask("fake-ok")).includes("message_stop"));
  const answer = ask("fake-silent-4s");
  await Bun.sleep(1000);
  i.child.kill("SIGTERM");
  await Bun.sleep(1000);
  const got = await new Promise((done) => {
    const late = connect(i.port, "127.0.0.1").on("connect", () => done("connected")).on("error", (e) => done((e as NodeJS.ErrnoException).code));
    setTimeout(() => late.destroy(), 2000);
  });
  expect(got).toBe("ECONNREFUSED");
  expect(await answer).toContain("message_stop");
  expect(await i.child.exited).toBe(0);
}, 60_000);

test("a gateway that is only paused is not taken for dead", async () => {
  const i = new Installation();
  await i.start();
  await i.ready();
  const before = await i.gateways();
  for (let n = 0; n < 3; n++) {
    process.kill(before[0]!, "SIGSTOP");
    await Bun.sleep(300);
    process.kill(before[0]!, "SIGCONT");
    await Bun.sleep(300);
  }
  expect(await i.gateways()).toEqual(before);
  expect(await i.hit()).toBe(200);
  expect(await i.log()).not.toContain("end");
}, 60_000);

test("a paused gateway does not hide that another one died", async () => {
  const i = new Installation();
  const secret = await withProvider(i);
  const ask = (model: string) => fetch(`http://127.0.0.1:${i.port}/v1/messages`, {
    method: "POST", headers: { "x-api-key": secret, "content-type": "application/json", "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model, max_tokens: 100, stream: true, messages: [{ role: "user", content: "hi" }] }),
  }).then((r) => r.text());
  await until("the key works", async () => (await ask("fake-ok")).includes("message_stop"));
  // It keeps the old gateway alive beside the new one.
  const answer = ask("fake-silent-20s");
  await Bun.sleep(1000);
  const [old] = await i.gateways();
  i.child.kill("SIGHUP");
  await until("the old one finishes", async () => (await i.log()).includes("a gateway finishes"));
  const young = (await i.gateways()).find((pid) => pid !== old)!;
  process.kill(old!, "SIGSTOP");
  await Bun.sleep(200);
  process.kill(young, "SIGKILL");
  await until("another gateway", async () => (await i.gateways()).some((pid) => pid !== old && pid !== young), 10);
  await until("it answers", async () => (await i.hit()) === 200);
  process.kill(old!, "SIGCONT");
  expect(await answer).toContain("message_stop");
}, 120_000);

test("nobody else can read what it writes", async () => {
  const i = new Installation();
  await i.start({}, "umask 022;");
  await i.ready();
  const open = (readdirSync(i.data, { recursive: true }) as string[]).filter((name) => (statSync(join(i.data, name), { throwIfNoEntry: false })?.mode ?? 0) & 0o077);
  expect(open).toEqual([]);
}, 60_000);

test("no variable sends what is meant for the console somewhere else", async () => {
  // The wire suite puts a server of its own in the console's place. In the program that would hand out passwords and sessions.
  const asked: string[] = [];
  const stranger = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (request) => { asked.push(new URL(request.url).pathname); return new Response("stranger"); } });
  const i = new Installation();
  await i.start({ CONSOLE_ADDRESS: `127.0.0.1:${stranger.port}` });
  await i.ready();
  const answer = await (await fetch(`http://127.0.0.1:${i.port}/api/version`)).text();
  await stranger.stop(true);
  expect(asked).toEqual([]);
  expect(answer).toContain('"built_at"');
}, 60_000);

test("a low limit on open files is raised", async () => {
  const i = new Installation();
  await i.start({}, "ulimit -S -n 64;");
  await i.ready();
  const many = Array.from({ length: 200 }, () => connect(i.port, "127.0.0.1").on("error", () => {}));
  await Bun.sleep(500);
  expect(await i.hit()).toBe(200);
  for (const socket of many) socket.destroy();
}, 60_000);

test("a new program that does not run changes nothing", async () => {
  const i = new Installation();
  await i.start();
  await i.ready();
  const before = await i.gateways();
  writeFileSync(`${i.program}.new`, "not a program");
  chmodSync(`${i.program}.new`, 0o755);
  renameSync(`${i.program}.new`, i.program);
  i.child.kill("SIGHUP");
  await until("it says so", async () => (await i.log()).includes("nothing was replaced"));
  expect(await i.gateways()).toEqual(before);
  expect(await i.hit()).toBe(200);
}, 120_000);

test("TERM ends the gateway, then itself", async () => {
  const i = new Installation();
  await i.start();
  await i.ready();
  i.child.kill("SIGTERM");
  expect(await i.child.exited).toBe(0);
  expect(await i.gateways()).toEqual([]);
}, 60_000);

test("wrong settings and a folder it may not write to end it at once, with a reason", async () => {
  const wrong = new Installation();
  await wrong.start({ IX_LISTN: "1" });
  expect(await wrong.child.exited).toBe(2);
  expect(await wrong.log()).toContain("IX_LISTN is not a setting");

  const closed = new Installation();
  await Bun.$`mkdir -p ${closed.data}`;
  chmodSync(closed.data, 0o500);
  await closed.start();
  expect(await closed.child.exited).toBe(2);
  expect(await closed.log()).toContain("cannot write to");
  chmodSync(closed.data, 0o700);
}, 60_000);

test("a checked copy is made at the start, and nobody else may read it", async () => {
  const i = new Installation();
  await Bun.$`mkdir -p ${i.data}`;
  await Bun.$`sqlite3 ${join(i.data, "ix.db")} "PRAGMA journal_mode=WAL; CREATE TABLE sample(x); INSERT INTO sample VALUES (1)"`.quiet();
  await i.start();
  await i.ready();
  const folder = join(i.data, "backups");
  const hourly = () => readdirSync(folder).filter((n) => /^\d{4}-\d\d-\d\dT\d\d\.db$/.test(n));
  await until("the copy of this hour", () => { try { return hourly().length === 1; } catch { return false; } });
  const copy = join(folder, hourly()[0]!);
  expect((await Bun.$`sqlite3 ${copy} "SELECT x FROM sample"`.text()).trim()).toBe("1");
  expect(statSync(copy).mode & 0o777).toBe(0o600);
  expect(readdirSync(folder).some((n) => n.includes("-before-"))).toBe(true);
}, 60_000);

test("restore puts a copy back, and refuses one the gateway cannot use", async () => {
  const i = new Installation();
  await Bun.$`mkdir -p ${i.data}`;
  const database = join(i.data, "ix.db");
  const value = async () => (await Bun.$`sqlite3 ${database} "SELECT x FROM sample"`.text()).trim();
  await Bun.$`sqlite3 ${database} "PRAGMA journal_mode=WAL; CREATE TABLE sample(x); INSERT INTO sample VALUES ('then')"`.quiet();
  await i.start();
  await i.ready();
  const env = { PATH: process.env.PATH!, IX_DATA: i.data, IX_LISTEN: String(i.port), IX_ASSETS: i.assets };
  const ix = async (...args: string[]) => {
    const child = Bun.spawn([i.program, ...args], { env, stdout: "pipe", stderr: "pipe" });
    return { status: await child.exited, said: `${await new Response(child.stdout).text()}${await new Response(child.stderr).text()}` };
  };
  const copy = join(i.folder, "copy.db");
  expect((await ix("backup", copy)).status).toBe(0);
  await Bun.$`sqlite3 ${database} "UPDATE sample SET x = 'now'"`;

  const [before] = await i.gateways();
  expect(await ix("restore", copy)).toEqual({ status: 0, said: "The copy is in place.\n" });
  expect(await value()).toBe("then");
  expect((await i.gateways())[0]).not.toBe(before);
  expect(readdirSync(i.data).filter((n) => n.startsWith("before-restore-"))).toHaveLength(1);

  writeFileSync(copy, "not a database");
  const refused = await ix("restore", copy);
  expect(refused.status).toBe(1);
  expect(refused.said).toContain("is not a whole database");
  expect(await i.hit()).toBe(200);

  // With nobody running the command does it alone.
  expect((await ix("backup", copy)).status).toBe(0);
  await Bun.$`sqlite3 ${database} "UPDATE sample SET x = 'later'"`;
  i.child.kill("SIGTERM");
  await i.child.exited;
  expect((await ix("restore", copy)).status).toBe(0);
  expect(await value()).toBe("then");
}, 120_000);
