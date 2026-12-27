// Translates Zola's front matter to the names that Lume and its plugins expect.
import { matchesGlob, posix } from "node:path";
import createSlugifier from "@lumeland/core/slugifier.ts";
import { config } from "./zola.ts";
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

/** Calculate the URL using the `path`, `slug` and `render` values */
export function pageUrl(page: Page): string | false {
  const { path, slug, render, url } = page.data;

  if (render === false) {
    return false;
  }
  if (path) {
    return posix.join("/", path, "/");
  }
  if (posix.basename(page.src.path).startsWith("_index")) {
    return url;
  }

  // Like Zola, slugify only the last part and keep the folder names as they are
  const name = slug ?? posix.basename(url);
  const slugged = (config.slugify?.paths ?? "on") === "on" ? slugify(name) : name;
  return posix.join(posix.dirname(url), slugged, "/");
}

export function mapFrontMatter(pages: Page[]): void {
  const sections = new Map<string, Page["data"]>();
  const key = (dir: string, lang: string) => `${lang}:${dir}`;

  // First pass: values that only depend on the file
  for (const { src, data } of pages) {
    const name = posix.basename(src.path);
    const dir = posix.dirname(src.path);

    data.kind = /^_index(\.|$)/.test(name) ? "section" : "page";
    data.date = data.date.getTime() === NO_DATE.getTime() ? undefined! : data.date;
    data.lastmod = data.updated ?? data.date;
    data.tags = data.taxonomies?.tags ?? [];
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

    const file = src.path.slice("/content/".length) + src.ext;
    if (config.skip_content_templating?.some((glob: string) => matchesGlob(file, glob))) {
      data.templateEngine = "md";
    } else {
      // Nunjucks supports {% raw %} but not {% raw -%}
      data.content = (data.content as string)
        .replace(/\{%-?\s*raw\s*(-?)%\}(\s*)/g, (_, trim, space) => `{% raw %}${trim ? "" : space}`)
        .replace(/(\s*)\{%(-?)\s*endraw\s*-?%\}/g, (_, space, trim) => `${trim ? "" : space}{% endraw %}`);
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
  for (const { data } of pages) {
    data.hidden ??= inherited(data, "hidden");
    data.layout = layout(data);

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

function layout(data: Page["data"]): string {
  const isPage = data.kind === "page";
  const template = data.template ??
    (isPage ? inherited(data, "page_template") : undefined) ??
    (isPage ? "page.html" : data.folder ? "section.html" : "index.html");

  return template.replace(/\.html$/, ".njk");
}

function inherited(data: Page["data"], name: string) {
  for (let section = data.folder; section; section = section.folder) {
    if (section[name] !== undefined) {
      return section[name];
    }
  }
}

