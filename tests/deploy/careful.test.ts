// What must not happen to others: a test that deletes in somebody's cluster, a release of what nobody has checked. Tried
// with programs that only write down what they are asked, so it needs neither Docker nor a cluster.
import { afterAll, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dir, "../..");
const made: string[] = [];
afterAll(() => { for (const folder of made) rmSync(folder, { recursive: true, force: true }); });

/** A folder with programs that each note how they were called and then do what is said here. */
function played(programs: Record<string, string>) {
  const folder = mkdtempSync(join(tmpdir(), "ix-careful-")), log = join(folder, "log");
  made.push(folder);
  mkdirSync(join(folder, "bin"));
  writeFileSync(log, "");
  for (const [name, does] of Object.entries(programs)) writeFileSync(join(folder, "bin", name), `#!/bin/sh\necho "${name} $*" >>"${log}"\n${does}\n`, { mode: 0o755 });
  const run = async (command: string[], cwd: string, env: Record<string, string> = {}) => {
    const child = Bun.spawn(command, { cwd, stdout: "pipe", stderr: "pipe", env: { PATH: `${join(folder, "bin")}:${process.env.PATH}`, HOME: folder, ...env } });
    const said = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
    return { status: await child.exited, said: said.join(""), asked: readFileSync(log, "utf8").split("\n").filter(Boolean) };
  };
  return { folder, run };
}

/** The Helm test up to its installation, in a cluster where only making the namespace works, or not even that. */
const installs = (kubectl: string, env = {}) => played({ kubectl, helm: "exit 1" }).run([process.execPath, "test", "./tests/deploy/helm.test.ts", "-t", "it installs"], root, env);

test("the Helm test asks no cluster that nobody has named", async () => {
  const { status, said, asked } = await installs("exit 0");
  expect([status, asked]).toEqual([1, []]);
  expect(said).toContain("IX_KUBE_CONTEXT");
});

test("it installs nothing and deletes nothing where its namespace exists already", async () => {
  const { status, asked } = await installs("exit 1", { IX_KUBE_CONTEXT: "spare" });
  expect([status, asked]).toEqual([1, ["kubectl --context spare create namespace ix-test"]]);
});

test("it takes away what it has made, in the cluster that was named", async () => {
  const { asked } = await installs("exit 0", { IX_KUBE_CONTEXT: "spare" });
  expect(asked.at(-1)).toBe("kubectl --context spare delete namespace ix-test --timeout=60s");
  expect(asked.filter((line) => !/^(kubectl --context|helm --kube-context) spare /.test(line))).toEqual([]);
});

// The first is what an editor does, the second another agent.
test.each(["echo later >>README.md", "git commit --quiet --allow-empty --message later"])("a release stops when the folder has changed during the checks: %s", async (meanwhile) => {
  const nothing = "exit 0", { folder, run } = played({ crane: nothing, helm: nothing, zig: nothing, "llvm-objcopy": nothing, "llvm-strip": nothing, mise: `[ "$*" != "run check-all" ] || { ${meanwhile}; }` });
  const repo = join(folder, "repo");
  cpSync(join(root, "ops"), join(repo, "ops"), { recursive: true });
  writeFileSync(join(repo, "README.md"), "checked\n");
  writeFileSync(join(repo, ".gitignore"), "/out/\n");
  const who = { GIT_AUTHOR_NAME: "Alice", GIT_AUTHOR_EMAIL: "alice@example.com", GIT_COMMITTER_NAME: "Alice", GIT_COMMITTER_EMAIL: "alice@example.com" };
  expect(await run(["sh", "-c", "git init --quiet && git add . && git commit --quiet --message checked"], repo, who)).toMatchObject({ status: 0 });
  const { status, said, asked } = await run([process.execPath, "ops/release", "1.2.3"], repo, who);
  expect(asked).toContain("mise run check-all");
  expect([status, said]).toEqual([1, expect.stringContaining("This folder has changed during the checks")]);
  expect(existsSync(join(repo, "out"))).toBe(false);
});
