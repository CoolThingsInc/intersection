// Builds config/prices.json from models.dev: `mise run prices`. Then look at the diff and commit it. The list that gateways
// fetch every day is made with it too, by `tools/publish-prices.ts`, which names another file.
//
// models.dev gives a price as a base with overrides and multipliers under conditions. The gateway picks from
// flat rows and evaluates nothing, so here every combination of conditions becomes a row of its own.
// Stops at whatever it does not understand: a condition left out in silence is money counted wrong.

import { factsOf, type Known } from "./facts";
import { written } from "./price-file";

const SOURCE = "https://models.dev/experimental/v2.0/providers";
const INDEX = "https://models.dev/experimental/v2.0/index.json";
const CONFIG = new URL("../config/", import.meta.url).pathname;

/** Those who make models and have a list of their own at models.dev. */
const MAKERS = ["anthropic", "openai", "google", "mistral", "deepseek", "xai", "moonshotai", "minimax", "zai", "alibaba", "cohere", "perplexity", "xiaomi", "stepfun-ai", "meta"];
/** Who can be behind a provider. `prices` of a provider names one of these. */
const LISTS = [
  ...MAKERS,
  // Those who run the models of others.
  "azure", "amazon-bedrock", "google-vertex", "groq", "cerebras", "togetherai", "fireworks-ai", "deepinfra", "nebius", "novita-ai", "siliconflow", "sambanova", "baseten",
  // Those who resell.
  "openrouter", "vercel", "opencode", "opencode-go", "huggingface",
];
/** What the formats of the gateway are called there. */
const PROTOCOLS = ["messages", "responses", "chat-completions", "embeddings", "images", "speech", "transcriptions", "rerank", "generate-content", "embed-content"];
/** The rest is priced by the second of film or by the page, and does not pass through the gateway. */
const TYPES = ["chat", "embedding", "image", "speech", "transcription", "reranking"];
/** Models that do nothing but listen or read aloud. Of the others the gateway does not count sound apart. */
const SOUND = ["speech", "transcription"];
/** Groq bills at least so many seconds: https://console.groq.com/docs/speech-to-text */
const LEAST_S: Record<string, number> = { groq: 10 };

/** USD per million tokens to picodollars per token. */
const PER_TOKEN = 6;
/** USD per minute to picodollars per minute. */
const PER_MINUTE = 12;
/** USD per thousand searches to picodollars per search. */
const PER_SEARCH = 9;

/** An exact decimal, `digits / 10 ** places`. A float would turn 0.1 * 3 into money nobody asked for. */
class Decimal {
  constructor(readonly digits: bigint, readonly places: number) {}

  static of(n: number): Decimal {
    const [mantissa = "", exponent = "0"] = String(n).split("e");
    const [whole = "", fraction = ""] = mantissa.split(".");
    const places = fraction.length - Number(exponent);
    const digits = BigInt(whole + fraction);
    return places >= 0 ? new Decimal(digits, places) : new Decimal(digits * 10n ** BigInt(-places), 0);
  }

  times(n: number): Decimal {
    const by = Decimal.of(n);
    return new Decimal(this.digits * by.digits, this.places + by.places);
  }

  /** Whole picodollars. Vendors' prices are whole already. A few resellers have fractions, and those must not matter. */
  whole(shift: number): number {
    const value = this.digits * 10n ** BigInt(shift);
    const one = 10n ** BigInt(this.places);
    const rounded = (value + one / 2n) / one;
    const off = value - rounded * one;
    if ((off < 0n ? -off : off) * 1000n > value) throw new Error(`${Number(value) / Number(one)} picodollars cannot be rounded without changing the price`);
    return Number(rounded);
  }
}

type Value = string | number | boolean;
interface Test { equals?: Value; in?: Value[]; gt?: Value; gte?: Value; lt?: Value; lte?: Value }
interface When {
  all?: When[]; any?: When[]; not?: When;
  context?: Test; service_tier?: Test; region?: Test; date?: Test; batch?: Test;
  [other: string]: unknown;
}
const KNOWN = ["all", "any", "not", "context", "service_tier", "region", "date", "batch"];
/** The hour, the kind of picture and the depth of a search change some prices, but the gateway sees none of them. Such a price is marked as approximate. */
const UNSEEN = ["utc_days", "utc_hours", "holiday", "resolution", "quality", "megapixels", "style", "search_context_size"];

