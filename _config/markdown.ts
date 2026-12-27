// Turns the `[markdown]` table of zola.toml into markdown-it options.
import { alert } from "@mdit/plugin-alert";
import { fullEmoji } from "@mdit/plugin-emoji";
import { tasklist } from "@mdit/plugin-tasklist";
import { config } from "./zola.ts";
import type { Options } from "@lumeland/plugin-markdown";

const options = config.markdown ?? {};
const plugins: NonNullable<Options["plugins"]> = [[tasklist, { label: false }]];
const rules: NonNullable<Options["rules"]> = {};

if (options.render_emoji) {
  plugins.push(fullEmoji);
}

if (options.github_alerts) {
  plugins.push([alert, {
    // Same markup as Zola: a <blockquote> without a title
    openRenderer: (tokens: any[], index: number) =>
      `<blockquote class="markdown-alert-${tokens[index].markup}">\n`,
    closeRenderer: () => "</blockquote>\n",
    titleRenderer: () => "",
  }]);
}

if (options.lazy_async_image) {
  rules.image = (tokens, index, opts, env, self) => {
    const token = tokens[index];
    token.attrSet("alt", self.renderInlineAsText(token.children, opts, env));
    token.attrSet("loading", "lazy");
    token.attrSet("decoding", "async");
    return self.renderToken(tokens, index, opts);
  };
}

const externalRel = [
  options.external_links_target_blank && "noopener",
  options.external_links_no_follow && "nofollow",
  options.external_links_no_referrer && "noreferrer",
  (options.external_links_external ?? true) && "external",
].filter(Boolean).join(" ");

rules.link_open = (tokens, index, opts, _env, self) => {
  const token = tokens[index];

  if (/^https?:/.test(token.attrGet("href"))) {
    if (options.external_links_class) {
      token.attrJoin("class", options.external_links_class);
    }
    if (options.external_links_target_blank) {
      token.attrSet("target", "_blank");
    }
    if (externalRel) {
      token.attrSet("rel", externalRel);
    }
  }

  return self.renderToken(tokens, index, opts);
};

export const markdown: Options = {
  options: { html: true, typographer: Boolean(options.smart_punctuation) },
  plugins,
  rules,
};
