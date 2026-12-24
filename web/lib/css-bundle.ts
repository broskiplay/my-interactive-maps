// На странице карты около 20 блокирующих <link>. Подряд идущие склеиваются в /css/bundle/<хэш>.css в прежнем порядке
// (каскад не меняется). Делается при рендере страницы, а не правкой готового HTML: иначе React при гидратации не узнаёт
// ссылки и вставляет все исходные стили заново. Файлы пишутся в .next/bp-css, в _site их переносит scripts/assemble.mjs.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Tag } from "./maps";

const OUT = path.join(process.cwd(), ".next", "bp-css");
// url("…") берётся целиком: внутри data:-SVG есть свои url(%23f), их трогать нельзя
const URL_RE = /url\(\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^"')\s]+))\s*\)/gi;
const cache = new Map<string, string | null>();

/** Текст файла со ссылками url() от корня сайта; null — склеивать нельзя (@import). */
function cssText(url: string) {
  let res = cache.get(url);
  if (res === undefined) {
    const css = readFileSync(path.join(process.cwd(), "..", url), "utf8").replace(/^\uFEFF|@charset [^;]+;/g, "");
    res = /@import\s/.test(css.replace(/\/\*[\s\S]*?\*\//g, ""))
      ? null
      : css.replace(URL_RE, (all, dq?: string, sq?: string, bare?: string) => {
          const rel = dq ?? sq ?? bare ?? "";
          if (/^([a-z][a-z0-9+.-]*:|\/|#|%23)/i.test(rel)) return all;
          const q = dq != null ? '"' : sq != null ? "'" : "";
          return `url(${q}${path.posix.join(path.posix.dirname(url), rel)}${q})`;
        });
    cache.set(url, res);
  }
  return res;
}

/** Адрес файла, если тег — обычный локальный <link rel="stylesheet">, который можно склеить. */
function sheet(t: Tag): string | null {
  const { rel, href, ...rest } = t.attrs;
  if (t.tag !== "link" || rel !== "stylesheet" || typeof href !== "string" || Object.keys(rest).length) return null;
  const url = /^\/(?!\/|_next\/)[^?#]+\.css(?=$|\?)/.exec(href)?.[0];
  return url && cssText(url) != null ? url : null;
}

/** Теги <head> с подряд идущими стилями, заменёнными на один файл. В dev — без изменений. */
export function bundleStyles(tags: Tag[]): Tag[] {
  if (process.env.NODE_ENV !== "production") return tags;
  const res: Tag[] = [];
  let run: { tag: Tag; url: string }[] = [];
  const flush = () => {
    if (run.length < 2) res.push(...run.map((r) => r.tag));
    else {
      const css = run.map((r) => `/* ${r.url} */\n${cssText(r.url)}`).join("\n");
      const name = `${createHash("md5").update(css).digest("hex").slice(0, 10)}.css`;
      mkdirSync(OUT, { recursive: true });
      writeFileSync(path.join(OUT, name), css);
      res.push({ tag: "link", attrs: { rel: "stylesheet", href: `/css/bundle/${name}` } });
    }
    run = [];
  };
  for (const tag of tags) {
    const url = sheet(tag);
    if (url) run.push({ tag, url });
    else {
      flush();
      res.push(tag);
    }
  }
  flush();
  return res;
}