interface Numbers { [name: string]: number | Numbers }
interface Side { unit?: string; overrides?: { when: When; [name: string]: unknown }[]; [name: string]: unknown }
interface Model extends Known {
  capabilities: Known["capabilities"] & { service_tiers?: string[] };
  cost?: {
    text?: Record<string, Side>; image?: Record<string, Side>; web_search?: Side;
    audio?: Record<string, Side>; video?: unknown;
    multipliers?: { when: When; factor: number | Numbers }[];
  };
}

interface Prices { [name: string]: Decimal | Prices }
/** Every price in models.dev has one of these names, or that of a cache lifetime such as `5m`. */
const NAMES = ["text", "image", "audio", "video", "web_search", "input", "output", "price", "reasoning", "cache", "read", "write", "explicit", "storage", "minute", "letter"];

/** An override changes prices, a multiplier scales them. */
interface Rule { when: When; change?: Prices; factor?: number | Numbers }
interface Case { context: number; service_tier: string; region: string; date: string }
/** Where a price can change: at which prompt size, on which day, in which zone and tier. */
interface Edges { sizes: Set<number>; days: Set<string>; zones: Set<string>; tiers: Set<string> }

interface Cost {
  in?: number; read?: number; short?: number; long?: number; out?: number;
  image_in?: number; image_out?: number; search?: number;
  audio_in?: number; audio_out?: number; minute?: number; least_s?: number; char?: number; approx?: true;
}
interface Row extends Cost { model: string; tier?: string; zone?: string; from?: string; over?: number }

const own: { lists: Record<string, Row[]>; aliases: { list: string; name: string }[] } = await Bun.file(`${CONFIG}prices.override.json`).json();
const today = new Date().toISOString().slice(0, 10);

const lists: Record<string, Row[]> = {};
const shards: Record<string, Model[]> = {};
for (const list of LISTS) {
  const answer = await fetch(`${SOURCE}/${list}.json`);
  if (!answer.ok) throw new Error(`${answer.url}: HTTP ${answer.status}`);
  // Not checked as a whole: `rowsOf` stops at whatever it does not know in the parts that carry prices.
  const shard = (await answer.json()) as { models: Record<string, Model> };
  const rows: Row[] = [];
  // Vertex AI calls the only version of a model `@default` and takes it without that.
  const models = Object.values(shard.models).map((m) => ({ ...m, id: m.id.replace(/@default$/, "") })).sort((a, b) => (a.id < b.id ? -1 : 1));
  shards[list] = models;
  for (const model of models) {
    if (!TYPES.includes(model.type) || !PROTOCOLS.some((p) => p in model.api)) continue;
    try {
      rows.push(...rowsOf(model, list));
    } catch (error) {
      throw new Error(`${list}/${model.id}`, { cause: error });
    }
  }
  if (rows.length === 0) throw new Error(`${list}: no model with a price`);
  lists[list] = rows;
  console.log(`${list}: ${new Set(rows.map((row) => row.model)).size} models, ${rows.length} rows`);
}

// The gateway lays our own rows over these when it starts. Here we only say which of them have served their time.
for (const [list, rows] of Object.entries(own.lists)) {
  for (const { model } of rows) {
    if (lists[list]?.some((row) => row.model === model)) console.warn(`models.dev has ${list}/${model} too: is our own row still needed?`);
  }
}
for (const { list, name } of own.aliases) {
  if (lists[list]?.some((row) => row.model === name)) console.warn(`models.dev has ${list}/${name} now: the alias is not used any more`);
}

const { makers, models, offers } = factsOf(shards, MAKERS);
const index = await fetch(INDEX);
if (!index.ok) throw new Error(`${index.url}: HTTP ${index.status}`);
const everybody = Object.keys(((await index.json()) as { providers: Record<string, unknown> }).providers).sort();
if (!LISTS.every((list) => everybody.includes(list))) throw new Error(`${INDEX} does not name all of our lists`);
const file = { source: SOURCE, fetched: today, providers: everybody.join(" "), makers, lists, models, offers };
await Bun.write(Bun.argv[2] ?? `${CONFIG}prices.json`, written(file));

