# Zolum

A [Lume](https://lume.land) site that reads a [Zola](https://www.getzola.org) project. The same
`zola.toml`, `content/`, `sass/` and `static/` build with either engine, so you can run a Zola site
with Node. It uses Lume's own plugins and no custom ones.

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
| `zola.toml`, `content/`, `sass/`, `static/` | Both       |                                                          |
| `templates/`                               | Zola       | Tera templates                                           |
| `_includes/`                               | Lume       | The same layouts in Nunjucks                             |
| `_config.ts`                               | Lume       | Plugins and their options                                |
| `_config/`                                 | Lume       | Maps `zola.toml` and Zola's front matter to Lume's       |
| `pagination.page.ts`, `taxonomies.page.ts` | Lume       | Generate the pagers and taxonomy pages                   |

`template = "note.html"` in the front matter uses `templates/note.html` in Zola and
`_includes/note.njk` in Lume.

## Using it with an existing Zola site

1. Copy `package.json`, `package-lock.json`, `tsconfig.json`, `_config.ts`, `_config/`, `_includes/`
   and the two `*.page.ts` files into the site.
2. Port your templates to `_includes/*.njk`. Tera and Nunjucks are close, but the variables differ;
   the pairs in `templates/` and `_includes/` show how they map.
3. Run `npm run build`. It lists the pages it can't build.

## Parity with Zola

| Zola feature                      | In Lume    | How                                                                           |
| --------------------------------- | ---------- | ----------------------------------------------------------------------------- |
| Sections, pages, colocated assets | Yes        | Including `slug`, `path`, `sort_by`, `transparent`, `render`, `page_template` |
| YAML and TOML front matter        | Yes        | It must start on the first line of the file                                   |
| Pagination, taxonomies            | Yes        | Lume's `search` and `paginate`                                                |
| Multilingual sites                | Yes        | `multilanguage`                                                               |
| `@/` links, link checking         | Mostly     | `modify_urls`, `resolve_urls`, `check_urls`. No `skip_prefixes`               |
| Sass, HTML minification           | Yes        | `sass`, `minify_html`                                                         |
| Aliases, sitemap, robots, 404     | Mostly     | `redirects`, `sitemap`, `robots`. No `redirect_to`                            |
| Atom and RSS feeds                | Mostly     | `feed`. Full content only; no custom feed templates                           |
| Markdown options                  | Mostly     | Emoji, alerts, footnotes, definition lists, anchors, external links, etc.     |
| Table of contents                 | Mostly     | `toc`. An id starting with a digit gets an `h_` prefix                        |
| Image processing                  | Different  | `picture` and `transform_images` attributes instead of `resize_image()`       |
| Syntax highlighting               | Different  | `code_highlight`. The theme is set in `_config.ts`, not `zola.toml`           |
| Search                            | Different  | `pagefind` instead of elasticlunr or Fuse.js                                  |
| Drafts                            | Yes        | Excluded from builds, and shown by `serve`                                    |
| Tera templates, themes            | **No**     | Layouts have to be ported to Nunjucks                                         |
| Components and Tera functions in content | **No** | The build reports the page as an error                                     |
| `load_data()`                     | **No**     | Use Lume's [shared data](https://lume.land/docs/creating-pages/shared-data/)  |

## Next steps

- **Tera compatibility.** A custom plugin that gives layouts Zola's `page` and `section` objects and
  functions such as `get_url` would let both engines share one set of templates.
- **LumeCMS.** It isn't set up yet. It only reads YAML front matter (`---`), so the sample content
  uses it; TOML files (`+++`, like `content/about.md`) need converting first. Files saved by the CMS
  still build with Zola.

## License

[EUPL-1.2](LICENSE), like Zola.
