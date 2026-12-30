// Makes out/prices/prices.json, the list that gateways fetch once a day: `mise run prices:publish -- LAST [--accept]`. LAST is
// the list that they fetch now. `.github/workflows/prices.yml` runs this every day and puts the result on the branch `prices`.
//
// A gateway judges the new list here, by its own rules, before all the others do. When it would refuse the whole list, this
// stops and nothing is published. A price that it would not believe stays as it was, and out/prices/held.txt names it.
// `--accept`: a person has looked at these prices, and they go out too. A list that every gateway refuses never does.

import { mkdir, rm } from "node:fs/promises";
import { type PriceFile, written } from "./price-file";

const ROOT = new URL("../", import.meta.url).pathname;
const OUT = `${ROOT}out/prices/`;
const [last, accept] = Bun.argv.slice(2);
if (!last || (accept && accept !== "--accept")) throw new Error("usage: mise run prices:publish -- LAST [--accept]");

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

const old: PriceFile = await Bun.file(last).json();
if (!accept && old.fetched >= new Date().toISOString().slice(0, 10)) {
  console.log("There is a list from today already");
  process.exit();
}

await run("bun", `${ROOT}tools/prices.ts`, `${OUT}new.json`);
const fresh: PriceFile = await Bun.file(`${OUT}new.json`).json();
// Only the prices are compared: a list from today can be made again.
await Bun.write(`${OUT}last.json`, written({ ...old, fetched: "2000-01-01" }));
const doubted = await judged(`${OUT}new.json`);
const held = accept ? [] : doubted;
for (const line of held) {
  // `openai/gpt-5.5: input from $3 to $0.10 for a million tokens`
  const id = line.slice(0, line.indexOf(": "));
  const [list, model] = [id.slice(0, id.indexOf("/")), id.slice(id.indexOf("/") + 1)];
  const rows = fresh.lists[list]!;
  const itsOwn = (row: { model: string }) => row.model === model;
  rows.splice(rows.findIndex(itsOwn), rows.filter(itsOwn).length, ...old.lists[list]!.filter(itsOwn));
}
await Bun.write(`${OUT}prices.json`, written(fresh));
if (held.length > 0) {
  const still = await judged(`${OUT}prices.json`);
  if (still.length > 0) throw new Error(`not believed even with the old price: ${still.join("; ")}`);
  await Bun.write(`${OUT}held.txt`, `${held.join("\n")}\n`);
}
console.log(`${fresh.fetched}: ${Object.values(fresh.lists).flat().length} prices, ${held.length} held back`);

/** The prices that a gateway with the last list would not believe. */
async function judged(path: string): Promise<string[]> {
  return (await run(`${ROOT}out/ix-prices`, `${OUT}last.json`, path, `${ROOT}config/prices.override.json`)).split("\n").filter(Boolean);
}

async function run(...command: string[]): Promise<string> {
  const child = Bun.spawn(command, { stdout: "pipe", stderr: "inherit" });
  const said = await new Response(child.stdout).text();
  if ((await child.exited) !== 0) throw new Error(`${command[0]} ended with ${child.exitCode}`);
  return said;
}
