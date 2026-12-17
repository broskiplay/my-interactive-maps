import type { ReactNode } from "react";
import { LegacyScripts } from "@/components/shell/legacy-scripts";
import type { LegacyScript } from "@/lib/pages";
import { props, RawHead } from "@/components/shell/raw-head";
import { Rail } from "@/components/shell/rail";
import { TOPBAR_SCRIPTS, Topbar } from "@/components/shell/topbar";
import { findGames } from "@/lib/maps";
import { rawPage, type PageKey } from "@/lib/pages";
import "../../app/globals.css";

export const PAGE_VIEWPORT = { width: "device-width", initialScale: 1 };

// шапке нужен вход (auth-lite) — раньше его подключал блок старого меню
const SHELL_SCRIPTS = ["/js/firebase-lazy.js?v=3", "/js/auth-lite.js?v=6", ...TOPBAR_SCRIPTS];
const file = (s: LegacyScript) => (typeof s === "string" ? s.replace(/[?#].*$/, "") : null);

/** Документ отдельной страницы: <html> и <head> исходной страницы, data-shell — раскладка внутри каркаса. */
export function PageDocument({ page, children }: { page: PageKey; children: ReactNode }) {
  const p = rawPage(page);
  return (
    <html {...props(p.htmlAttrs)} data-shell="" suppressHydrationWarning>
      <head>
        <RawHead tags={p.head} />
        <link rel="stylesheet" href="/css/shell.css?v=dark18" />
        <link rel="stylesheet" href="/css/ui-system.css?v=dark6" />
      </head>
      <body {...props(p.bodyAttrs)}>{children}</body>
    </html>
  );
}

/** Отдельная страница в каркасе сайта: общая шапка и навигация, ниже — прежняя разметка страницы. */
export function PageBody({ page }: { page: PageKey }) {
  const p = rawPage(page);
  // сначала скрипты шапки целиком и по порядку (auth-lite работает только после firebase-lazy), затем свои скрипты страницы без повторов
  const shell = new Set(SHELL_SCRIPTS.map(file));
  const scripts = [...SHELL_SCRIPTS, ...p.scripts.filter((s) => typeof s !== "string" || !shell.has(file(s)))];
  return (
    <div className="bx-app bx-app-page">
      <a className="bx-skip" href="#bx-content">К содержимому</a>
      <Topbar games={findGames()} />
      <Rail active={p.active} />
      <div className="bx-body" id="bx-content" tabIndex={-1}>
        <div className="bx-raw" dangerouslySetInnerHTML={{ __html: p.body }} />
      </div>
      <LegacyScripts srcs={scripts} />
    </div>
  );
}

/** Файлы маршрута одной страницы: app/(page)/<папка>/layout.tsx и page.tsx. */
export const pageLayout = (page: PageKey) =>
  function Layout({ children }: { children: ReactNode }) {
    return <PageDocument page={page}>{children}</PageDocument>;
  };
export const pageBody = (page: PageKey) =>
  function Page() {
    return <PageBody page={page} />;
  };
