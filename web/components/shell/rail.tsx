import { TELEGRAM_URL } from "@/lib/data";
import { Database, Gamepad, Home, User } from "@/components/shell/icons";

import type { RailItem } from "@/lib/pages";

/**
 * Боковая навигация сайта (на телефоне — нижняя панель). Одна для всех страниц.
 * На главной (home) «Главная» ведёт к началу страницы; «Игры» везде ведут на библиотеку /games/.
 * Избранное — звёздочка на карточке игры (js/home-lib.js), такие игры идут первыми. На остальных страницах — обычные ссылки, активный пункт задаёт страница.
 */
export function Rail({ active, home = false, dbHref = "/db/" }: { active: RailItem | null; home?: boolean; dbHref?: string }) {
  const cls = (id: RailItem) => "bx-rail-item" + (active === id ? " is-active" : "");
  const cur = (id: RailItem) => (active === id ? ({ "aria-current": "page" } as const) : {});
  return (
    <nav className="bx-rail" aria-label="Разделы сайта">
      <a className={cls("top")} href={home ? "#top" : "/"} data-nav={home ? "top" : undefined} {...(home ? {} : cur("top"))}>
        <Home />
        <span>Главная</span>
      </a>
      <a className={cls("games")} href="/games/" {...cur("games")}>
        <Gamepad />
        <span>Игры</span>
      </a>
      <a className={cls("db")} href={dbHref} {...cur("db")}>
        <Database />
        <span>База</span>
      </a>
      <a className={cls("profile")} href="/cabinet/" {...cur("profile")}>
        <User />
        <span>Профиль</span>
      </a>
      <a className="bx-rail-item bx-telegram" href={TELEGRAM_URL} target="_blank" rel="noopener noreferrer" aria-label="Группа BroskiPlay в Telegram">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M2 11 21 3l-3.5 18-7.5-6 6-6-8 5z" />
        </svg>
        <span>Telegram</span>
      </a>
    </nav>
  );
}
