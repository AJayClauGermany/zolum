// Creates `/tags/`, `/tags/foo/`, `/tags/foo/page/2/`, etc. for the taxonomies of zola.toml.
import { posix } from "node:path";
import { findTemplate, layout, termId } from "./_config/front-matter.ts";
import { config, langPrefix, locales } from "./_config/zola.ts";

export default function* ({ search, paginate }: Lume.Data) {
  for (const { lang, taxonomies = [] } of locales) {
    const root = posix.join("/", langPrefix(lang), config.taxonomy_root ?? "", "/");

    for (const { name, render = true, paginate_by, paginate_path = "page" } of taxonomies) {
      if (!render) {
        continue;
      }

      // Terms with the same slug are the same term
      const names = new Map<string, string>();
      for (const page of search.pages(`kind=page hidden!=true lang=${lang}`)) {
        for (const term of page.taxonomies?.[name] ?? []) {
          const id = termId(name, term);
          if (!names.has(id)) names.set(id, term);
        }
      }

      const terms = [...names].sort().map(([id, term]) => ({
        id,
        name: term,
        url: `${root}${id}/`,
        pages: search.pages(
          `kind=page hidden!=true lang=${lang} termIds*="${id}"`,
          "date=desc url=desc",
        ),
      }));

      const shared = { lang, taxonomy: name };

      yield {
        ...shared,
        url: `${root}${termId(name, "")}`,
        kind: "taxonomy",
        layout: layout("/", findTemplate(`${name}/list.html`, "taxonomy_list.html")),
        title: name,
        terms,
      };

      for (const { id, name: title, url, pages } of terms) {
        const pagers = paginate_by
          ? paginate(pages, {
            size: paginate_by,
            url: (n) => n === 1 ? url : `${url}${paginate_path}/${n}/`,
          })
          : [undefined];

        for (const pager of pagers) {
          const first = !pager || pager.pagination.page === 1;

          yield {
            ...shared,
            id,
            url: pager?.url ?? url,
            kind: first ? "term" : "pager",
            layout: layout("/", findTemplate(`${name}/single.html`, "taxonomy_single.html")),
            title,
            name: title,
            pages,
            pager,
            pagerBase: pager && { url: `${url}${paginate_path}/`, size: paginate_by },
            oldUrl: pager && first ? [`${url}${paginate_path}/1/`] : undefined,
          };
        }
      }
    }
  }
}
