// `ix dev`, `ix show`, `ix tail`, `ix doctor` and `ix replay` with the real program, as a person types them.
// Run `mise run build` first.
import { Database } from "bun:sqlite";
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

setDefaultTimeout(120_000);
const built = join(import.meta.dir, "../../out/ix");
const work = mkdtempSync(join(tmpdir(), "ix-debug-"));
const plain = { PATH: process.env.PATH!, HOME: work, TMPDIR: work };

/** Other processes tell nobody when they are ready, so this looks again and again. */
async function until(what: string, ready: () => boolean | Promise<boolean>, seconds = 20) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await Bun.sleep(20)) if (await ready()) return;
  throw new Error(`never: ${what}`);
}

/** `ix dev`, and what it has printed so far. */
class Dev {
  said = "";
  env: Record<string, string> = {};
  child: Bun.Subprocess<"ignore", "pipe", "pipe">;
  complained = "";
  constructor(...args: string[]) {
    this.child = Bun.spawn([built, "dev", ...args], { env: plain, cwd: join(import.meta.dir, "../.."), stdout: "pipe", stderr: "pipe" });
    const read = async (from: ReadableStream<Uint8Array>, add: (text: string) => void) => { for await (const part of from) add(new TextDecoder().decode(part)); };
    void read(this.child.stdout, (text) => (this.said += text));
    void read(this.child.stderr, (text) => (this.complained += text));
  }
  async ready() {
    await until("ix dev is ready", () => {
      if (this.child.exitCode !== null) throw new Error(`it ended:\n${this.said}${this.complained}`);
      return this.said.includes("Requests as they come:");
    });
    const file = /^ {2}\. (.+)$/m.exec(this.said)![1]!;
    for (const [, name, value] of readFileSync(file, "utf8").matchAll(/^export (\w+)='(.*)'$/gm)) this.env[name!] = value!;
    return this;
  }
  get folder() { return join(this.env.IX_DATA!, ".."); }
  /** Commands it prints, by the line above them. */
  command(after: string) { return new RegExp(`^${after}.*\\n {2}(.+)$`, "m").exec(this.said)![1]!; }
  async gateway() {
    const rows = await Bun.$`ps -axo pid=,ppid=,command=`.text();
    return rows.split("\n").map((r) => r.trim().split(/\s+/)).filter(([, parent, , word]) => Number(parent) === this.child.pid && word === "serve").map(([pid]) => Number(pid));
  }
  async stop() { this.child.kill("SIGINT"); return this.child.exited; }
}

type Ran = { status: number; out: string; err: string };

async function run(args: string[], env: Record<string, string>, stdin = ""): Promise<Ran> {
  const child = Bun.spawn([built, ...args], { env: { ...plain, ...env }, stdin: new Blob([stdin]), stdout: "pipe", stderr: "pipe" });
  const [out, err, status] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { status, out, err };
}

/** The same in a window of so many columns. With `lines` it is stopped when it has shown so many. */
async function inWindow(cols: number, args: string[], env: Record<string, string>, lines?: number) {
  let out = "";
  const closed = Promise.withResolvers<void>();
  const child = Bun.spawn([built, ...args], {
    env: { ...plain, TERM: "xterm-256color", ...env },
    terminal: { cols, rows: 40, data: (_, bytes) => { out += new TextDecoder().decode(bytes); }, exit: () => closed.resolve() },
  });
  if (lines) { await until(`${lines} lines`, () => out.split("\n").length > lines); child.kill("SIGINT"); }
  await child.exited;
  await closed.promise;
  return out;
}

/** The only row of a query on the database of `ix dev`. */
function ask<Row>(question: string, database = join(dev.env.IX_DATA!, "ix.db")): Row {
  const db = new Database(database, { readonly: true });
  try { return db.query<Row, []>(question).get()!; } finally { db.close(); }
}

let dev: Dev;
/** Of the four commands in the welcome, in their order. */
const answers: Ran[] = [];
const ids: string[] = [];

