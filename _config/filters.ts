// Tera's filters and tests, for the ones that Nunjucks doesn't have or that work differently.
import nunjucks from "nunjucks";
import { formatDate } from "./dates.ts";
import { slugify } from "./front-matter.ts";
import type Site from "@lumeland/core/site.ts";

type Args = Record<string, any>;
type Filter = (value: any, args: Args) => unknown;

const isMap = (value: unknown) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const get = (value: any, path: string) =>
  path.split(".").reduce((current, key) => current?.[key], value);

const escapes: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#x27;",
};
const escapeHtml = (value: unknown) => String(value).replace(/[&<>"']/g, (char) => escapes[char]);

function trim(value: string, pattern: string | undefined, start: boolean, end: boolean) {
  let text = String(value);
  if (!pattern) {
    if (start) text = text.trimStart();
    if (end) text = text.trimEnd();
    return text;
  }
  while (start && text.startsWith(pattern)) text = text.slice(pattern.length);
  while (end && text.endsWith(pattern)) text = text.slice(0, -pattern.length);
  return text;
}

function fileSize(bytes: number, binary = true) {
  const base = binary ? 1024 : 1000;
  const units = binary ? ["B", "KiB", "MiB", "GiB", "TiB"] : ["B", "kB", "MB", "GB", "TB"];
  let unit = 0;
  while (bytes >= base && unit < units.length - 1) {
    bytes /= base;
    unit++;
  }
  return `${Number(bytes.toFixed(2))} ${units[unit]}`;
}

/** These keep the output of `safe` */
const safeFilters: Record<string, Filter> = {
  trim: (value, { pat }) => trim(value, pat, true, true),
  trim_start: (value, { pat }) => trim(value, pat, true, false),
  trim_end: (value, { pat }) => trim(value, pat, false, true),
  replace: (value, { from, to }) => String(value).replaceAll(from, () => to),
  indent: (value, { width = 4, indentation = " ", first = false, blank = false }) =>
    String(value).split("\n").map((line, index) =>
      (index || first) && (line.trim() || blank) ? indentation.repeat(width) + line : line
    ).join("\n"),
};

const plainFilters: Record<string, Filter> = {
  // Text
  truncate: (value, { length, end = "…" }) => {
    const chars = [...String(value)];
    return chars.length > length ? chars.slice(0, length).join("") + end : String(value);
  },
  newlines_to_br: (value) => String(value).replace(/\r?\n/g, "<br>"),
  escape_html: escapeHtml,
  escape_xml: (value) => escapeHtml(value).replaceAll("&#x27;", "&apos;"),
  pluralize: (value, { singular = "", plural = "s" }) => value === 1 ? singular : plural,
  str: (value) => String(value),
  split: (value, { pat }) => String(value).split(pat),
  slugify: (value) => slugify(String(value)),
  spaceless: (value) => String(value).trim().replace(/>\s+</g, "><"),
  regex_replace: (value, { pattern, rep }) => String(value).replace(new RegExp(pattern, "g"), rep),
  urlencode: (value) => encodeURIComponent(value).replaceAll("%2F", "/"),
  urlencode_strict: (value) => encodeURIComponent(value),
  base64_encode: (value) => Buffer.from(String(value)).toString("base64"),
  base64_decode: (value) => Buffer.from(String(value), "base64").toString(),
  json_encode: (value, { pretty }) => JSON.stringify(value, null, pretty ? 2 : undefined),

  // Numbers and dates
  round: (value, { method = "round", precision = 0 }) =>
    Math[method as "round" | "ceil" | "floor"](value * 10 ** precision) / 10 ** precision,
  num_format: (value, { locale = "en" }) => Number(value).toLocaleString(locale),
  filesizeformat: (value, { binary }) => fileSize(value, binary),
  date: (value, args) => formatDate(value, args),

  // Arrays and maps
  nth: (value, { n }) => value[n] ?? null,
  first: (value) => value[0] ?? null,
  last: (value) => value.at(-1) ?? null,
  join: (value, { sep = "" }) => value.join(sep),
  sort: (value, { attribute }) =>
    [...value].sort((a, b) => {
      if (attribute) [a, b] = [get(a, attribute), get(b, attribute)];
      return a < b ? -1 : a > b ? 1 : 0;
    }),
  unique: (value) => [...new Set(value)],
  group_by: (value, { attribute }) => {
    const groups: Record<string, unknown[]> = {};
    for (const item of value) {
      const key = get(item, attribute);
      if (key !== undefined && key !== null) (groups[key] ??= []).push(item);
    }
    return groups;
  },
  keys: (value) => Object.keys(value),
  values: (value) => Object.values(value),
  pairs: (value) => Object.entries(value),
  get: (value, { key, default: fallback }) => value[key] ?? fallback,
  default: (value, { value: fallback, boolean }) =>
    (boolean ? value : value !== undefined) ? value : fallback,
};

export function filters(site: Site): Record<string, (...args: any[]) => unknown> {
  const all: Record<string, Filter> = {
    ...plainFilters,
    markdown: (value, { inline }) => {
      const html = site.formats.get(".md")!.engines![0].render(String(value), {}) as string;
      return inline ? html.trim().replace(/^<p>([\s\S]*)<\/p>$/, "$1") : html;
    },
  };

  for (const [name, fn] of Object.entries(safeFilters)) {
    all[name] = (value, args) => nunjucks.runtime.copySafeness(value, fn(value, args) as string);
  }

  // Nunjucks passes the named arguments in the last parameter
  return Object.fromEntries(
    Object.entries(all).map(([name, fn]) => [name, (value: any, args: Args = {}) => fn(value, args)]),
  );
}

/** Nunjucks has the rest: defined, undefined, odd, even, string, number, none, iterable… */
export const tests: Record<string, (value: any, args: Args) => boolean> = {
  array: (value) => Array.isArray(value),
  map: (value) => isMap(value),
  bool: (value) => typeof value === "boolean",
  integer: (value) => Number.isInteger(value),
  float: (value) => typeof value === "number" && !Number.isInteger(value),
  starting_with: (value, { pat }) => String(value).startsWith(pat),
  ending_with: (value, { pat }) => String(value).endsWith(pat),
  containing: (value, { pat }) => isMap(value) ? pat in value : value.includes(pat),
  matching: (value, { pat }) => new RegExp(pat).test(value),
  divisible_by: (value, { divisor }) => value % divisor === 0,
  before: (value, { other, inclusive }) =>
    inclusive ? new Date(value) <= new Date(other) : new Date(value) < new Date(other),
  after: (value, { other, inclusive }) =>
    inclusive ? new Date(value) >= new Date(other) : new Date(value) > new Date(other),
};
