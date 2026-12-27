// A template engine that renders Zola's Tera templates with Nunjucks.
//
// Both languages come from Jinja2, so most of the syntax is the same. This file covers the
// differences in behaviour; filters.ts and zola-data.ts provide Zola's filters, functions and data.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import textLoader from "@lumeland/core/loaders/text.ts";
import nunjucks from "nunjucks";
import transformer from "nunjucks/src/transformer.js";
import { filters, tests } from "./filters.ts";
import { zolaData } from "./zola-data.ts";
import type Site from "@lumeland/core/site.ts";

const { compiler, nodes, parser } = nunjucks;
const Compiler: new (...args: any[]) => any = compiler.Compiler;
const FOLDER = "templates";

/** In Zola, `## Title {#id}` sets the id of a heading, so `{#` can't start a comment in Markdown */
const CONTENT_TAGS = { commentStart: "{##", commentEnd: "##}" };

/** In Tera, empty arrays and maps are falsy */
export function truthy(value: any): boolean {
  if (!value || typeof value !== "object") return Boolean(value);
  if (value instanceof nunjucks.runtime.SafeString) return value.length > 0;
  return (Array.isArray(value) ? value : Object.keys(value)).length > 0;
}

class TeraCompiler extends Compiler {
  compileIf(node: any, frame: any) {
    super.compileIf({ ...node, cond: toBoolean(node.cond) }, frame);
  }

  compileInlineIf(node: any, frame: any) {
    super.compileInlineIf({ ...node, cond: toBoolean(node.cond) }, frame);
  }

  compileNot(node: any, frame: any) {
    this._emit("!env.tera.truthy(");
    this.compile(node.target, frame);
    this._emit(")");
  }

  compileAnd(node: any, frame: any) {
    this._emit("(");
    this.compile(toBoolean(node.left), frame);
    this._emit(" && ");
    this.compile(toBoolean(node.right), frame);
    this._emit(")");
  }

  compileOr(node: any, frame: any) {
    this._emit("env.tera.or(");
    this.compile(node.left, frame);
    this._emit(", () => ");
    this.compile(node.right, frame);
    this._emit(")");
  }

  /** Nunjucks prints nothing if a variable doesn't exist; Tera stops with an error */
  compileOutput(node: any, frame: any) {
    for (const child of node.children) {
      if (child instanceof nodes.TemplateData) {
        super.compileOutput({ ...node, children: [child] }, frame);
        continue;
      }
      this._emit(`${this.buffer} += runtime.suppressValue(env.tera.defined(`);
      this.compile(child, frame);
      this._emitLine(`, ${JSON.stringify(describe(child))}), env.opts.autoescape);`);
    }
  }

  /** Nunjucks drops the files included inside {% if %} and {% for %} if the loader is async */
  compileInclude(node: any, frame: any) {
    this._emit(`${this.buffer} += env.getTemplate(`);
    this.compile(node.template, frame);
    this._emitLine(").render(context.getVariables(), frame);");
  }

  /** {% set %} inside a loop doesn't change the variables outside, but {% set_global %} does */
  compileSet(node: any, frame: any) {
    const name = JSON.stringify(node.targets[0].value);
    const id = this._tmpid();
    this._emit(`var ${id} = `);
    this.compile(node.value ?? node.body, frame);
    this._emitLine(`;\nenv.tera.set(context, frame, ${name}, ${id}, ${Boolean(node.global)});`);
  }

  compileBreak() {
    this._emitLine("break;");
  }

  compileContinue() {
    this._emitLine("continue;");
  }
}

/** Tera prints arrays and maps as JSON */
function print(value: any): unknown {
  if (value === null || value instanceof nunjucks.runtime.SafeString) return value;
  const json = (item: unknown): string => {
    if (item === null || typeof item !== "object") return JSON.stringify(item) ?? "";
    return Array.isArray(item)
      ? `[${item.map(json).join(", ")}]`
      : `{${Object.entries(item).map(([key, value]) => `"${key}": ${json(value)}`).join(", ")}}`;
  };
  return json(value);
}

const runtime = {
  truthy,
  or: (left: unknown, right: () => unknown) => truthy(left) ? left : right(),

  defined(value: unknown, expression: string) {
    if (value === undefined) {
      throw new Error(`\`${expression}\` is not defined`);
    }
    return typeof value === "object" ? print(value) : value;
  },

  set(context: any, frame: any, name: string, value: unknown, global: boolean) {
    while (global && frame.parent) {
      frame = frame.parent;
    }
    frame.set(name, value);
    if (frame.topLevel) {
      context.setVariable(name, value);
    }
  },
};

