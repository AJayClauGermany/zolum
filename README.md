# Zolum

A [Lume](https://lume.land) site that reads a [Zola](https://www.getzola.org) project. The same
`zola.toml`, `content/`, `templates/`, `sass/` and `static/` build with either engine, so you can run
a Zola site with Node. It uses Lume's own plugins and one small adapter, in `_config/`, that renders
Zola's Tera templates with [Nunjucks](https://mozilla.github.io/nunjucks/).

Tested with Lume 4.0.3 and Zola 0.23.6.

## Usage

Requires Node 24 or later. Zola is optional.

```bash
npm install
```

| Command         | Zola equivalent       |                                                                      |
| --------------- | --------------------- | -------------------------------------------------------------------- |
| `npm run serve` | `zola serve --drafts` | <http://localhost:1111>, with live reload                            |
| `npm run build` | `zola build`          | Writes to `public/`; exits with 1 on broken pages or internal links  |
| `npm run check` | `zola check`          | Also tests the external links. Unlike Zola, it writes `public/`      |

To hide drafts in `serve`, set `LUME_DRAFTS=false`.

## Structure

| Path                                       | Used by    |                                                          |
| ------------------------------------------ | ---------- | -------------------------------------------------------- |
| `zola.toml`, `content/`, `templates/`, `sass/`, `static/` | Both |                                          |
| `_config.ts`                               | Lume       | Plugins and their options                                |
| `_config/tera.ts`, `filters.ts`, `dates.ts` | Lume      | Tera's syntax, filters and tests                         |
| `_config/zola-data.ts`                     | Lume       | Zola's variables (`page`, `section`…) and functions      |
| Other files in `_config/`                  | Lume       | Map `zola.toml` and Zola's front matter to Lume's        |
| `pagination.page.ts`, `taxonomies.page.ts` | Lume       | Generate the pagers and taxonomy pages                   |

Templates get an extra `lume` variable, so `{% if lume %}` marks what only Lume needs. The sample uses
it for the search box.

## Using it with an existing Zola site

1. Copy `package.json`, `package-lock.json`, `tsconfig.json`, `_config.ts`, `_config/` and the two
   `*.page.ts` files into the site.
2. Run `npm install` and `npm run build`. It lists the pages and templates it can't build.
3. Rewrite what it lists, using the table below. The site still builds with Zola.

## Parity with Zola

| Zola feature                      | In Lume    | How                                                                           |
| --------------------------------- | ---------- | ----------------------------------------------------------------------------- |
| Sections, pages, colocated assets | Yes        | Including `slug`, `path`, `sort_by`, `transparent`, `render`, `page_template` |
| YAML and TOML front matter        | Yes        | It must start on the first line of the file                                   |
| Tera templates                    | Mostly     | See [Templates](#templates)                                                   |
| Pagination, taxonomies            | Yes        | Lume's `search` and `paginate`                                                |
| Multilingual sites                | Yes        | `multilanguage`                                                               |
| `@/` links, link checking         | Mostly     | `check_urls`. No `skip_prefixes`                                              |
| Sass, HTML minification           | Yes        | `sass`, `minify_html`                                                         |
| Aliases, sitemap, robots, 404     | Mostly     | `redirects`, `sitemap`, `robots`. No custom templates for them                |
| Atom and RSS feeds                | Mostly     | `feed`. Full content only; no custom feed templates                           |
| Markdown options                  | Mostly     | Emoji, alerts, footnotes, definition lists, anchors, external links, etc.     |
| Table of contents, summaries      | Yes        | `page.toc`, `page.summary`                                                    |
| Image processing                  | Mostly     | `resize_image()`, without the `width` and `height` of the result. No `get_image_metadata()` |
| Syntax highlighting               | Different  | `code_highlight`. The theme is set in `_config.ts`, not `zola.toml`           |
| Search                            | Different  | `pagefind` instead of elasticlunr or Fuse.js                                  |
| Drafts                            | Yes        | Excluded from builds, and shown by `serve`                                    |
| Components                        | **No**     | In templates and content. The build reports the page as an error              |
| Themes                            | **No**     | Copy the theme's files into the site                                          |
| `load_data()`                     | **No**     | Use Lume's [shared data](https://lume.land/docs/creating-pages/shared-data/)  |

### Templates

Inheritance, includes, `set_global`, `break`, optional chaining (`a?.b`), Tera's tests, nearly all its
filters and most of Zola's functions work, in templates and in content.

These stop the build with an error:

| Not supported                               | Instead                                           |
| ------------------------------------------- | ------------------------------------------------- |
| Components                                  | `{% include %}`                                   |
| `list[1:]`, `list[-1]`                      | `list \| last`, or a loop with `loop.index`       |
| `[...a, ...b]`, `[x * 2 for x in list]`     | A loop                                            |
| `{% set x \| upper %}…{% endset %}`         | `{% set x %}…{% endset %}`, then `{{ x \| upper }}` |
| `load_data()`, `get_image_metadata()`       |                                                   |

These give a different result without an error:

- `1 == "1"` is true.
- `2.0` is printed as `2`.
- Testing or looping over a value inside a missing one (`page.nope.x`) counts as empty; Zola fails.
  Printing a missing value fails in both.

## Next steps

- **More of Tera.** Components first, then themes and the syntax in the table above.
- **LumeCMS.** It isn't set up yet. It only reads YAML front matter (`---`), so the sample content
  uses it; TOML files (`+++`, like `content/about.md`) need converting first. Files saved by the CMS
  still build with Zola.

## License

[EUPL-1.2](LICENSE), like Zola.
