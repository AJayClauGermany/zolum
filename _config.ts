import { existsSync } from "node:fs";
import { matchesGlob, posix } from "node:path";
import textLoader from "@lumeland/core/loaders/text.ts";
import { log } from "@lumeland/core/utils/log.ts";
import lume from "@lumeland/lume";
import basePath from "@lumeland/plugin-base-path";
import checkUrls from "@lumeland/plugin-check-urls";
import codeHighlight from "@lumeland/plugin-code-highlight";
import date from "@lumeland/plugin-date";
import extractDate from "@lumeland/plugin-extract-date";
import feed from "@lumeland/plugin-feed";
import footnotes from "@lumeland/plugin-markdown-footnotes";
import minifyHTML from "@lumeland/plugin-minify-html";
import modifyUrls from "@lumeland/plugin-modify-urls";
import multilanguage from "@lumeland/plugin-multilanguage";
import nunjucks from "@lumeland/plugin-nunjucks";
import pagefind from "@lumeland/plugin-pagefind";
import picture from "@lumeland/plugin-picture";
import readingInfo from "@lumeland/plugin-reading-info";
import redirects from "@lumeland/plugin-redirects";
import resolveUrls from "@lumeland/plugin-resolve-urls";
import robots from "@lumeland/plugin-robots";
import sass from "@lumeland/plugin-sass";
import sitemap from "@lumeland/plugin-sitemap";
import toc, { headerLink, linkInsideHeader } from "@lumeland/plugin-toc";
import transformImages from "@lumeland/plugin-transform-images";
import { feeds, renameAtom } from "./_config/feeds.ts";
import { mapFrontMatter, moveAssets, NO_DATE, pageUrl, slugify } from "./_config/front-matter.ts";
import { markdown } from "./_config/markdown.ts";
import { config, defaultLanguage, locales, localizedConfig } from "./_config/zola.ts";

const languages = locales.map(({ lang }) => lang);
const { highlighting, insert_anchor_links: anchors = "none" } = config.markdown ?? {};

const site = lume(
  { location: new URL(config.base_url), dest: config.output_dir ?? "public" },
  { markdown },
);

/* Zola's folder structure */
site
  // Everything else in the repository is not part of the site
  .ignore((path) => !/^\/(content|sass|static)(\/|$)|\.page\.ts$/.test(path))
  .ignore("static/processed_images")
  .ignore((path) => isIgnored(path, "/content/", config.ignored_content))
  .ignore((path) => isIgnored(path, "/static/", config.ignored_static))
  .add("content", "/")
  .copy("static", "/")
  .addEventListener("afterLoad", async () => {
    // Lume ignores the files starting with "_" unless they are added explicitly
    for (const entry of site.fs.entries.values()) {
      const { name, path, type } = entry;
      if (type !== "file" || !name.startsWith("_")) continue;

      if (path.startsWith("/static/")) {
        site.copy(path, path.slice("/static".length));
      } else if (path.startsWith("/content/") && /^_index(\.[\w-]+)?\.md$/.test(name)) {
        site.add(path);

        // Everything inside a draft section is also a draft
        const { draft } = await entry.getContent(textLoader);
        if (draft) site.data("draft", true, posix.dirname(path));
      }
    }
  });

/* Page data */
site
  .data("config", config)
  .data("lang", defaultLanguage)
  .data("url", pageUrl, "/content")
  .data("date", NO_DATE, "/content")
  // Zola runs the content through the template engine before Markdown
  .data("templateEngine", ["njk", "md"], "/content")
  // foo.fr.md => foo, in French
  .parseBasename((name) => {
    const [, basename, lang] = name.match(/^(.+)\.([\w-]+)$/) ?? [];
    return languages.includes(lang)
      ? { basename, lang, config: localizedConfig(lang) }
      : undefined;
  })
  .use(extractDate({ remove: !config.slugify?.paths_keep_dates }))
  .parseBasename((name) => /^_index(\.|$)/.test(name) ? { basename: "index" } : undefined);

site
  .preprocess([".md"], mapFrontMatter)
  .preprocess([".md"], (pages) => moveAssets(pages, site.files))
  .use(multilanguage({ languages, defaultLanguage }))
  .use(readingInfo());

