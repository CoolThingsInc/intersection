// What models.dev says about models besides their price: who made one, in which formats a provider serves it and which
// of them it recommends, how much fits, what it reads and makes. The gateway decides by these facts how a program
// asks for a model, and never by the beginning of a name. `tools/prices.ts` writes them into config/prices.json.

/** Our words for the formats there. Where the recommended one is none of ours, the first of these that it has comes first. */
const FORMATS: Record<string, string> = {
  "generate-content": "gemini", "embed-content": "gemini",
  messages: "messages", responses: "responses", "chat-completions": "chat", embeddings: "embeddings", images: "images",
  speech: "speech", transcriptions: "transcriptions", rerank: "rerank",
};
const SENSES = ["text", "image", "pdf", "audio", "video", "embedding"];
const LEVELS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];

export interface Known {
  id: string;
  /** Who made it and what he calls it, `anthropic/claude-opus-5-6`. Most have one. */
  canonical_id?: string;
  /** `chat`, `embedding`, `image`, `speech`, `transcription`, … */
  type: string;
  api: Record<string, unknown>;
  recommended_api: string;
  modalities: { input: string[]; output: string[] };
  limit: { context?: number; output?: number };
  capabilities: { tools?: { supported?: boolean }; reasoning?: { supported?: boolean; effort?: string[] } };
  /** The line it belongs to, `claude-opus`. */
  family?: string;
  /** `2026-12-21`, or only `2026-12`. */
  release_date?: string;
}

/** Words stand in one string, divided by spaces. */
interface Facts { context?: number; output?: number; reads?: string; makes?: string; reasons?: boolean; effort?: string; tools?: boolean }
/** The model itself, whoever serves it. */
interface Model extends Facts { family?: string; released?: string }
/** A model at one provider. `is`: which one, unless it has the same name here. Facts only where they differ from that one. */
interface Offer extends Facts { model: string; is?: string; speaks: string }
/** `maker`: the list is of whoever makes these models, and `is` begins with this word unless it says otherwise. */
interface Offers { maker?: string; models: Offer[] }

interface Catalogue {
  /** Other words for the same maker: `qwen` is `alibaba`. */
  makers: Record<string, string>;
  models: Record<string, Model>;
  offers: Record<string, Offers>;
}

/** `shards`: the models of every provider, those who make models first. `makers` are the names of these. */
export function factsOf(shards: Record<string, Known[]>, makers: string[]): Catalogue {
  const homes: Record<string, string> = {};
  for (const list of makers) homes[list] = makerBehind(list, shards[list] ?? []);
  const spelled = spellings(shards);
  const whose = new Map<string, string | undefined>();
  for (const known of Object.values(shards).flat()) {
    const [maker, name] = split(known.canonical_id ?? "");
    // The same name from two makers tells nothing.
    if (maker) whose.set(name, whose.has(name) && whose.get(name) !== maker ? undefined : maker);
  }

  const models: Record<string, Model> = {};
  const offers: Record<string, Offers> = {};
  for (const [list, all] of Object.entries(shards)) {
    const home = homes[list];
    const rows: Offer[] = [];
    for (const known of all) {
      const [prefix, name] = split(known.id);
      const maker = split(known.canonical_id ?? "")[0] || spelled.get(prefix) || whose.get(name) || home;
      const is = maker && `${maker}/${known.canonical_id ? split(known.canonical_id)[1] : name}`;
      const facts = factsAbout(known, `${list}/${known.id}`);
      if (is) models[is] ??= { ...facts, ...(known.family && { family: known.family }), ...(known.release_date && { released: known.release_date }) };
      const same = is === (home ? `${home}/${known.id}` : known.id);
      rows.push({ model: known.id, ...(is && !same && { is }), speaks: speaks(known), ...without(facts, is ? (models[is] ?? {}) : {}) });
    }
    offers[list] = { ...(home && { maker: home }), models: rows };
  }
  // A list has the name of its provider, which some use for the maker too.
  for (const [list, maker] of Object.entries(homes)) spelled.set(list, maker);
  const others = [...spelled].filter(([word, maker]) => word !== maker).sort(([a], [b]) => (a < b ? -1 : 1));
  return { makers: Object.fromEntries(others), models, offers };
}