function rowsOf(model: Model, list: string): Row[] {
  // Film has prices of its own. The gateway does not count it apart, nor the sound of a model that also writes.
  const { multipliers = [], audio = {}, video, text = {}, image = {}, web_search, ...unknown } = model.cost ?? {};
  for (const name of Object.keys(unknown)) throw new Error(`unknown price "${name}"`);

  let base: Prices = {};
  const rules: Rule[] = [];
  const read = (side: Side, wrap: (prices: Prices) => Prices) => {
    const { unit = "token", overrides = [], ...prices } = side;
    if (unit !== "token") return;
    base = merged(base, wrap(exact(prices)));
    for (const { when, ...change } of overrides) rules.push({ when, change: wrap(exact(change)) });
  };
  /** What is not counted in tokens. */
  const other = (side: Side, unit: string, wrap: (price: Decimal) => Prices) => {
    if (side.unit !== unit) return;
    // Nobody opens a WebSocket through the gateway to have something written down.
    if (side.overrides?.some(({ when }) => Object.keys(when).join() !== "websocket") || typeof side.price !== "number") throw new Error(`a price by the ${unit} that is no plain number`);
    base = merged(base, wrap(Decimal.of(side.price)));
  };
  for (const [side, prices] of Object.entries(text)) {
    read(prices, (p) => ({ text: { [side]: p } }));
    if (side === "input") other(prices, "character", (letter) => ({ text: { letter } }));
  }
  if (SOUND.includes(model.type)) for (const [side, prices] of Object.entries(audio)) {
    read(prices, (p) => ({ audio: { [side]: p } }));
    if (side !== "input") continue;
    const minutely = prices.unit === "second" ? 60 : 1;
    // The dearest of all costs a few cents. A dollar is a slip of whoever wrote it down.
    if (["minute", "second"].includes(prices.unit ?? "token") && Number(prices.price) * minutely >= 1) console.warn(`${list}/${model.id}: ${Number(prices.price) * minutely} dollars a minute, left out`);
    else other(prices, prices.unit === "second" ? "second" : "minute", (price) => ({ audio: { minute: price.times(minutely) } }));
  }
  for (const [side, prices] of Object.entries(image)) read(prices, (p) => ({ image: { [side]: p } }));
  // Priced by the image or not at all: nothing to multiply tokens by.
  const kinds = ["embedding", "reranking"].includes(model.type) ? ["input"] : ["output"];
  const sound = SOUND.includes(model.type) && ["minute", "input", "output"].some((name) => find(base, "audio", name));
  if (!sound && !find(base, "text", "letter") && !kinds.some((side) => find(base, "text", side) ?? find(base, "image", side))) return [];
  if (web_search) read(web_search, (p) => ({ web_search: p }));
  rules.push(...multipliers);

  const edges: Edges = { sizes: new Set([0]), days: new Set([today]), zones: new Set([""]), tiers: new Set(["standard", ...(model.capabilities.service_tiers ?? [])]) };
  for (const { when } of rules) collect(when, edges);

  const rows: Row[] = [];
  for (const tier of edges.tiers) {
    let anywhere = "";
    for (const zone of edges.zones) {
      const costly: Row[] = [];
      let last = "";
      for (const day of [...edges.days].filter((d) => d >= today).sort()) {
        const costs = [...edges.sizes].sort((a, b) => a - b).map((over) => {
          const cost = costOf(base, rules, { context: over + 1, service_tier: tier, region: zone || "global", date: day });
          // Google has no counter for cache writes, so once they cost money the sum is only close.
          if ((list === "google" || (list === "google-vertex" && !model.id.startsWith("claude-"))) && cost.short !== undefined) cost.approx = true;
          if (cost.minute !== undefined && LEAST_S[list]) cost.least_s = LEAST_S[list];
          return { ...(over > 0 && { over }), ...cost };
        });
        // Rows that repeat the one before them change nothing.
        const kept = costs.filter((cost, i) => i === 0 || JSON.stringify({ ...cost, over: 0 }) !== JSON.stringify({ ...costs[i - 1], over: 0 }));
        if (JSON.stringify(kept) === last) continue;
        last = JSON.stringify(kept);
        for (const cost of kept) costly.push({ model: model.id, ...(tier !== "standard" && { tier }), ...(day !== today && { from: day }), ...cost });
      }
      // The gateway knows that a zone without rows costs the same as everywhere.
      if (zone === "") anywhere = JSON.stringify(costly);
      else if (JSON.stringify(costly) === anywhere) continue;
      rows.push(...costly.map(({ model, ...rest }) => ({ model, ...(zone && { zone }), ...rest })));
    }
  }
  return rows;
}

