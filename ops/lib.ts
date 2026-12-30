// What the commands in ops/ share.
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { join } from "node:path";

export const repo = join(import.meta.dir, "..");
/** Everything built or downloaded. Not in Git. */
export const out = join(repo, "out");

/** The platforms of a release, by Docker's names. */
export const platforms = {
  amd64: { triple: "x86_64-unknown-linux-musl", debian: "amd64", gnu: "x86_64-linux-gnu", musl: "x86_64-linux-musl" },
  arm64: { triple: "aarch64-unknown-linux-musl", debian: "arm64", gnu: "aarch64-linux-gnu", musl: "aarch64-linux-musl" },
} as const;
export type Platform = keyof typeof platforms;
export const everyPlatform = Object.keys(platforms) as Platform[];

export function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const started = Date.now();
/** Prints a line with the time since the command began. */
export const say = (line: string) => console.log(`${((Date.now() - started) / 1000).toFixed(1).padStart(6)} s  ${line}`);

/** Runs a command and returns what it printed. Its errors go to the terminal, and end this command too. */
export async function run(command: string[], options: { cwd?: string; stdin?: Uint8Array; show?: boolean; env?: Record<string, string> } = {}) {
  const child = Bun.spawn(command, {
    cwd: options.cwd ?? repo, stdin: options.stdin ?? "ignore", stdout: options.show ? "inherit" : "pipe", stderr: "inherit",
    env: { ...process.env, ...options.env },
  });
  const printed = options.show ? new Uint8Array() : await new Response(child.stdout as ReadableStream).bytes();
  if (await child.exited) fail(`failed: ${command.slice(0, 3).join(" ")} …`);
  return printed;
}
export const text = async (...args: Parameters<typeof run>) => new TextDecoder().decode(await run(...args)).trim();

/** A folder that is made once: `make` fills it, and it appears only when it is whole. */
export async function once(name: string, make: (folder: string) => Promise<void>): Promise<string> {
  const ready = join(out, "parts", name);
  if (existsSync(ready)) return ready;
  mkdirSync(join(out, "parts"), { recursive: true });
  const work = await mkdtemp(`${ready}-`);
  try {
    await make(work);
    renameSync(work, ready);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  say(`made ${name}`);
  return ready;
}

/** Copies a folder, links as the files they lead to. */
export const copyFolder = (from: string, to: string) => run(["cp", "-RL", from, to]);

/** Downloads a file whose content is known in advance. */
export async function download(url: string, sha256: string, to: string) {
  const response = await fetch(url);
  if (!response.ok) fail(`${url} answered ${response.status}`);
  const file = await response.bytes();
  const actual = new Bun.CryptoHasher("sha256").update(file).digest("hex");
  if (actual !== sha256) fail(`${url} has the hash ${actual}, expected ${sha256}`);
  await Bun.write(to, file);
}

/** A tool of LLVM. Homebrew keeps it out of PATH. */
export function llvm(tool: string): string {
  const found = Bun.which(tool);
  if (found) return found;
  const brew = "/opt/homebrew/opt";
  for (const name of existsSync(brew) ? readdirSync(brew).filter((n) => /^llvm(@\d+)?$/.test(n)) : []) {
    const path = join(brew, name, "bin", tool);
    if (existsSync(path)) return path;
  }
  fail(`${tool} is missing. ${process.platform === "darwin" ? "Run: brew install llvm lld" : "It comes with the package llvm"}`);
}