/** `Zai-Org/GLM-5.3` is `zai-org` and `glm-5-3`: dots and capitals differ from provider to provider. */
function split(id: string): [prefix: string, name: string] {
  const parts = id.toLowerCase().split("/");
  return [parts.length > 1 ? (parts[0] ?? "") : "", (parts.at(-1) ?? "").replaceAll(".", "-")];
}

/** The maker of most models in a list of his own. Some makers run a few models of others too. */
function makerBehind(list: string, all: Known[]): string {
  const counts = new Map<string, number>();
  for (const { canonical_id } of all) {
    const [maker] = split(canonical_id ?? "");
    if (maker) counts.set(maker, (counts.get(maker) ?? 0) + 1);
  }
  const [first] = [...counts].sort((a, b) => b[1] - a[1]);
  const sum = [...counts.values()].reduce((a, b) => a + b, 0);
  if (!first || first[1] * 2 <= sum) throw new Error(`${list}: most of its models are not of one maker`);
  return first[0];
}

/** What stands before the slash at a provider, and whom it means. Only where all its models agree. */
function spellings(shards: Record<string, Known[]>): Map<string, string> {
  const seen = new Map<string, Set<string>>();
  for (const { id, canonical_id } of Object.values(shards).flat()) {
    const [prefix] = split(id);
    const [maker] = split(canonical_id ?? "");
    if (prefix && maker) seen.set(prefix, (seen.get(prefix) ?? new Set()).add(maker));
  }
  return new Map([...seen].flatMap(([prefix, all]) => (all.size === 1 ? [[prefix, [...all][0] as string]] : [])));
}

function speaks(known: Known): string {
  const ours = Object.keys(FORMATS).filter((name) => name in known.api);
  const first = known.recommended_api in FORMATS ? [known.recommended_api] : [];
  return [...new Set([...first, ...ours].map((name) => FORMATS[name]))].join(" ");
}

function factsAbout(known: Known, place: string): Facts {
  const { context, output } = known.limit;
  const { reasoning, tools } = known.capabilities;
  const effort = reasoning?.effort ?? [];
  const strange = effort.filter((level) => !LEVELS.includes(level));
  if (strange.length > 0) console.warn(`${place}: unknown levels of reasoning, left out: ${strange.join(", ")}`);
  return {
    // Zero stands for "does not apply" there.
    ...(context && { context }),
    ...(output && { output }),
    reads: senses(known.modalities.input),
    makes: makes(known),
    ...(reasoning?.supported !== undefined && { reasons: reasoning.supported }),
    effort: LEVELS.filter((level) => effort.includes(level)).join(" "),
    ...(tools?.supported !== undefined && { tools: tools.supported }),
  };
}

/** What one can ask it for. The words of a transcriber are somebody else's, and those of an embedding are numbers. */
function makes({ type, modalities }: Known): string {
  if (type === "embedding") return "embedding";
  const all = senses(modalities.output);
  return type === "chat" || type === "image" ? all : all.split(" ").filter((sense) => sense !== "text").join(" ");
}

/** `image/png` and `image/webp` are both a picture. What does not pass through the gateway is left out. */
function senses(types: string[]): string {
  const all = types.map((type) => (type === "application/pdf" ? "pdf" : type.split("/")[0]));
  return SENSES.filter((sense) => all.includes(sense)).join(" ");
}

function without(facts: Facts, base: Facts): Facts {
  return Object.fromEntries(Object.entries(facts).filter(([name, value]) => value !== base[name as keyof Facts]));
}
