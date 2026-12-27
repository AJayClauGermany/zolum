// The variables and functions that Zola gives to its templates, created from Lume's pages.
// https://www.getzola.org/documentation/templates/overview/
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { headerLink, linkInsideHeader } from "@lumeland/plugin-toc";
import { stringToDocument } from "@lumeland/core/utils/dom.ts";
import { getPathAndExtension } from "@lumeland/core/utils/path.ts";
import { dateToString } from "./dates.ts";
import { slugify, termId } from "./front-matter.ts";
import { config, defaultLanguage, langPrefix, localizedConfig } from "./zola.ts";
import type Site from "@lumeland/core/site.ts";
import type { Taxonomy } from "./zola.ts";

type Data = Record<string, any>;
type Args = Record<string, any>;

interface Heading {
  level: number;
  id: string;
  permalink: string;
  title: string;
  children: Heading[];
}

interface Rendered {
  source: unknown;
  html: string;
  summary: string | null;
  toc: Heading[];
}

/** An object whose values are calculated when they are used */
function lazy<T extends Record<string, () => unknown>>(values: T): Record<keyof T, any> {
  const object = {} as Record<keyof T, any>;
  for (const [key, get] of Object.entries(values)) {
    Object.defineProperty(object, key, { enumerable: true, get });
  }
  return object;
}

