// Reads `zola.toml` (or `config.toml`), so Zola and Lume share one config file.
import { existsSync } from "node:fs";
import loadToml from "@lumeland/core/loaders/toml.ts";

export interface Taxonomy {
  name: string;
  feed?: boolean;
  render?: boolean;
  paginate_by?: number;
  paginate_path?: string;
}

/** The settings that Zola allows per language */
export interface Locale {
  lang: string;
  title?: string;
  description?: string;
  generate_feeds?: boolean;
  feed_filenames?: string[];
  taxonomies?: Taxonomy[];
}

const file = ["zola.toml", "config.toml"].find((name) => existsSync(name));

if (!file) {
  throw new Error("No zola.toml or config.toml found in the current directory");
}

export const config: Record<string, any> = await loadToml(file);

export const defaultLanguage: string = config.default_language ??= "en";

/** The default language first, followed by every `[languages.*]` table */
export const locales: Locale[] = [
  { ...config, lang: defaultLanguage },
  ...Object.entries(config.languages ?? {}).map(([lang, options]) => ({
    ...(options as object),
    lang,
  })),
];

/** The config with the values of a language, like the `config` variable in Zola templates */
export function localizedConfig(lang: string): typeof config {
  return {
    ...config,
    // These values are not inherited from the default language
    title: undefined,
    description: undefined,
    generate_feeds: false,
    taxonomies: [],
    ...locales.find((locale) => locale.lang === lang),
  };
}

/** URL prefix of a language: "" for the default one, "/fr" for the others */
export function langPrefix(lang: string): string {
  return lang === defaultLanguage ? "" : `/${lang}`;
}
