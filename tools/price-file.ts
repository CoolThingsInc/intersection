// How prices.json is written: a row to a line, so that a diff shows what has changed.

export interface PriceFile<Row = { model: string }> {
  source: string;
  /** The day it is from, `2026-12-24`. */
  fetched: string;
  providers: string;
  makers: Record<string, string>;
  /** What models cost, by the name of the list. */
  lists: Record<string, Row[]>;
  models: Record<string, object>;
  offers: Record<string, { maker?: string; models: object[] }>;
}

export function written({ source, fetched, providers, makers, lists, models, offers }: PriceFile): string {
  const lines = (rows: object[]) => `[\n${rows.map((row) => `      ${JSON.stringify(row)}`).join(",\n")}\n    ]`;
  const members = (all: string[]) => `{\n${all.join(",\n")}\n  }`;
  const text = {
    source: JSON.stringify(source),
    fetched: JSON.stringify(fetched),
    providers: JSON.stringify(providers),
    makers: JSON.stringify(makers),
    lists: members(Object.entries(lists).map(([list, rows]) => `    "${list}": ${lines(rows)}`)),
    models: members(Object.entries(models).map(([id, facts]) => `    ${JSON.stringify(id)}: ${JSON.stringify(facts)}`)),
    offers: members(Object.entries(offers).map(([list, { maker, models }]) => `    "${list}": {${maker ? `"maker": "${maker}", ` : ""}"models": ${lines(models)}}`)),
  };
  return `${members(Object.entries(text).map(([name, value]) => `  "${name}": ${value}`)).replace(/ {2}\}$/, "}")}\n`;
}