export function zolaData(site: Site) {
  const { search } = site;
  const renderedPages = new WeakMap<Data, Rendered>();

  const absolute = (url: string) => site.url(url, true);
  const all = () => site.pages.map(({ data }) => data);
  const byFile = (file: string) => all().find((data) => data.file === file);
  const assetUrl = (path: string) => {
    const file = site.files.find((file) => file.sourcePath === path);
    return file && absolute(file.outputPath);
  };

  /** The HTML of a page as Zola creates it: absolute links, heading ids and anchors */
  function rendered(data: Data): Rendered {
    const source = data.children;
    const cached = renderedPages.get(data);
    if (cached && cached.source === source) return cached;

    const document = stringToDocument(`<body>${source ?? ""}${footnotes(data)}`);
    const { body } = document;
    const permalink = absolute(data.url);

    for (const element of body.querySelectorAll("[href], [src]")) {
      const name = element.hasAttribute("href") ? "href" : "src";
      element.setAttribute(name, contentUrl(element.getAttribute(name)!, data));
    }

    const toc = addAnchors(body, permalink, anchors(data));
    const [summary, ...rest] = body.innerHTML.split(/<!--\s*more\s*-->/i);
    const result: Rendered = {
      source,
      toc,
      summary: rest.length ? summary.trimEnd() : null,
      html: [summary, ...rest].join('<span id="continue-reading"></span>'),
    };
    renderedPages.set(data, result);
    return result;
  }

  function contentUrl(url: string, data: Data): string {
    if (url.startsWith("@/")) {
      const [file, id] = decodeURI(url.slice(2)).split("#");
      const page = byFile(file);
      // The broken links are left as they are, so checkUrls reports them
      return page
        ? absolute(page.url) + (id ? `#${id}` : "")
        : assetUrl(`/content/${file}`) ?? url;
    }
    if (!url || /^([/#?]|\.\.|\w+:)/.test(url)) return url;
    return assetUrl(posix.join("/content", posix.dirname(data.file), decodeURI(url))) ??
      new URL(url, absolute(data.url)).href;
  }

  function assets(data: Data): string[] {
    const isSection = data.kind === "section";
    if (!isSection && !/\/index(\.[\w-]+)?\.md$/.test(data.file)) return [];

    const dir = posix.join("/content", posix.dirname(data.file));
    return site.files
      .filter(({ sourcePath }) =>
        isSection ? posix.dirname(sourcePath) === dir : sourcePath.startsWith(`${dir}/`)
      )
      .map((file) => file.outputPath)
      .sort();
  }

  /** The values that pages and sections have in common */
  function common(data: Data) {
    const dir = posix.dirname(data.file);
    const reading = readingAnalytics(data);

    return {
      relative_path: () => data.file,
      colocated_path: () =>
        /(^|\/)_?index(\.[\w-]+)?\.md$/.test(data.file) ? (dir === "." ? "" : `${dir}/`) : null,
      content: () => rendered(data).html,
      permalink: () => absolute(data.url),
      ancestors: () => ancestors(data),
      title: () => data.title ?? null,
      description: () => data.description ?? null,
      extra: () => datesToStrings(data.extra ?? {}),
      path: () => data.url,
      components: () => data.url.split("/").filter(Boolean),
      toc: () => rendered(data).toc,
      word_count: () => reading().words,
      reading_time: () => reading().minutes,
      lang: () => data.lang,
      assets: () => assets(data),
      draft: () => data.draft ?? false,
      hidden: () => data.hidden ?? false,
      translations: () =>
        (data.alternates?.length ? data.alternates : [data]).map((page: Data) => ({
          lang: page.lang,
          permalink: absolute(page.url),
          title: page.title ?? null,
          path: page.file,
        })),
      backlinks: () =>
        all()
          .filter((page) => page.file && links(page).includes(data.file))
          .map((page) => ({ permalink: absolute(page.url), title: page.title ?? null })),
    };
  }

  function page(data: Data, siblings = true): Record<string, any> {
    const { section } = data;
    const sorted = siblings && section && (section.sort_by ?? "none") !== "none";
    const sibling = (data?: Data) => data ? page(data, false) : null;
    const date = data.date as Date | undefined;

    return lazy({
      ...common(data),
      slug: () => data.slug ?? posix.basename(data.url),
      updated: () => dateToString(data.updated),
      date: () => dateToString(date),
      year: () => date?.getUTCFullYear() ?? null,
      month: () => date ? date.getUTCMonth() + 1 : null,
      day: () => date?.getUTCDate() ?? null,
      taxonomies: () => data.taxonomies ?? {},
      authors: () => data.authors ?? [],
      aliases: () => data.aliases ?? [],
      summary: () => rendered(data).summary,
      include_in_feeds: () => data.include_in_feeds ?? true,
      lower: () =>
        sorted ? sibling(search.previousPage(data.url, section.query, section.sort)) : null,
      higher: () =>
        sorted ? sibling(search.nextPage(data.url, section.query, section.sort)) : null,
    });
  }

  function section(data: Data): Record<string, any> {
    return lazy({
      ...common(data),
      pages: () => pages(data.query, data.sort),
      subsections: () =>
        search.pages(
          `kind=section hidden!=true parents*="${data.id}" lang=${data.lang}`,
          "weight url",
        ).map(({ file }) => file),
      generate_feeds: () => data.generate_feeds ?? false,
      transparent: () => data.transparent ?? false,
      paginate_by: () => data.paginate_by ?? null,
      paginate_reversed: () => data.paginate_reversed ?? false,
    });
  }

  const pages = (query: string, sort: string) =>
    search.pages(query, sort).map((data) => page(data));

  function term(data: Data): Record<string, any> {
    return lazy({
      name: () => data.name,
      slug: () => data.id.split("/").at(-1),
      path: () => data.url,
      permalink: () => absolute(data.url),
      pages: () => data.pages.map((data: Data) => page(data)),
      page_count: () => data.pages.length,
    });
  }

  function paginator({ pager, pagerBase }: Data) {
    const { page: index, totalPages, totalResults, previous, next } = pager.pagination;
    const { url, size } = pagerBase;

    return lazy({
      paginate_by: () => size,
      base_url: () => absolute(url),
      first: () => absolute(posix.dirname(url) + "/"),
      last: () => absolute(totalPages > 1 ? `${url}${totalPages}/` : posix.dirname(url) + "/"),
      previous: () => previous ? absolute(previous) : null,
      next: () => next ? absolute(next) : null,
      current_index: () => index,
      number_pagers: () => totalPages,
      total_pages: () => totalResults,
      pages: () => pager.results.map((data: Data) => page(data)),
    });
  }

  /** The variables of a template */
  function variables(data: Data): Record<string, unknown> {
    // Lume gives a copy of the data to the template engine
    data = data.page?.data ?? data;
    const lang = data.lang ?? defaultLanguage;
    const current = {
      lang,
      config: zolaConfig(lang, site),
      current_path: data.url,
      current_url: absolute(data.url),
      // To know in the template that Lume is running
      lume: true,
    };

    if (data.taxonomy) {
      return {
        ...current,
        taxonomy: taxonomyConfig(data.taxonomy, lang),
        ...(data.terms ? { terms: data.terms.map(term) } : { term: term(data) }),
        ...(data.pager && { paginator: paginator(data) }),
      };
    }
    if (data.kind === "page") {
      return { ...current, page: page(data) };
    }
    if (data.kind === "section" || data.kind === "pager") {
      return {
        ...current,
        section: section(data.owner ?? data),
        ...(data.pager && { paginator: paginator(data) }),
      };
    }
    return current;
  }

  /** Find the translation of a page or section, like get_page() and get_section() do */
  function find(name: string, kind: string, path: string, lang: string): Data {
    const original = byFile(path.replace(/^@?\//, ""));
    const data = original && all().find((data) =>
      data.kind === kind && data.id === original.id && data.lang === lang
    );
    if (!data) {
      throw new Error(`${name}(): "${path}" not found in the language "${lang}"`);
    }
    return data;
  }

  function findTaxonomy(name: string, { kind, required = true }: Args, lang: string) {
    const data = all().find((data) =>
      data.kind === "taxonomy" && data.taxonomy === kind && data.lang === lang
    );
    if (!data && required) {
      throw new Error(`${name}(): there is no taxonomy "${kind}" in the language "${lang}"`);
    }
    return data;
  }

  function findTerm(name: string, args: Args, lang: string): Data | undefined {
    const value = args.term ?? args.name;
    const data = findTaxonomy(name, args, lang)?.terms
      .find(({ id }: Data) => id === termId(args.kind, value));
    if (!data && (args.required ?? true)) {
      throw new Error(`${name}(): there is no term "${value}" in "${args.kind}"`);
    }
    return data;
  }

  const allowMissing = (args: Args, get: () => unknown) => {
    try {
      return get();
    } catch (error) {
      if (args.allow_missing) return null;
      throw error;
    }
  };

  /** Add the language of the current page to the arguments */
  type Fn = (args: Args, lang: string, explicitLang?: string) => unknown;
  const functions: Record<string, Fn> = {
    get_url({ path, trailing_slash, cachebust }, lang, explicitLang) {
      if (path.startsWith("@/")) {
        const [file, id] = path.slice(2).split("#");
        const asset = assetUrl(`/content/${file}`);
        if (asset) return asset;
        const kind = byFile(file)?.kind ?? "page";
        return absolute(find("get_url", kind, file, lang).url) + (id ? `#${id}` : "");
      }

      const prefix = explicitLang ? langPrefix(explicitLang) : "";
      const url = posix.join("/", path);
      const full = absolute(url.startsWith(`${prefix}/`) && prefix ? url : prefix + url);
      // Files created by Lume, like the CSS, don't exist yet and don't get a hash
      const file = cachebust && findFile(url);
      const hash = file ? `?h=${hashOf(readFileSync(file), 256).slice(0, 20)}` : "";
      return full.replace(/\/$/, "") + (trailing_slash ? "/" : "") + hash;
    },
    get_page: (args, lang) =>
      allowMissing(args, () => page(find("get_page", "page", args.path, lang))),
    get_section: (args, lang) =>
      allowMissing(args, () => section(find("get_section", "section", args.path, lang))),
    get_taxonomy(args, lang) {
      const data = findTaxonomy("get_taxonomy", args, lang);
      return data
        ? lazy({
          kind: () => taxonomyConfig(data.taxonomy, lang),
          lang: () => lang,
          permalink: () => absolute(data.url),
          items: () => data.terms.map(term),
        })
        : null;
    },
    get_taxonomy_term(args, lang) {
      const data = findTerm("get_taxonomy_term", args, lang);
      return data ? term(data) : null;
    },
    get_taxonomy_url(args, lang) {
      const data = findTerm("get_taxonomy_url", args, lang);
      return data ? absolute(data.url) : null;
    },
    get_hash({ path, literal, sha_type = 384, base64 = true }) {
      const file = path && findFile(path);
      if (path && !file) throw new Error(`get_hash(): "${path}" not found`);
      return hashOf(file ? readFileSync(file) : literal, sha_type, base64);
    },
    resize_image: (args) => resizeImage(site, args),
    trans({ key }, lang) {
      const { translations } = lang === defaultLanguage ? config : config.languages?.[lang] ?? {};
      if (translations?.[key] === undefined) {
        throw new Error(`trans(): "${key}" is not translated to "${lang}"`);
      }
      return translations[key];
    },
    get_env: ({ name, default: fallback }) => {
      const value = process.env[name] ?? fallback;
      if (value === undefined) throw new Error(`get_env(): "${name}" is not defined`);
      return value;
    },
    now: () => new Date().toISOString(),
    range: ({ start = 0, end, step_by: step = 1 }) =>
      Array.from({ length: Math.max(0, Math.ceil((end - start) / step)) }, (_, i) => start + i * step),
    throw({ message }) {
      throw new Error(message);
    },
  };

  return {
    variables,
    content: (data: Data) => rendered(data).html,
    functions: Object.fromEntries(
      Object.entries(functions).map(([name, fn]) => [
        name,
        function (this: any, args: Args = {}) {
          return fn(args, args.lang ?? this.lookup("lang") ?? defaultLanguage, args.lang);
        },
      ]),
    ),
  };
}

/** The `config` variable. All values exist, because Tera fails if a variable doesn't exist */
function zolaConfig(lang: string, site: Site) {
  const local = localizedConfig(lang);
  const serving = process.env.LUME_LIVE_RELOAD === "true";

  return {
    author: null,
    build_search_index: false,
    feed_filenames: ["atom.xml"],
    generate_robots_txt: true,
    generate_sitemap: true,
    languages: {},
    markdown: {},
    ...local,
    extra: datesToStrings(local.extra ?? {}),
    // Like `zola serve`, use the local server in the links
    base_url: serving ? site.options.location.origin : config.base_url,
    mode: serving ? "serve" : "build",
    title: local.title ?? null,
    description: local.description ?? null,
    generate_feed: local.generate_feeds ?? false,
    generate_feeds: local.generate_feeds ?? false,
    taxonomies: (local.taxonomies ?? []).map(taxonomyDefaults),
  };
}

/** YAML and TOML create Date objects, but dates are text in Zola's templates */
function datesToStrings(value: any): any {
  if (value instanceof Date) return dateToString(value);
  if (Array.isArray(value)) return value.map(datesToStrings);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, datesToStrings(item)]),
  );
}

const taxonomyDefaults = (taxonomy: Taxonomy) => ({
  slug: slugify(taxonomy.name),
  paginate_by: null,
  paginate_path: null,
  render: true,
  feed: false,
  ...taxonomy,
});

function taxonomyConfig(name: string, lang: string) {
  const { taxonomies = [] } = localizedConfig(lang);
  return taxonomyDefaults(taxonomies.find((taxonomy: Taxonomy) => taxonomy.name === name));
}

function ancestors(data: Data): string[] {
  const files: string[] = [];
  for (let section = data.folder; section; section = section.folder) {
    files.unshift(section.file);
  }
  return files;
}

/** The internal links of the source file */
function links({ content }: Data): string[] {
  return typeof content === "string"
    ? [...content.matchAll(/@\/([^)#\s"']+)/g)].map(([, file]) => decodeURI(file))
    : [];
}

/** The same calculation as Zola: https://github.com/getzola/zola/blob/master/components/content/src/utils.rs */
function readingAnalytics({ content, lang = defaultLanguage }: Data) {
  return () => {
    // Without the code blocks
    const text = String(content ?? "").split("```").filter((_, index) => index % 2 === 0).join(" ");
    const [language] = lang.split("-");
    const cjk: Record<string, number> = { zh: 439, ja: 653 };
    const words = cjk[language]
      ? text.match(/\p{Alphabetic}/gu)?.length ?? 0
      : [...new Intl.Segmenter(lang, { granularity: "word" }).segment(text)]
        .filter(({ isWordLike }) => isWordLike).length;
    const speed = cjk[language] ?? ({ en: 238, ko: 202 } as Record<string, number>)[language] ?? 200;

    return { words, minutes: Math.ceil(words / speed) };
  };
}

/** Same markup as Zola's `bottom_footnotes` */
function footnotes({ footnotes }: Data): string {
  if (!footnotes?.length) return "";
  const items = footnotes.map(({ id, refId, content }: any) =>
    `<li id="${id}">${content.trim().replace(/(<\/p>)?$/, ` <a href="#${refId}">↩</a>$1`)}</li>`
  );
  return `<section class="footnotes">\n<ol class="footnotes-list">\n${items.join("\n")}\n</ol>\n</section>\n`;
}

/** The section of a page can change the value of zola.toml */
function anchors(data: Data): string {
  const section = data.kind === "section" ? data : data.folder;
  return section?.insert_anchor_links ?? config.markdown?.insert_anchor_links ?? "none";
}

/** Set the id of the headings, insert the links and return the table of contents */
function addAnchors(body: HTMLElement, permalink: string, position: string): Heading[] {
  const headings = [...body.querySelectorAll("h1, h2, h3, h4, h5, h6")];
  const ids = new Set(headings.map(({ id }) => id).filter(Boolean));
  const toc: Heading[] = [];
  const parents: Heading[] = [];

  for (const element of headings) {
    const title = element.textContent!;

    if (!element.id) {
      const slug = (config.slugify?.anchors ?? "on") === "on" ? slugify(title) : title.trim();
      let id = slug;
      for (let i = 1; ids.has(id); i++) id = `${slug}-${i}`;
      ids.add(id);
      element.id = id;
    }

    if (position !== "none") {
      const options = { class: "zola-anchor", content: "🔗", append: position === "right" };
      (position === "heading" ? headerLink(options) : linkInsideHeader(options))(element as any);
      element.querySelector(".zola-anchor")
        ?.setAttribute("aria-label", `Anchor link for: ${element.id}`);
    }

    const heading: Heading = {
      level: Number(element.tagName.slice(1)),
      id: element.id,
      permalink: `${permalink}#${element.id}`,
      title,
      children: [],
    };
    while (parents.length && parents.at(-1)!.level >= heading.level) parents.pop();
    (parents.at(-1)?.children ?? toc).push(heading);
    parents.push(heading);
  }

  return toc;
}

/** Zola searches the files in these folders */
function findFile(path: string): string | undefined {
  return ["static", "content", "."]
    .map((folder) => join(folder, path.replace(/^@?\//, "")))
    .find((file) => existsSync(file));
}

function hashOf(content: string | Buffer, bits: number, base64 = false): string {
  return createHash(`sha${bits}`).update(content).digest(base64 ? "base64" : "hex");
}

/** Resize the image with the transform_images plugin */
function resizeImage(site: Site, args: Args) {
  const { path, width, height, op = "fill", format = "auto", quality } = args;
  const name = path.replace(/^@?\//, "");
  const file = ["/content/", "/static/", "/"]
    .map((folder) => site.files.find((file) => file.sourcePath === folder + name))
    .find(Boolean);

  if (!file) {
    throw new Error(`resize_image(): "${path}" not found`);
  }

  const resizing: Record<string, unknown[]> = {
    scale: [width, height, { fit: "fill" }],
    fit_width: [width, null],
    fit_height: [null, height],
    fit: [width, height, { fit: "inside", withoutEnlargement: true }],
    fill: [width, height, { fit: "cover" }],
  };
  if (!resizing[op]) {
    throw new Error(`resize_image(): "${op}" is not a valid operation`);
  }

  const [base, ext] = getPathAndExtension(file.outputPath);
  const type = (format === "auto" ? ext.slice(1) : format).replace("jpeg", "jpg");
  const size = `${width ?? ""}x${height ?? ""}`;
  const suffix = `-${op}-${size}${quality ? `-q${quality}` : ""}`;

  const others = (file.data.transformImages ?? []).filter((other: any) =>
    other.suffix !== suffix || other.format.format !== type
  );
  file.data.transformImages = [
    ...others,
    { resize: resizing[op], suffix, format: { format: type, ...(quality && { quality }) } },
  ];

  const url = `${base}${suffix}.${type}`;
  return { url: site.url(url, true), static_path: url.slice(1) };
}