/* Templates and Markdown */
site
  // Zola uses {#id} in headings, which is a comment by default in Nunjucks
  .use(nunjucks({ options: { tags: { commentStart: "{##", commentEnd: "##}" } } }))
  .use(date())
  .filter("slugify", slugify)
  .use(footnotes());

site.hooks.markdownIt((md: any) => md.enable("code"));

/* HTML */
site
  // @/blog/post.md => ~/content/blog/post.md, the syntax of the resolveUrls plugin
  .use(modifyUrls({ fn: (url) => url.replace(/^@\//, "~/content/") }))
  .use(picture())
  .use(resolveUrls())
  .use(transformImages())
  .use(toc({
    minLevel: 1,
    tabIndex: false,
    anchor: anchors !== "none" && insertAnchor,
  }));

if (highlighting) {
  site.use(codeHighlight({
    options: {
      cssSelector: "pre code[class*=language-]",
      noHighlightRe: /^no-?highlight$/i,
    },
    theme: { name: "github-dark", cssFile: "/highlight.css" },
  }));
}

/* Assets */
if (config.compile_sass) {
  site.add("sass", "/").use(sass());
}

site.use(basePath());

/* Generated files */
if (!existsSync("content/_index.md")) {
  site.page({ url: "/", layout: "index.njk", title: config.title });
}

site
  .page({ url: "/404.html", layout: "404.njk", title: "Not found" })
  .use(redirects())
  .use(feed(() => feeds(site, config.author, config.feed_limit)))
  .process([".atom"], renameAtom);

if (config.generate_robots_txt ?? true) {
  site.use(robots());
}

if (config.generate_sitemap ?? true) {
  const pagers = config.exclude_paginated_pages_in_sitemap === "all" ? " kind!=pager" : "";
  site.use(sitemap({
    query: `unlisted!=true hidden!=true${pagers}`,
    items: { lastmod: "=lastmod" },
  }));
}

if (config.build_search_index) {
  site.use(pagefind({
    componentUI: { cssFile: "/pagefind/ui.css", jsFile: "/pagefind/ui.js" },
  }));
}

if (config.minify_html) {
  site.use(minifyHTML());
}

/* Checks. `npm run check` is like `zola check`: it also tests the external links */
site
  .use(checkUrls({
    external: process.env.npm_lifecycle_event === "check",
    anchors: true,
    output: reportBrokenLinks,
  }))
  // Lume always exits with 0. Like in Zola, broken pages and links must fail the build
  .addEventListener("beforeBuild", () => {
    process.exitCode = 1;
  })
  .addEventListener("afterBuild", () => {
    process.exitCode = log.hasErrors ? 1 : 0;
  });

export default site;

function reportBrokenLinks(links: Map<string, Set<string>>) {
  const levels = config.link_checker ?? {};

  for (const [url, pages] of links) {
    if (existsInBasePath(url)) continue;

    const level = /^https?:/.test(url) ? levels.external_level : levels.internal_level;
    const link = url.replace(/^.*~\/content\//, "@/");
    const message = `Broken link ${link} in ${[...pages].join(", ")}`;
    level === "warn" ? log.warn(message) : log.error(message);
  }
}

/** The checkUrls plugin reports all links as broken if base_url has a path */
function existsInBasePath(url: string): boolean {
  const base = site.options.location.pathname.replace(/\/$/, "");
  if (!base || !url.startsWith(`${base}/`)) return false;

  const [path, id] = decodeURI(url.slice(base.length)).split("#");
  const page = site.pages.find(({ outputPath }) =>
    outputPath === path || outputPath === posix.join(path, "index.html")
  );
  return page ? !id || page.document.getElementById(id) !== null : existsSync(site.dest(path));
}

function insertAnchor(header: Element) {
  const options = { class: "zola-anchor", content: "🔗", append: anchors === "right" };
  const insert = anchors === "heading" ? headerLink(options) : linkInsideHeader(options);
  insert(header);
  header.querySelector(".zola-anchor")?.setAttribute("aria-label", `Anchor link for: ${header.id}`);
}

function isIgnored(path: string, folder: string, globs: string[] = []): boolean {
  // In Zola, "*.tmp" matches files in any subfolder
  return path.startsWith(folder) && globs.some((glob) => matchesGlob(path, `**/${glob}`));
}
