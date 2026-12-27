---
title: Markdown features
date: 2026-02-01
updated: 2026-02-03
taxonomies:
  tags: [markdown, zola]
  categories: [Reference]
---

Every feature here is switched on in `zola.toml`.

## Text

"Smart quotes", an ellipsis... and an emoji :rocket:. External links such as
[example.org](https://example.org) get a class.

Term
: A definition list entry.

- [x] Task lists
- [ ] Still to do

| Engine | Runtime |
| ------ | ------- |
| Zola   | Rust    |
| Lume   | Node    |

## Code

```js
const greet = (name) => `Hello, ${name}`;
```

### Indented code

    An indented code block.

## Alerts

> [!NOTE]
> GitHub-style alerts work too.

## Footnotes

A sentence with a footnote.[^1]

[^1]: The footnote itself.
