// A provider that writes slowly, a key for it, and clients that read whole answers while versions change.
import { networkInterfaces } from "node:os";

const secret = "sk-ix-0123456789abcdefghijklmnopqrstuvwxyzABCD";
const model = "slow-1";
/** Containers reach this computer by its address, not by 127.0.0.1. */
export const here = Object.values(networkInterfaces()).flat().find((a) => a!.family === "IPv4" && !a!.internal)!.address;

/** Each answer takes six seconds, longer than a gateway that leaves goes on taking connections. It begins after
 *  `first_ms`, as real ones do: Traefik 3.8.3 cuts an answer that begins before it has sent the whole request, one
 *  in ten straight to a provider. */
export function provider(first_ms = 50, port = 0) {
  const event = (type: string, more: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...more })}\n\n`;
  return Bun.serve({
    hostname: "0.0.0.0", port, idleTimeout: 0,
    fetch: async (request) => (await Bun.sleep(first_ms), new URL(request.url).pathname.startsWith("/v1/models")) ? Response.json({ data: [{ type: "model", id: model, display_name: model, created_at: "2026-12-24T00:00:00Z" }], has_more: false }) : new Response(async function* () {
      yield event("message_start", { message: { id: "msg_1", type: "message", role: "assistant", model, content: [], stop_reason: null, usage: { input_tokens: 5, output_tokens: 1 } } });
      yield event("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
      for (let i = 0; i < 20; i++) { await Bun.sleep(300); yield event("content_block_delta", { index: 0, delta: { type: "text_delta", text: "word " } }); }
      yield event("content_block_stop", { index: 0 });
      yield event("message_delta", { delta: { stop_reason: "end_turn" }, usage: { output_tokens: 20 } });
      yield event("message_stop", {});
    } as never, { headers: { "content-type": "text/event-stream" } }),
  });
}

/** For `sqlite3 /data/ix.db`: a person, a key and the provider at this address. */
export const people = (address: string) => `PRAGMA busy_timeout = 5000;
  INSERT INTO person(id, name, email, role, created_ms) VALUES ('alice', 'Alice', 'alice@example.com', 'owner', 1);
  INSERT INTO key(id, name, owner_kind, owner, enabled, created_ms) VALUES ('k1', 'Laptop', 1, 'alice', 1, 1);
  INSERT INTO device(id, key, kind, name, sha256, tail, created_ms) VALUES ('d1', 'k1', 0, 'MacBook', x'${new Bun.CryptoHasher("sha256").update(secret).digest("hex")}', 'ABCD', 1);
  INSERT INTO provider(id, name, kind, address, formats, billing, prices, enabled, position, created_ms) VALUES ('acme', 'Acme', 'anthropic', '${address}', '["messages"]', 0, 'anthropic', 1, 1, 1);
  INSERT INTO account(id, provider, name, tail, enabled, created_ms) VALUES ('a1', 'acme', 'Main', '', 1, 1);
  INSERT INTO provider_model(provider, model, seen_ms) VALUES ('acme', '${model}', 1);
  UPDATE meta SET value = value + 1 WHERE name = 'revision';`.replace(/\s+/g, " ");
export const journal = `SELECT count(*) FROM request WHERE model = '${model}' AND output > 0`;

/** "whole", or what came instead and how far it got. */
export async function ask(origin: string, host?: string): Promise<string> {
  const began = performance.now();
  let text = "";
  try {
    const answer = await fetch(`${origin}/v1/messages`, {
      method: "POST", signal: AbortSignal.timeout(120_000), tls: { rejectUnauthorized: false },
      headers: { "x-api-key": secret, "content-type": "application/json", "anthropic-version": "2023-06-01", ...(host ? { host } : {}) },
      body: JSON.stringify({ model, max_tokens: 100, stream: true, messages: [{ role: "user", content: "hi" }] }),
    });
    const words = new TextDecoder();
    for await (const piece of answer.body!) text += words.decode(piece, { stream: true });
    return text.includes("message_stop") ? "whole" : `${answer.status} ${text.slice(-160)}`;
  } catch (error) {
    return `cut after ${text.length} characters and ${Math.round(performance.now() - began)} ms, at ${new Date().toISOString()}: ${(error as { code?: string }).code ?? error}`;
  }
}

/** Twenty clients that ask again as soon as an answer ends. The result counts what they got. */
export function readers(origin: string, host?: string) {
  let going = true;
  const got: Record<string, number> = {};
  const all = Array.from({ length: 20 }, async () => { while (going) { const one = await ask(origin, host); got[one] = (got[one] ?? 0) + 1; } });
  return async () => { going = false; await Promise.all(all); return got; };
}

/** What a proxy has to get right besides the answers: the client's address in the journal, a cookie that browsers
 *  send over HTTPS only, a word that they come back over HTTPS only, and a sign-in. `run` runs a program where the gateway is. */
export async function whoAsks(origin: string, host: string | undefined, run: (...command: string[]) => Promise<string>) {
  const address = (await run("sqlite3", "/data/ix.db", `SELECT ip FROM request WHERE model = '${model}' ORDER BY seq DESC LIMIT 1`)).trim();
  const link = /https?:\S+/.exec(await run("ix", "login", "alice@example.com"))?.[0] ?? "";
  const page = new URL(link).origin;
  const call = (path: string, more: RequestInit & { headers?: Record<string, string> }) => fetch(`${origin}${path}`, {
    ...more, tls: { rejectUnauthorized: false }, headers: { ...more.headers, origin: page, "content-type": "application/json", ...(host ? { host } : {}) },
  } as RequestInit);
  const entered = await call("/api/session", { method: "POST", body: JSON.stringify({ code: link.split("/").at(-1) }) });
  const cookie = entered.headers.get("set-cookie") ?? "";
  const mine = await (await call("/api/session", { headers: { cookie: cookie.split(";")[0]! } })).text();
  const keepsHttps = entered.headers.get("strict-transport-security") === "max-age=31536000";
  return { address, page, status: entered.status, isGuarded: /; Secure/i.test(cookie), keepsHttps, knowsMe: mine.includes("alice@example.com") };
}

// In a container of its own.
if (import.meta.main) provider(50, 8080);