beforeAll(async () => {
  dev = await new Dev("--port", "0").ready();
  // Not to /dev/stderr: on Linux that is a socket here, and nobody can open one by its path.
  const head = join(work, "head");
  for (const after of ["An answer", "A refusal", "A failover", "A stream that breaks"]) {
    const child = Bun.spawn(["bash", "-c", dev.command(after).replace("curl ", `curl -sS -D ${head} `)], { env: { ...plain, ...dev.env }, stdout: "pipe", stderr: "pipe" });
    const [out, complaint, status] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    const err = readFileSync(head, "utf8") + complaint;
    answers.push({ out, err, status });
    ids.push(/x-ix-request-id: (\S+)/i.exec(err)![1]!);
  }
  await until("all four are in the journal", () => ids.every((id) => dev.said.includes(id.slice(0, 14))));
});

afterAll(async () => {
  if (dev?.child.exitCode === null) await dev.stop();
  for (const s of servers.splice(0)) s.stop(true);
  // One of the copies cannot be written to.
  for (const name of readdirSync(work).filter((n) => n.startsWith("copy-"))) chmodSync(join(work, name), 0o700);
  rmSync(work, { recursive: true, force: true });
});

test("the lines that ix dev prints do what they say", () => {
  const [answer, refusal, failover, broken] = answers as [Ran, Ran, Ran, Ran];
  expect(answer.err).toContain("HTTP/1.1 200");
  expect(JSON.parse(answer.out).type).toBe("message");
  expect(refusal.err).toContain("HTTP/1.1 402");
  expect(refusal.out).toContain("Search indexer");
  expect(failover.err).toContain("HTTP/1.1 200");
  expect(JSON.parse(failover.out).choices).toHaveLength(1);
  // curl's word for a transfer that ended too early.
  expect(broken.status).toBe(18);
  expect(broken.out.match(/^event: /gm)!.length).toBeGreaterThanOrEqual(3);
  expect(dev.said).toMatch(/402 +Search indexer .*budget_exceeded/);
  expect(dev.said).toMatch(/200 +Alice's laptop .*stream_broken/);
});

test("a model that a request only mentions decides nothing", async () => {
  // Codex names a small model in the description of one of its tools.
  const tools = [{ type: "function", name: "spawn", description: "Starts a helper. gpt-6-luna is enough for small tasks.", parameters: {} }];
  const send = (address: string, key: string, model: string) =>
    fetch(`${address}/v1/responses`, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: JSON.stringify({ tools, model, input: "Hello" }) });
  const through = await send(`${dev.env.IX}/openai`, dev.env.KEY!, "gpt-5.4-mini");
  expect([through.status, (await through.text()).includes("revoked")]).toEqual([200, false]);

  const { address } = ask<{ address: string }>("SELECT address FROM provider WHERE id = 'openai'");
  expect((await send(address, "fake-openai", "gpt-5.4-mini")).status).toBe(200);
  expect((await send(address, "fake-openai", "gpt-6-luna")).status).toBe(529);
  expect((await send(address, "fake-old", "gpt-5.4-mini")).status).toBe(401);
});