/** Applies the rules as models.dev says: overrides in order, field by field, then every multiplier. */
function costOf(base: Prices, rules: Rule[], asked: Case): Cost {
  let prices = base;
  let approx = false;
  const cost: Cost = {};
  for (const { when, change, factor } of rules) {
    const verdict = holds(when, asked);
    if (verdict === undefined) approx = true;
    if (!verdict) continue;
    if (change) prices = merged(prices, change);
    if (factor !== undefined) prices = scaled(prices, factor);
  }
  const set = (name: Exclude<keyof Cost, "approx">, price: Decimal | Prices | undefined, shift = PER_TOKEN) => {
    if (price instanceof Decimal) cost[name] = price.whole(shift);
    else if (price) throw new Error(`"${name}" has parts: ${Object.keys(price)}`);
  };
  // A cache that the client asked for can have prices of its own. Its writes are the only ones that cost
  // anything, but answers do not say which of the two was read.
  const read = find(prices, "text", "input", "cache", "read");
  const explicit = find(prices, "text", "input", "cache", "explicit", "read");
  const write = find(prices, "text", "input", "cache", "write") ?? find(prices, "text", "input", "cache", "explicit", "write");
  const output = find(prices, "text", "output", "price");
  const reasoning = find(prices, "text", "output", "reasoning");
  set("in", find(prices, "text", "input", "price"));
  set("read", read ?? explicit);
  if (write instanceof Decimal) set("short", write);
  else for (const [lifetime, price] of Object.entries(write ?? {})) {
    if (!["5m", "30m", "1h", "12h"].includes(lifetime)) throw new Error(`unknown cache lifetime "${lifetime}"`);
    set(lifetime.endsWith("m") ? "short" : "long", price);
  }
  set("out", output);
  set("image_in", find(prices, "image", "input", "price"));
  set("image_out", find(prices, "image", "output", "price"));
  set("search", find(prices, "web_search", "price"), PER_SEARCH);
  set("audio_in", find(prices, "audio", "input", "price"));
  set("audio_out", find(prices, "audio", "output", "price"));
  set("minute", find(prices, "audio", "minute"), PER_MINUTE);
  set("char", find(prices, "text", "letter"));
  if (explicit instanceof Decimal && explicit.whole(PER_TOKEN) !== cost.read) approx = true;
  // Thoughts at a price of their own: we bill them as output.
  if (reasoning instanceof Decimal && reasoning.whole(PER_TOKEN) !== cost.out) approx = true;
  if (approx) cost.approx = true;
  return cost;
}

/** Whether the conditions hold. `undefined`: that depends on something the gateway does not see. */
function holds(when: When, asked: Case): boolean | undefined {
  const verdicts: (boolean | undefined)[] = [];
  for (const name of Object.keys(when)) {
    if (UNSEEN.includes(name)) verdicts.push(undefined);
    else if (!KNOWN.includes(name)) throw new Error(`unknown condition "${name}"`);
  }
  if (when.all) verdicts.push(both(when.all.map((w) => holds(w, asked))));
  if (when.any) verdicts.push(not(both(when.any.map((w) => not(holds(w, asked))))));
  if (when.not) verdicts.push(not(holds(when.not, asked)));
  // A batch job is not a request to a model.
  if (when.batch) verdicts.push(compare(false, when.batch));
  for (const name of ["context", "service_tier", "region", "date"] as const) {
    const test = when[name];
    if (test) verdicts.push(compare(asked[name], test));
  }
  return both(verdicts);
}

