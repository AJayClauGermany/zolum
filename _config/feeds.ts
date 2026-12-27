// One feed per language, section and taxonomy term, as configured in Zola.
import { langPrefix, locales } from "./zola.ts";
import type { Options } from "@lumeland/plugin-feed";
import type { Page } from "@lumeland/core/file.ts";
import type Site from "@lumeland/core/site.ts";

/** `content` returns the HTML of a page */
export function feeds(
  site: Site,
  content: (data: Lume.Data) => string,
  author?: string,
  limit = Infinity,
): Options[] {
  const all: Options[] = [];

  for (const locale of locales) {
    const { lang, title = "", description = "" } = locale;
    const query = `kind=page lang=${lang} date!=undefined hidden!=true include_in_feeds!=false`;

    const add = (url: string, query: string, name?: string) => {
      for (const filename of locale.feed_filenames ?? ["atom.xml"]) {
        all.push({
          // The plugin picks the format from the extension and `.xml` means RSS,
          // so Atom feeds are created as `.atom` and renamed by renameAtom()
          output: url + filename.replace(/^atom\.xml$/, "atom.atom"),
          query,
          sort: "date=desc url=desc",
          limit,
          info: {
            title: name ? `${title} - ${name}` : title,
            description,
            lang,
            // The date of the last change instead of the build time
            published: site.search.page(query, "lastmod=desc")?.lastmod,
            authorName: author,
          },
          items: {
            updated: "=lastmod",
            content,
            authorName: author,
          },
        });
      }
    };

    if (locale.generate_feeds) {
      add(`${langPrefix(lang)}/`, query);
    }

    for (const section of site.search.pages(`kind=section generate_feeds=true lang=${lang}`)) {
      add(section.url, `${query} parents*="${section.id}"`, section.title);
    }

    for (const taxonomy of locale.taxonomies ?? []) {
      if (!taxonomy.feed) {
        continue;
      }
      for (const term of site.search.pages(`kind=term taxonomy=${taxonomy.name} lang=${lang}`)) {
        add(term.url, `${query} termIds*="${term.id}"`, term.title);
      }
    }
  }

  return all;
}

export function renameAtom(pages: Page[]): void {
  for (const page of pages) {
    page.data.url = page.data.url.replace(/atom\.atom$/, "atom.xml");
    page.text = page.text.replaceAll("/atom.atom", "/atom.xml");
  }
}
