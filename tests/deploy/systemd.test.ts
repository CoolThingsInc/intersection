// The archive on a Debian with systemd: install, crash, upgrade and go back, by the commands written at the top
// of deploy/systemd/intersection.service. Needs Docker and an archive for this computer's platform: the one that
// `mise run release try` leaves, or another in IX_ARCHIVE.
import { $ } from "bun";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";

const archive = process.env.IX_ARCHIVE ?? join(import.meta.dir, `../../out/release/0.0.0-try/intersection-0.0.0-try-linux-${process.arch === "arm64" ? "arm64" : "amd64"}.tar.gz`);
const name = basename(archive);
const version = /^intersection-(.+)-linux-/.exec(name)?.[1] ?? "";
const port = 18082;
const sh = async (command: string) => {
  const done = await $`sh -c ${command}`.quiet().nothrow();
  return { status: done.exitCode, said: `${done.stdout}${done.stderr}`.trim() };
};
/** In the Debian, as root in the folder with the archive. */
const inside = async (command: string) => {
  const done = await $`docker exec -w /root ix-systemd sh -ec ${command}`.quiet().nothrow();
  return { status: done.exitCode, said: `${done.stdout}${done.stderr}`.trim() };
};
async function until(what: string, ready: () => Promise<boolean>, seconds = 60) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await Bun.sleep(100)) if (await ready()) return;
  throw new Error(`never: ${what}`);
}
const hit = () => fetch(`http://127.0.0.1:${port}/v1/models`, { signal: AbortSignal.timeout(20_000) })
  .then(async (r) => { await r.arrayBuffer(); return r.status as number | string; }, (e) => String(e));
const mainPid = async () => (await inside("systemctl show -p MainPID --value intersection")).said;

/** The commands under a word of the unit's first comment, with this archive's name in them. */
function written(word: string): string {
  const unit = readFileSync(join(import.meta.dir, "../../deploy/systemd/intersection.service"), "utf8");
  const lines = unit.split("\n[Unit]")[0]!.split("\n").map((l) => l.replace(/^# ?/, ""));
  const from = lines.findIndex((l) => l.startsWith(`${word}:`));
  const to = lines.findIndex((l, i) => i > from && /^\w[\w ]*:/.test(l));
  return lines.slice(from, to < 0 ? undefined : to).map((l) => l.slice(11).replace(/ {3,}.*/, ""))
    .filter((l) => !l.startsWith("journalctl")).join("\n").replaceAll("intersection-1.2.3-linux-amd64.tar.gz", name).replaceAll("1.2.3", version);
}

beforeAll(async () => {
  expect(version).not.toBe("");
  await sh("printf 'FROM debian:13-slim\\nRUN apt-get update && apt-get install -y --no-install-recommends systemd dbus curl\\nCMD [\"/lib/systemd/systemd\"]\\n' | docker build -q -t ix-systemd -");
  // It has to mount things and to manage its own processes, and we look which program each of them runs. With --privileged
  // it would also reach the devices and the kernel settings of this computer. Docker 28 was the first to do without.
  const rights = "--cap-add SYS_ADMIN --cap-add SYS_PTRACE --security-opt seccomp=unconfined --security-opt apparmor=unconfined --security-opt writable-cgroups=true --cgroupns=private";
  await sh(`docker rm -f ix-systemd; docker run -d --name ix-systemd ${rights} --tmpfs /run --tmpfs /tmp -p ${port}:8080 ix-systemd`);
  await sh(`docker cp ${archive} ix-systemd:/root/`);
  await until("systemd runs", async () => /running|degraded/.test((await inside("systemctl is-system-running || true")).said));
}, 600_000);
afterAll(async () => { await sh("docker rm -fv ix-systemd"); }, 60_000);

test("the commands for installing install it", async () => {
  expect(written("Install")).toContain("systemctl enable --now intersection");
  expect(await inside(written("Install"))).toMatchObject({ status: 0 });
  await until("it answers on its own computer", async () => (await inside("curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8080/v1/models")).said === "401");
  expect(await hit()).not.toBe(401);
  await inside("echo IX_ANY_ADDRESS=1 > /etc/intersection.env && systemctl restart intersection");
  await until("it answers", async () => (await hit()) === 401);
  expect((await inside("ls /var/lib/private/intersection")).said).toContain("version");
  expect(Number((await inside(`stat -c %u /proc/${await mainPid()}`)).said)).toBeGreaterThan(0);
}, 120_000);

test("the commands for an upgrade lose no request and keep the service's process", async () => {
  // The next version is this one in another folder: what matters is the way.
  await inside(`cp -r /opt/intersection-${version} /opt/intersection-next`);
  const before = await mainPid();
  const group = (await inside("systemctl show -p ControlGroup --value intersection")).said;
  let going = true;
  let answered = 0;
  const failed: Record<string, number> = {};
  const load = Array.from({ length: 8 }, async () => { while (going) { const got = await hit(); if (got === 401) answered++; else failed[got] = (failed[got] ?? 0) + 1; } });
  expect(await inside("ln -sfn intersection-next /opt/intersection && systemctl reload intersection")).toMatchObject({ status: 0 });
  await until("only the new gateway runs", async () => {
    const programs = (await inside(`for p in $(cat /sys/fs/cgroup${group}/cgroup.procs); do readlink /proc/$p/exe; done`)).said.split("\n");
    return programs.length === 2 && programs.every((p) => p.startsWith("/opt/intersection-next/"));
  });
  await until("five thousand answers", async () => answered > 5000);
  going = false;
  await Promise.all(load);
  console.log(`systemd: ${answered} answered, lost ${JSON.stringify(failed)}`);
  expect(failed).toEqual({});
  expect(await mainPid()).toBe(before);
}, 120_000);

test("`ix` makes a copy and brings it back as the service's user", async () => {
  const made = await inside("ix backup");
  expect(made).toMatchObject({ status: 0 });
  expect(made.said).toMatch(/^\/var\/lib\/intersection\/backups\/by-hand-\S+\.db$/);
  expect(await inside(`ix restore ${made.said}`)).toEqual({ status: 0, said: "The copy is in place." });
  // A copy brought from elsewhere by root.
  await inside(`cp ${made.said} /var/lib/intersection/backups/brought.db && chmod 644 /var/lib/intersection/backups/brought.db`);
  expect(await inside("ix restore /var/lib/intersection/backups/brought.db")).toEqual({ status: 0, said: "The copy is in place." });
  // Everything has one owner, and it is not root: the service can read all of it.
  const owners = (await inside("find /var/lib/private/intersection ! -name brought.db -printf '%U\\n' | sort -u")).said;
  expect(owners).toMatch(/^[1-9]\d*$/);
  await until("it answers", async () => (await hit()) === 401);
  expect((await inside("ix restore /nowhere.db")).status).not.toBe(0);
}, 120_000);

test("a crash of everything is repaired by systemd, wrong settings are not tried again and again", async () => {
  await inside(`kill -KILL ${await mainPid()}`);
  await until("it answers again", async () => (await hit()) === 401);
  await inside("echo IX_LISTN=1 > /etc/intersection.env; systemctl restart intersection || true");
  await until("it stays down", async () => (await inside("systemctl is-failed intersection || true")).said === "failed");
  expect((await inside("journalctl -u intersection -n 5 -o cat")).said).toContain("IX_LISTN is not a setting");
}, 120_000);