test("one request is told as it was, by whatever of it was pasted", async () => {
  const [, refused, moved, broken] = ids as [string, string, string, string];
  const story = await run(["show", moved], dev.env);
  expect(story).toMatchObject({ status: 0, err: "" });
  for (const line of [
    /^Key +Alice's laptop, of Alice, on MacBook$/m, /^Model +fast, which led to anthropic\/claude-haiku-5-5$/m,
    /account Old.*\n.*401.*went on to the next account$/m, /account Main.*\n.*529.*went on to the next account$/m, /^ +[\d,]+ input +\$/m,
  ]) expect(story.out).toMatch(line);
  // What the lines cost adds up to the amount.
  const costs = [...story.out.matchAll(/^ +[\d,]+ (?:input|cache read|cache write|long cache write|output) .*\$([\d.]+)$/gm)].map((m) => Number(m[1]));
  expect(costs.reduce((a, b) => a + b, 0)).toBeCloseTo(Number(/^Cost +\$([\d.]+)/m.exec(story.out)![1]), 10);

  const theirs = /^Their id +(\S+)$/m.exec(story.out)![1]!;
  for (const words of [[moved.slice(0, 20)], [theirs], [`Request ID: ${theirs}`], ["-"]]) {
    expect((await run(["show", ...words], dev.env, `error at 02:14, see http://gw.example.com/#requests/${moved}.\n`)).out).toStartWith(moved);
  }
  const pasted = await run(["show", ...answers[1]!.out.split(" ")], dev.env);
  expect(pasted.out).toStartWith(`${refused}  refused  budget_exceeded  402\n\nThe key "Search indexer" used $2.0`);
  expect(pasted.out).toContain("Fix: It starts again on ");
  expect((await run(["show", broken], dev.env)).out).toContain("closed the connection before the answer was over.");

  const nobody = await run(["show", "ixr_01JFX4T8Q2M7W9ABCDEFGHJKMN"], dev.env);
  expect(nobody.status).toBe(1);
  expect(nobody.out + nobody.err).toContain("ix tail");

  const json = JSON.parse((await run(["show", moved, "--json"], dev.env)).out);
  expect(json).toMatchObject({ id: moved, status: "ok", provider: "anthropic", asked: "fast", why: null });
  // Either account may be asked first.
  const statuses: number[] = json.attempts.map((a: { http_status: number }) => a.http_status);
  expect([...statuses.slice(0, -1).sort(), statuses.at(-1)]).toEqual([401, 529, 200]);
});

test("no line is wider than the window, and only a window gets colours", async () => {
  for (const cols of [60, 80, 100, 140]) {
    for (const args of [["tail", "-n", "40"], ["show", ids[1]!], ["show", ids[2]!], ["doctor"]]) {
      const out = await inWindow(cols, args, dev.env, args[0] === "tail" ? 40 : undefined);
      expect(out).toContain("\x1b[");
      for (const line of Bun.stripANSI(out).split(/\r?\n|\r/)) {
        // A path or a link is not broken: it would lead nowhere.
        if (Bun.stringWidth(line) > cols && !/\S{30}/.test(line)) throw new Error(`${args.join(" ")} at ${cols}: ${line}`);
      }
    }
  }
  for (const args of [["show", ids[2]!], ["doctor"]]) expect((await run(args, dev.env)).out).not.toContain("\x1b");
  expect(await inWindow(80, ["show", ids[2]!], { ...dev.env, NO_COLOR: "1" })).not.toContain("\x1b[3");
});

test("ix tail shows what comes, filtered, and ends with its reader", async () => {
  /** One line of the past says that it is there. */
  const follow = async (...args: string[]) => {
    const f = { child: Bun.spawn([built, "tail", "-n", "1", ...args], { env: { ...plain, ...dev.env }, stdout: "pipe", stderr: "inherit" }), out: "" };
    void (async () => { for await (const part of f.child.stdout) f.out += new TextDecoder().decode(part); })();
    await until(`ix tail ${args.join(" ")} has begun`, () => f.out.includes("\n"));
    f.out = "";
    return f;
  };
  const [all, failed, other] = await Promise.all([follow(), follow("--failed", "--json"), follow("--key", "search INDEXER")]);
  const send = async (model: string, key: string) => {
    const answer = await fetch(`${dev.env.IX}/v1/messages`, { method: "POST", headers: { "x-api-key": key }, body: JSON.stringify({ model, max_tokens: 9, messages: [{ role: "user", content: "Hello" }] }) });
    await answer.arrayBuffer();
    return answer.headers.get("x-ix-request-id")!;
  };
  const sent = [await send("claude-haiku-5-5", dev.env.KEY!), await send("fake-status-500", dev.env.KEY!), await send("claude-haiku-5-5", dev.env.USED_UP_KEY!)];
  const last = sent[2]!;
  await until("all have seen the last one", () => all.out.includes(last) && failed.out.includes(last) && other.out.includes(last));
  for (const f of [all, failed, other]) { f.child.kill("SIGINT"); expect(await f.child.exited).toBe(0); }
  const lines = (out: string) => out.trim().split("\n");
  expect(lines(all.out).map((l) => l.split(/\s+/).at(-1)!)).toEqual(sent);
  expect(lines(failed.out).map((l) => JSON.parse(l).id)).toEqual(sent.slice(1));
  expect(lines(other.out)).toHaveLength(1);

  // The reader leaves, and no new request comes to tell us so.
  const piped = await Bun.$`${built} tail -n 50 | head -3`.env({ ...plain, ...dev.env }).text();
  expect(piped.trim().split("\n")).toHaveLength(3);
});

