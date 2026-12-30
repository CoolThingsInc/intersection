// The Helm chart in a real cluster: install, upgrade under load, remove. Needs `kubectl` and `helm`, and the name of
// their context for a cluster with one node in IX_KUBE_CONTEXT: the current one may be somebody's production. In the
// cluster there has to be the image under the names below, and no namespace `ix-test`:
//   ghcr.io/coolthingsinc/intersection:one and :two
import { $ } from "bun";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { join } from "node:path";
import { ask, here, journal, people, provider, readers } from "./provider";

const chart = join(import.meta.dir, "../../deploy/helm");
const space = "ix-test";
const sh = async (command: string) => {
  const done = await $`sh -c ${command}`.quiet().nothrow();
  return { status: done.exitCode, said: `${done.stdout}${done.stderr}`.trim() };
};
const context = process.env.IX_KUBE_CONTEXT ?? "";
const kubectl = `kubectl --context "$IX_KUBE_CONTEXT"`;
const helm = (command: string) => sh(`helm --kube-context "$IX_KUBE_CONTEXT" ${command} --namespace ${space}`);
const kube = async (command: string) => (await sh(`${kubectl} --namespace ${space} ${command}`)).said;

let made = false;
beforeAll(async () => {
  if (!context) throw new Error("Name the cluster to install into: IX_KUBE_CONTEXT, one of `kubectl config get-contexts -o name`.");
  const done = await sh(`${kubectl} create namespace ${space}`);
  if (done.status) throw new Error(`Nothing was installed: ${done.said}`);
  made = true;
});
afterAll(async () => {
  if (!made) return;
  await helm("uninstall intersection");
  await sh(`${kubectl} delete namespace ${space} --timeout=60s`);
}, 120_000);

test("it installs and gets ready", async () => {
  const done = await helm(`install intersection ${chart} --set image.tag=one --set ingress.host=llm.test --wait --timeout 3m`);
  expect(done).toMatchObject({ status: 0 });
}, 240_000);

test("an upgrade loses no request", async () => {
  const address = await kube("get service intersection -o jsonpath='{.spec.clusterIP}'");
  // What a gateway says to a stranger. A copy that is about to stop answers the health check with 503.
  const hit = () => fetch(`http://${address}/v1/models`, { signal: AbortSignal.timeout(20_000) })
    .then(async (r) => { await r.arrayBuffer(); return r.status as number | string; }, (e) => String(e));
  const slow = provider();
  const inside = (sql: string) => $`kubectl --context ${context} --namespace ${space} exec deploy/intersection -- sqlite3 /data/ix.db ${sql}`.quiet().text();
  await inside(people(`http://${here}:${slow.port}`));
  for (let i = 0, last = ""; last !== "whole"; i++) { if (i === 30) throw new Error(last); last = await ask(`http://${address}`); if (last !== "whole") await Bun.sleep(500); }
  const finish = readers(`http://${address}`);
  let going = true;
  let answered = 0;
  const failed: Record<string, number> = {};
  const load = Array.from({ length: 8 }, async () => { while (going) { const got = await hit(); if (got === 401) answered++; else failed[got] = (failed[got] ?? 0) + 1; } });
  const done = await helm(`upgrade intersection ${chart} --set image.tag=two --set ingress.host=llm.test --wait --timeout 3m`);
  await Bun.sleep(8000);
  going = false;
  await Promise.all(load);
  const read = await finish();
  await Bun.sleep(2000);
  const written = Number(await inside(journal));
  slow.stop(true);
  console.log(`kubernetes: answers in pieces ${JSON.stringify(read)}, in the journal ${written}`);
  expect(read).toEqual({ whole: expect.any(Number) });
  expect(written).toBe(read.whole! + 1);
  expect(done).toMatchObject({ status: 0 });
  expect(await kube("get pods -o jsonpath='{.items[?(@.status.phase==\"Running\")].spec.containers[0].image}'")).toContain(":two");
  console.log(`kubernetes: ${answered} answered, lost ${JSON.stringify(failed)}`);
  expect(failed).toEqual({});
  expect(answered).toBeGreaterThan(5000);
}, 240_000);

test("removing the release keeps the database", async () => {
  expect(await helm("uninstall intersection --wait")).toMatchObject({ status: 0 });
  expect(await kube("get pvc -o name")).toContain("persistentvolumeclaim/intersection");
}, 120_000);
