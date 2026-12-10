"use client";

import { useEffect, useRef } from "react";
import { Search } from "@/components/shell/icons";

/**
 * Поиск меток в шапке карты (вместо поиска игр): искать можно, не открывая боковую панель.
 * html — поле #search-input и список #search-results из исходной страницы игры (lib/sidebar.ts). Выдачу заполняет js/app.js игры,
 * категории и стрелки добавляет js/map-ux.js. Здесь только поведение выпадающего списка: открыть, закрыть, лупа #tb-search на телефоне.
 * Состояния React нет намеренно: содержимым списка владеют скрипты карты.
 */
export function MarkerSearch({ html, hint }: { html: string; hint: string }) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = box.current;
    const input = root?.querySelector<HTMLInputElement>("#search-input");
    const list = root?.querySelector<HTMLElement>("#search-results");
    if (!root || !input || !list) return;
    const top = document.getElementById("topbar");
    const btn = document.getElementById("tb-search");
    const off = new AbortController();
    const { signal } = off;

    const setMobile = (on: boolean) => {
      top?.classList.toggle("is-search", on);
      btn?.setAttribute("aria-expanded", String(on));
    };
    const close = () => {
      list.classList.remove("open");
      setMobile(false);
    };
    const show = () => {
      if (!input.offsetWidth) setMobile(true); // на телефоне поле скрыто до нажатия лупы
      input.focus();
    };

    btn?.addEventListener("click", () => (top?.classList.contains("is-search") ? close() : show()), { signal });
    // вернулись к прежнему запросу — список снова открыт и со свежими отметками «найдено»
    input.addEventListener(
      "focus",
      () => {
        if (input.value.trim().length > 1 && !list.classList.contains("open")) input.dispatchEvent(new Event("input", { bubbles: true }));
      },
      { signal },
    );
    // выбрали метку или категорию: сначала отрабатывает карта, потом список освобождает её
    list.addEventListener(
      "click",
      (e) => {
        if (!(e.target as Element).closest(".search-item, .bp-cat-hit")) return;
        setTimeout(() => {
          close();
          if (root.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
        }, 0);
      },
      { signal, capture: true },
    );
    document.addEventListener(
      "pointerdown",
      (e) => {
        if (!root.contains(e.target as Node) && !btn?.contains(e.target as Node)) close();
      },
      { signal },
    );
    document.addEventListener(
      "keydown",
      (e) => {
        const t = e.target as HTMLElement;
        if (e.key === "Escape" && root.contains(t)) {
          close();
          t.blur();
        } else if (e.key === "/" && !e.metaKey && !e.ctrlKey && document.documentElement.dataset.slash !== "map" && !t.closest("input, textarea, select, [contenteditable]")) {
          // обычно «/» берёт js/map-extras.js (hotkeys); у CS2 его нет
          e.preventDefault();
          show();
        }
      },
      { signal },
    );
    return () => off.abort();
  }, []);

  return (
    <div className="bx-search bx-marks" role="search" ref={box}>
      <label className="sr-only" htmlFor="search-input">
        Поиск меток на карте
      </label>
      <Search />
      <div className="bx-marks-slot" dangerouslySetInnerHTML={{ __html: html }} />
      {hint && <p className="bx-marks-hint" dangerouslySetInnerHTML={{ __html: hint }} />}
      <kbd aria-hidden="true">/</kbd>
    </div>
  );
}