// The doctor

const servers: Bun.TCPSocketListener[] = [];

/** A server that answers a connection with these bytes once a request is there. `null`: it says nothing. */
function answering(reply: (request: string) => string | Promise<string> | null): string {
  const server = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: {
    data: async (socket, bytes) => {
      const answer = await reply(bytes.toString("latin1"));
      if (answer !== null) socket.end(answer);
    },
  } });
  servers.push(server);
  return `http://127.0.0.1:${server.port}`;
}

const page = (body: string, fields = "") => `HTTP/1.1 200 OK\r\ncontent-length: ${Buffer.byteLength(body)}\r\n${fields}connection: close\r\n\r\n${body}`;

type Finding = { check: string; status: string; seen: string; fix: string | null };
let copies = 0;

/** A copy of the installation, for damage that a running gateway should not see. */
function copy(change: (db: Database, data: string) => void): Record<string, string> {
  const data = join(work, `copy-${++copies}`);
  mkdirSync(data);
  // With what is still in the log beside it.
  const from = new Database(join(dev.env.IX_DATA!, "ix.db"), { readonly: true });
  writeFileSync(join(data, "ix.db"), from.serialize());
  from.close();
  const db = new Database(join(data, "ix.db"));
  change(db, data);
  db.close();
  return { IX_DATA: data, IX_SECRET_KEY_FILE: join(data, "secret.key") };
}

const sealed = "UPDATE account SET secret = x'01aabbccdd000102030405060708090a0b0c0d0e0f', source = '' WHERE name = 'Main' AND provider = 'openai'";

