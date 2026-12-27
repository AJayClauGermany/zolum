// Translates Zola's front matter to the names that Lume and its plugins expect.
import { existsSync } from "node:fs";
import { matchesGlob, posix } from "node:path";
import createSlugifier from "@lumeland/core/slugifier.ts";
import { config, defaultLanguage, langPrefix, locales } from "./zola.ts";
import type { Page, StaticFile } from "@lumeland/core/file.ts";

/** Files without a date get this one, because Lume would use the file's birth time */
export const NO_DATE = new Date(0);

const createSlug = createSlugifier();

export function slugify(text: string): string {
  return decodeURI(createSlug(text));
}

/** Identify a taxonomy term with its slug, for example "tags/my-tag" */
export function termId(taxonomy: string, term: string): string {
  return `${slugify(taxonomy)}/${slugify(term)}`;
}

/** The value of `sort_by` in Zola => the sort order in Lume */
const sorting: Record<string, string> = {
  date: "date=desc url=desc",
  update_date: "lastmod=desc url=desc",
  title: "title=asc-locale url",
  title_bytes: "title url",
  weight: "weight url",
  slug: "basename=asc-locale url",
  permalink: "url",
  none: "url",
};

/** Zola leaves pages without the sorted value out of the section */
const required: Record<string, string> = {
  date: "date!=undefined",
  update_date: "lastmod!=undefined",
  title: "title!=undefined",
  title_bytes: "title!=undefined",
  weight: "weight!=undefined",
};

/** Zola has a home section in every language, even if there isn't a content/_index.md file */
export const homepages: Record<string, any>[] = locales.map(({ lang }) => ({
  url: `${langPrefix(lang)}/`,
  kind: "section",
  id: "/content",
  file: lang === defaultLanguage ? "_index.md" : `_index.${lang}.md`,
  lang,
  parents: ["/content"],
  layout: layout("/", "index.html"),
  query: `kind=page parents*="/content" lang=${lang} hidden!=true`,
  sort: sorting.none,
}));

/** Calculate the URL using the `path`, `slug` and `render` values */
export function pageUrl(page: Page): string | false {
  const { path, slug, render, url } = page.data;

  if (posix.basename(page.src.path).startsWith("_index")) {
    return path ? posix.join("/", path, "/") : url;
  }
  if (render === false) {
    return false;
  }
  if (path) {
    return posix.join("/", path, "/");
  }

  // Like Zola, slugify only the last part and keep the folder names as they are
  const name = slug ?? posix.basename(url);
  const slugged = (config.slugify?.paths ?? "on") === "on" ? slugify(name) : name;
  return posix.join(posix.dirname(url), slugged, "/");
}

export function mapFrontMatter(pages: Page[]): void {
  const sections = new Map<string, Page["data"]>();
  const key = (dir: string, lang: string) => `${lang}:${dir}`;
  homepages.forEach((home) => sections.set(key(home.id, home.lang), home as Page["data"]));

  // First pass: values that only depend on the file
  for (const { src, data } of pages) {
    const name = posix.basename(src.path);
    const dir = posix.dirname(src.path);

    data.file = src.path.slice("/content/".length) + src.ext;
    data.kind = /^_index(\.|$)/.test(name) ? "section" : "page";
    data.date = data.date.getTime() === NO_DATE.getTime() ? undefined! : data.date;
    data.lastmod = data.updated ?? data.date;
    data.termIds = Object.entries<string[]>(data.taxonomies ?? {}).flatMap(([name, terms]) =>
      terms.map((term) => termId(name, term))
    );
    data.oldUrl = data.aliases?.map((alias: string) =>
      alias.endsWith(".html") ? posix.join("/", alias) : posix.join("/", alias, "/")
    );

    if (data.kind === "section") {
      data.id = dir;
      sections.set(key(dir, data.lang), data);
    } else {
      // `foo.md`, `foo.fr.md` and `foo/index.md` belong to the same parent folder
      data.id = src.path.replace(`.${data.lang}`, "").replace(/\/index$/, "");
    }

    if (config.skip_content_templating?.some((glob: string) => matchesGlob(data.file, glob))) {
      data.templateEngine = "md";
    }
  }

  // Second pass: values that depend on the parent sections
  for (const { data } of pages) {
    let dir = posix.dirname(data.id);
    let section = sections.get(key(dir, data.lang));
    data.folder = section;
    data.parents = [];

    // The pages of a transparent section are also in its parent section
    while (section) {
      data.parents.push(section.id);
      if (data.kind === "section" || !section.transparent) break;
      dir = posix.dirname(dir);
      section = sections.get(key(dir, data.lang));
    }

    data.section = section;
  }

  // Third pass: values inherited from any ancestor
  for (const { src, data } of pages) {
    data.hidden ??= inherited(data, "hidden");
    data.template = template(data);
    data.layout = layout(posix.dirname(src.path), data.template);

    // Sections without a page are removed later, because their pages need the data
    if (data.render === false) {
      data.layout = undefined;
    }

    if (data.redirect_to) {
      data.layout = undefined;
      data.templateEngine = [];
      data.unlisted = true;
      data.content = redirect(data.redirect_to);
    }

    if (data.kind === "section") {
      const sort = data.sort_by ?? "none";
      data.sort = sorting[sort];
      data.query = [
        `kind=page parents*="${data.id}" lang=${data.lang} hidden!=true`,
        required[sort],
      ].filter(Boolean).join(" ");
    }
  }
}

/** The files next to an index.md are published in the URL of the page */
export function moveAssets(pages: Page[], files: StaticFile[]): void {
  for (const { src, data } of pages) {
    if (!/\/index(\.|$)/.test(src.path)) continue;

    const dir = `${posix.dirname(src.path)}/`;
    for (const file of files) {
      if (file.sourcePath.startsWith(dir)) {
        file.data.url = data.url + file.sourcePath.slice(dir.length);
      }
    }
  }
}

function redirect(to: string): string {
  const url = /^\w+:/.test(to)
    ? to
    : posix.join(new URL(config.base_url).pathname, to, /\.\w+$/.test(to) ? "" : "/");
  return `<!doctype html><title>Redirect</title><meta http-equiv="refresh" content="0; url=${url}"><a href="${url}">Click here to be redirected.</a>`;
}

/** The path of a template, relative to the file that uses it. Lume needs it outside _includes */
export function layout(from: string, template: string): string {
  const path = posix.relative(from, `/templates/${template}`);
  return path.startsWith(".") ? path : `./${path}`;
}

/** The first template that exists. The last one is the default */
export function findTemplate(...templates: string[]): string {
  return templates.find((template) => existsSync(`templates/${template}`)) ?? templates.at(-1)!;
}

function template(data: Page["data"]): string {
  const isPage = data.kind === "page";
  return data.template ??
    (isPage ? inherited(data, "page_template") : undefined) ??
    (isPage ? "page.html" : data.id === "/content" ? "index.html" : "section.html");
}

function inherited(data: Page["data"], name: string) {
  for (let section = data.folder; section; section = section.folder) {
    if (section[name] !== undefined) {
      return section[name];
    }
  }
}