function both(verdicts: (boolean | undefined)[]): boolean | undefined {
  return verdicts.includes(false) ? false : verdicts.includes(undefined) ? undefined : true;
}

function not(verdict: boolean | undefined): boolean | undefined {
  return verdict === undefined ? undefined : !verdict;
}

function compare(value: Value, test: Test): boolean {
  const [operator, ...more] = Object.keys(test);
  if (more.length > 0) throw new Error(`two operators in one condition: ${JSON.stringify(test)}`);
  if (test.equals !== undefined) return value === test.equals;
  if (test.in !== undefined) return test.in.includes(value);
  if (test.gt !== undefined) return value > test.gt;
  if (test.gte !== undefined) return value >= test.gte;
  if (test.lt !== undefined) return value < test.lt;
  if (test.lte !== undefined) return value <= test.lte;
  throw new Error(`unknown operator "${operator}"`);
}

function collect(when: When, edges: Edges) {
  for (const inner of [...(when.all ?? []), ...(when.any ?? []), ...(when.not ? [when.not] : [])]) collect(inner, edges);
  for (const tier of when.service_tier?.in ?? [when.service_tier?.equals]) if (typeof tier === "string") edges.tiers.add(tier);
  // Who names the global zone means all the others: "*".
  for (const zone of when.region?.in ?? [when.region?.equals]) if (typeof zone === "string") edges.zones.add(zone === "global" ? "*" : zone);
  if (when.context) {
    const last = when.context.gt ?? when.context.lte;
    const first = when.context.gte ?? when.context.lt;
    if (typeof last === "number") edges.sizes.add(last);
    else if (typeof first === "number") edges.sizes.add(first - 1);
    else throw new Error(`a prompt size that is not a limit: ${JSON.stringify(when.context)}`);
  }
  if (when.date) {
    const first = when.date.gte ?? when.date.lt;
    if (typeof first !== "string" || !/^\d{4}-\d\d-\d\d$/.test(first)) throw new Error(`a day that begins nothing: ${JSON.stringify(when.date)}`);
    edges.days.add(first);
  }
}

function exact(numbers: { [name: string]: unknown }): Prices {
  const prices: Prices = {};
  for (const [name, value] of Object.entries(numbers)) {
    if (!NAMES.includes(name) && !/^\d+[mh]$/.test(name)) throw new Error(`unknown price "${name}"`);
    if (typeof value === "number") prices[name] = Decimal.of(value);
    else if (value && typeof value === "object") prices[name] = exact({ ...value });
    else throw new Error(`"${name}" is not a price: ${value}`);
  }
  return prices;
}

/** `prices` with those that `change` names replaced. */
function merged(prices: Prices, change: Prices): Prices {
  const out = { ...prices };
  for (const [name, value] of Object.entries(change)) {
    const old = out[name];
    out[name] = old && !(old instanceof Decimal) && !(value instanceof Decimal) ? merged(old, value) : value;
  }
  return out;
}

/** Multiplies every price by a number, or only those that `factor` names. */
function scaled(prices: Prices, factor: number | Numbers): Prices {
  if (typeof factor !== "number") {
    for (const name of Object.keys(factor)) if (!NAMES.includes(name) && !/^\d+[mh]$/.test(name)) throw new Error(`a factor for an unknown price "${name}"`);
  }
  const out: Prices = {};
  for (const [name, value] of Object.entries(prices)) {
    const by = typeof factor === "number" ? factor : (factor[name] ?? 1);
    if (!(value instanceof Decimal)) out[name] = scaled(value, by);
    else if (typeof by === "number") out[name] = value.times(by);
    else throw new Error(`a factor for the parts of "${name}", which has none`);
  }
  return out;
}

function find(prices: Prices, ...path: string[]): Decimal | Prices | undefined {
  let node: Decimal | Prices | undefined = prices;
  for (const name of path) node = node instanceof Decimal ? undefined : node?.[name];
  return node;
}