test("ix doctor finds what is planted, says what to do, and nothing else is new", async () => {
  const usual = await run(["doctor", "--json"], dev.env);
  // On many Linuxes temporary files are in memory, and the doctor is right to say so.
  const before = (JSON.parse(usual.out).findings as Finding[]).filter((f) => f.check !== "disk" && (f.status === "broken" || f.status === "soon"));
  // The company comes with an account that is turned away, and a model without a price.
  expect(before.map((f) => `${f.check} ${f.status}`)).toEqual(["account broken", "prices soon"]);
  expect(before[0]!.seen).toContain("account Old");
  expect(usual.status).toBe(1);

  const elsewhere = answering(() => page("a shop"));
  const late = answering(() => page("{}", `date: ${new Date(Date.now() + 3_600_000).toUTCString()}\r\n`));
  // It collects the whole answer before it passes it on.
  const collecting = answering(async (request) => {
    const answer = await fetch(dev.env.IX + request.split(" ")[1]!);
    return page(await answer.text(), "content-type: text/event-stream\r\n");
  });
  const silent = answering(() => null);
  const old = join(work, "old-assets");
  cpSync(dev.env.IX_ASSETS!, old, { recursive: true });
  const prices = join(old, "config/prices.json");
  writeFileSync(prices, readFileSync(prices, "utf8").replace(/"fetched":\s*"[^"]+"/, '"fetched": "2026-01-02"'));

  type Planted = { env: Record<string, string>; check: string; status: string; seen: RegExp; fix: RegExp; code?: number };
  const planted: Record<string, Planted> = {
    "a misspelled variable": { env: { IX_LISTNE: "1" }, check: "settings", status: "broken", seen: /IX_LISTNE/, fix: /ix config/, code: 2 },
    "a port that is no number": { env: { IX_LISTEN: "http" }, check: "settings", status: "broken", seen: /IX_LISTEN/, fix: /./, code: 2 },
    "a data folder that cannot be written to": {
      env: copy((_, data) => chmodSync(data, 0o500)), check: "data", status: "broken", seen: /cannot write to/, fix: /chown/,
    },
    "a damaged database": {
      env: copy((db, data) => {
        const { rootpage } = db.query<{ rootpage: number }, []>("SELECT rootpage FROM sqlite_master WHERE name = 'request'").get()!;
        const { page_size } = db.query<{ page_size: number }, []>("PRAGMA page_size").get()!;
        db.close();
        const file = readFileSync(join(data, "ix.db"));
        file.fill(0x5a, (rootpage - 1) * page_size, rootpage * page_size);
        writeFileSync(join(data, "ix.db"), file);
      }), check: "database", status: "broken", seen: /is damaged/, fix: /ix restore/,
    },
    "a database of a newer version": {
      env: copy((db) => db.run("INSERT INTO schema_migrations(version, name, checksum) SELECT version + 1, 'later', checksum FROM schema_migrations ORDER BY version DESC LIMIT 1")),
      // Going back one version is allowed, so there is nothing to do. The status is that of the account.
      check: "database", status: "ok", seen: /newer version \(\d+\), which .* works on too/, fix: /^$/,
    },
    "copies that stopped four days ago": {
      env: copy((_, data) => {
        const made = join(data, "backups", "2026-12-20T10.db"), then = new Date(Date.now() - 4 * 86_400_000);
        mkdirSync(join(data, "backups"));
        cpSync(join(data, "ix.db"), made);
        utimesSync(made, then, then);
      }), check: "backup", status: "broken", seen: /4 days ago/, fix: /ix backup/,
    },
    "copies that a full disk cut short": {
      env: copy((_, data) => { mkdirSync(join(data, "backups")); writeFileSync(join(data, "backups", "2026-12-20T10.db"), readFileSync(join(data, "ix.db")).subarray(0, 9_000)); }),
      check: "backup", status: "broken", seen: /cut short/, fix: /disk is full/,
    },
    "a key file that is gone": { env: copy((db) => db.run(sealed)), check: "secret key", status: "broken", seen: /is gone/, fix: /Put the file back/ },
    "the key file of another installation": {
      env: copy((db, data) => { db.run(sealed); writeFileSync(join(data, "secret.key"), "0f".repeat(32), { mode: 0o600 }); }),
      check: "secret key", status: "broken", seen: /encrypted with another key/, fix: /old file back/,
    },
    "a gateway that is not there": {
      env: { ...copy((db) => db.run("UPDATE instance SET seen_ms = seen_ms - 7200000")), IX_LISTEN: "18219" },
      check: "gateway", status: "broken", seen: /No gateway is running.*2 hours ago/, fix: /Start it/,
    },
    "a port that another program has": {
      env: { ...copy((db) => db.run("DELETE FROM instance")), IX_LISTEN: elsewhere.split(":").at(-1)! }, check: "gateway", status: "broken", seen: /another program/, fix: /IX_LISTEN/,
    },
    "a public address that leads elsewhere": { env: { IX_PUBLIC_URL: elsewhere }, check: "address", status: "broken", seen: /something else/, fix: /IX_PUBLIC_URL/ },
    "a proxy that collects answers": { env: { IX_PUBLIC_URL: collecting }, check: "streaming", status: "broken", seen: /all at once/, fix: /proxy_buffering off/ },
    "a provider that cannot be reached": {
      env: copy((db) => db.run("UPDATE provider SET address = 'http://127.0.0.1:1' WHERE id = 'anthropic'")),
      check: "account", status: "broken", seen: /Anthropic, account Main.*/, fix: /Every request to Anthropic fails/,
    },
    "a clock that is an hour behind": {
      env: copy((db) => db.run("UPDATE provider SET address = ?", [late])), check: "clock", status: "broken", seen: /(59 min|1 h 0 min).* behind/, fix: /synchronisation/,
    },
    "prices from last winter": { env: { IX_ASSETS: old }, check: "prices", status: "soon", seen: /2026-01-02, more than a month old/, fix: /upgrade/ },
    "a sign-in provider that is silent": {
      env: copy((db) => db.run(`INSERT INTO sign_in(id, name, issuer, client_id, source, scopes, groups_claim, domains, default_role, enabled, position, created_ms)
        VALUES('okta', 'Okta', '${silent}', 'x', 'env:NONE', '[]', '', '[]', 'member', 1, 1, 1)`)),
      check: "sign-in", status: "broken", seen: /Okta does not answer/, fix: /nobody can sign in/,
    },
    "a channel that takes no messages": {
      env: copy((db) => db.run("INSERT INTO channel(id, name, kind, source, events, enabled, created_ms, last_error) VALUES('c', 'Ops chat', 'slack', 'env:NONE', '[]', 1, 1, 'it answered 404.')")),
      check: "messages", status: "broken", seen: /Ops chat.*404/, fix: /Test/,
    },
  };
  if (process.getuid!() === 0) delete planted["a data folder that cannot be written to"];
  const missed: string[] = [];
  await Promise.all(Object.entries(planted).map(async ([name, p]) => {
    const { status, out } = await run(["doctor", "--json"], { ...dev.env, ...p.env });
    const found = (JSON.parse(out).findings as Finding[]).filter((f) => f.check === p.check);
    if (!found.some((f) => f.status === p.status && p.seen.test(f.seen) && p.fix.test(f.fix ?? ""))) missed.push(`${name}: ${JSON.stringify(found)}`);
    if (status !== (p.code ?? 1)) missed.push(`${name}: status ${status}`);
  }));
  expect(missed).toEqual([]);
});

// Playing again

/** The folder of a recorded request. */
const taped = (id: string) => {
  const root = join(dev.env.IX_DATA!, "captures");
  const day = readdirSync(root).find((d) => existsSync(join(root, d, id)))!;
  return join(root, day, id);
};

test("a recorded exchange plays again, and one changed byte is found", async () => {
  for (const id of [ids[0]!, ids[2]!, ids[3]!]) {
    expect(await run(["replay", id], dev.env)).toMatchObject({ status: 0, out: expect.stringContaining("As it was, to the last byte") });
  }
  expect((await run(["replay", ids[3]!, "--split", "7"], dev.env)).status).toBe(0);
  expect(await run(["replay", ids[1]!], dev.env)).toMatchObject({ status: 1, err: expect.stringContaining("was not recorded") });

  // Google's calls name the model in the path, and a batch does it again in every entry.
  const openai = ask<{ address: string }>("SELECT address FROM provider WHERE id = 'openai'").address;
  const applied = await run(["apply", "-", "--yes"], dev.env, JSON.stringify({
    providers: { items: [{ id: "gemini", name: "Gemini", kind: "gemini", address: openai, formats: ["gemini"], prices: "", accounts: [{ name: "Main", secret: "none" }] }] },
    aliases: { items: [{ name: "embed", targets: ["gemini/gemini-embedding-1"] }] },
  }));
  expect(applied).toMatchObject({ status: 0 });
  const entry = (text: string) => ({ model: "models/embed", content: { parts: [{ text }] } });
  let batch = "";
  await until("the gateway knows the new provider", async () => {
    const answer = await fetch(`${dev.env.IX}/v1beta/models/embed:batchEmbedContents`, {
      method: "POST", headers: { "x-goog-api-key": dev.env.KEY!, "content-type": "application/json" }, body: JSON.stringify({ requests: [entry("Hello"), entry("Bye")] }),
    });
    batch = answer.headers.get("x-ix-request-id")!;
    await answer.arrayBuffer();
    return answer.status === 200;
  });
  await until("the batch is in the journal", () => ask<{ n: number }>(`SELECT count(*) AS n FROM request WHERE id = '${batch}' AND state = 1`).n === 1);
  expect(await run(["replay", batch], dev.env)).toMatchObject({ status: 0, out: expect.stringContaining("As it was, to the last byte") });

  const kept = join(work, "kept");
  expect((await run(["replay", ids[0]!, "--save", kept], dev.env)).status).toBe(0);
  expect(readFileSync(join(kept, "request"), "utf8")).not.toContain("Hello");
  expect((await run(["replay", kept], plain)).status).toBe(0);
  // What the test expects is no longer what the gateway counts.
  const expected = join(kept, "expect.json");
  writeFileSync(expected, JSON.stringify({ ...JSON.parse(readFileSync(expected, "utf8")), output: 1 }));
  expect(await run(["replay", kept], plain)).toMatchObject({ status: 1, out: expect.stringMatching(/^Not as it was\.\nCounted output was 1, now it is \d+/) });

  // The gateway died while it was writing this one down.
  const half = join(work, "half");
  cpSync(taped(ids[3]!), half, { recursive: true });
  truncateSync(join(half, "cuts"), Math.floor(statSync(join(half, "cuts")).size / 2));
  expect(await run(["replay", half], plain)).toMatchObject({ status: 1, err: expect.stringContaining("stopped before the exchange was over") });
  rmSync(join(half, "answer"));
  expect(await run(["replay", half], plain)).toMatchObject({ status: 1, err: expect.stringContaining("answer") });
  expect(readdirSync(work).filter((name) => name.startsWith("ix-replay-"))).toEqual([]);
});

test("the provider itself is asked only after a yes, with a key that does not stay", async () => {
  const requests = () => ask<{ n: number }>("SELECT count(*) AS n FROM request").n;
  const before = requests();
  const asked = await run(["replay", ids[0]!, "--real"], dev.env, "n\n");
  expect(asked.status).toBe(1);
  expect(asked.out).toMatch(/asks anthropic for claude-haiku-5-5 once more\. It cost \$/);
  expect(requests()).toBe(before);

  const real = await run(["replay", ids[0]!, "--real", "--yes"], dev.env);
  expect(real).toMatchObject({ status: 0, out: expect.stringMatching(/^status +200 +200$/m) });
  await until("it is in the journal", () => requests() === before + 1);
  expect(ask<{ made: number; gone: number }>("SELECT count(*) AS made, count(deleted_ms) AS gone FROM key")).toEqual({ made: 4, gone: 1 });
});

// The end

test("everything is told while the gateway is down", async () => {
  const [gateway] = await dev.gateway();
  process.kill(gateway!, "SIGKILL");
  expect(await dev.child.exited).toBe(1);
  expect(dev.complained).toContain("killed by signal 9");
  expect((await run(["show", ids[2]!], dev.env)).status).toBe(0);
  expect(JSON.parse(await Bun.$`${built} tail -n 1 --json | head -1`.env({ ...plain, ...dev.env }).quiet().text()).status).toBeString();
  const down = JSON.parse((await run(["doctor", "--json"], dev.env)).out).findings as Finding[];
  expect(down.find((f) => f.check === "gateway")).toMatchObject({ status: "broken", seen: expect.stringContaining("Either it has just stopped") });
  rmSync(dev.folder, { recursive: true, force: true });
});

test("Ctrl-C leaves nothing, unless it was asked to keep", async () => {
  const short = await new Dev("--port", "0").ready();
  const [gateway] = await short.gateway();
  expect(statSync(short.folder).mode & 0o077).toBe(0);
  const taken = await run(["dev", "--port", short.env.IX_LISTEN!], {});
  expect(taken).toMatchObject({ status: 1, err: expect.stringContaining(`another program uses port ${short.env.IX_LISTEN}`) });
  expect(await short.stop()).toBe(0);
  expect(existsSync(short.folder)).toBe(false);
  expect(() => process.kill(gateway!, 0)).toThrow();

  const kept = await new Dev("--port", short.env.IX_LISTEN!, "--keep").ready();
  expect(await kept.stop()).toBe(0);
  const again = await new Dev("--port", short.env.IX_LISTEN!, "--keep").ready();
  expect([again.folder, again.env.KEY]).toEqual([kept.folder, kept.env.KEY]);
  expect((await fetch(`${again.env.IX}/v1/models`, { headers: { "x-api-key": again.env.KEY! } })).status).toBe(200);
  expect(await again.stop()).toBe(0);
});
