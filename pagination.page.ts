// Creates `/section/page/2/`, `/section/page/3/`, etc. The section file itself is page 1.
export default function* ({ search, paginate }: Lume.Data) {
  for (const section of search.pages("kind=section paginate_by>0")) {
    const base = `${section.url}${section.paginate_path ?? "page"}/`;
    const pages = search.pages(section.query, section.sort);

    if (section.paginate_reversed) {
      pages.reverse();
    }

    const [first, ...rest] = paginate(pages, {
      size: section.paginate_by,
      url: (n) => n === 1 ? section.url : `${base}${n}/`,
    });

    section.pager = first;
    section.oldUrl = [...(section.oldUrl ?? []), `${base}1/`];

    for (const pager of rest) {
      yield {
        ...pager,
        kind: "pager",
        pager,
        title: section.title,
        content: section.content,
        templateEngine: section.content ? section.templateEngine : undefined,
        layout: section.layout,
        lang: section.lang,
        config: section.config,
      };
    }
  }
}