/** The tags that Nunjucks doesn't have */
const extraTags = {
  tags: ["set_global", "break", "continue"],
  parse(parser: any) {
    const tag = parser.nextToken();

    if (tag.value === "set_global") {
      const target = parser.parsePrimary();
      if (!parser.skipValue("operator", "=")) {
        parser.fail("expected = in set_global", tag.lineno, tag.colno);
      }
      const value = parser.parseExpression();
      parser.advanceAfterBlockEnd("set_global");
      return Object.assign(new nodes.Set(tag.lineno, tag.colno, [target], value), { global: true });
    }

    parser.advanceAfterBlockEnd(tag.value);
    return tag.value === "break"
      ? new BreakNode(tag.lineno, tag.colno)
      : new ContinueNode(tag.lineno, tag.colno);
  },
};

const BreakNode = nodes.Node.extend("Break", { fields: [] });
const ContinueNode = nodes.Node.extend("Continue", { fields: [] });

/** Rewrite the syntax that Nunjucks can't read but that it has another way to write */
function normalize(source: string): string {
  return source
    // {% raw -%} => {% raw %}
    .replace(/\{%-?\s*raw\s*(-?)%\}(\s*)/g, (_, trim, space) => `{% raw %}${trim ? "" : space}`)
    .replace(/(\s*)\{%(-?)\s*endraw\s*-?%\}/g, (_, space, trim) => `${trim ? "" : space}{% endraw %}`)
    // Inside the tags, a?.b => a.b (never fails in Nunjucks) and `text` => "text"
    .replace(
      /\{% raw %\}[\s\S]*?\{% endraw %\}|\{#[\s\S]*?#\}|\{[{%](?:"[^"]*"|'[^']*'|`[^`]*`|[^"'`])*?[%}]\}/g,
      (tag) =>
        /^\{(#|% raw)/.test(tag) ? tag : tag.replace(
          /("[^"]*"|'[^']*')|`([^`]*)`|\?(?=[.[])/g,
          (_, text, backticks) => text ?? (backticks === undefined ? "" : JSON.stringify(backticks)),
        ),
    );
}

function compile(source: string, name: string, tags?: Record<string, string>) {
  const output = new TeraCompiler(name, false);
  output.compile(transformer.transform(parser.parse(normalize(source), [extraTags], { tags }), []));
  return { type: "code", obj: new Function(output.getCode())() };
}

const Loader = nunjucks.Loader.extend({
  getSource(name: string) {
    const path = join(FOLDER, name);
    return existsSync(path)
      ? { src: compile(readFileSync(path, "utf8"), name), path: name, noCache: false }
      : null;
  },
});

/** The plugin for Lume. Returns Zola's version of the pages, to use it in other plugins */
export default function tera(site: Site) {
  const loader = new Loader();
  const env = new nunjucks.Environment([loader], { autoescape: true });
  const data = zolaData(site);

  env.tera = runtime;
  Object.entries(filters(site)).forEach(([name, fn]) => env.addFilter(name, fn));
  Object.entries(tests).forEach(([name, fn]) => env.addTest(name, fn));
  Object.entries(data.functions).forEach(([name, fn]) => env.addGlobal(name, fn));

  const engine = {
    render(source: string, page: Lume.Data, filename: string) {
      const template = filename.startsWith(`/${FOLDER}/`)
        ? env.getTemplate(filename.slice(FOLDER.length + 2))
        : new nunjucks.Template(compile(source, filename, CONTENT_TAGS), env, filename);

      return template.render(data.variables(page));
    },
    deleteCache() {
      loader.cache = {};
    },
    addHelper(name: string, fn: any, options: { type: string; async?: boolean }) {
      if (options.type === "filter" && !options.async) {
        env.addFilter(name, fn);
      }
    },
  };

  // `.html` for the layouts and `tera` as the templateEngine of the content
  site.formats.set({ ext: ".html", loader: textLoader, engines: [engine] });
  site.formats.set({ ext: ".tera", loader: textLoader, engines: [engine] });

  return data;
}

function toBoolean(node: any) {
  const not = (target: any) => new nodes.Not(target.lineno, target.colno, target);
  return not(not(node));
}

/** `page.extra.foo`, to use it in error messages */
function describe(node: any): string {
  if (node instanceof nodes.Symbol) return node.value;
  if (node instanceof nodes.LookupVal) {
    const target = describe(node.target);
    return node.val instanceof nodes.Literal ? `${target}.${node.val.value}` : `${target}[…]`;
  }
  if (node instanceof nodes.Filter) return `… | ${node.name.value}`;
  if (node instanceof nodes.FunCall) return `${describe(node.name)}()`;
  return "expression";
}
