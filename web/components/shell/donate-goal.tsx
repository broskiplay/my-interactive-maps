"use client";

import { useEffect, useState } from "react";
import type { Goal } from "@/lib/data";
import { Heart } from "@/components/shell/icons";
import { DonateDaysLeft } from "./donate-days-left";

const fmt = (n: number, cur: string) => n.toLocaleString("ru-RU") + " " + cur;
const ext = { target: "_blank", rel: "noopener noreferrer" } as const;
const THANKS_SHOWN = 12;

/* Сумма в goal.json меняется раз в час (Actions → donate_goal.py → заливка на Beget) без пересборки страниц,
   поэтому после загрузки берём свежий файл; данные сборки — запасной вариант. Один запрос на страницу. */
let live: Promise<Goal | null> | null = null;
export function useGoal(initial: Goal | null): Goal | null {
  const [g, setG] = useState(initial);
  useEffect(() => {
    live ??= fetch("/data/goal.json", { cache: "no-cache" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: Goal | null) => (d && d.goal > 0 ? d : null))
      .catch(() => null);
    live.then((d) => d && setG(d));
  }, []);
  return g;
}

/** Цель собрана: вместо просьбы — благодарность, донатить можно и дальше. */
export const goalDone = (g: Goal) => (Number(g.raised) || 0) >= g.goal;

/** Кнопка «Поддержать проект» с полосой сбора. */
export function DonateLink({ initial }: { initial: Goal | null }) {
  const g = useGoal(initial);
  const raised = g ? Math.max(0, Number(g.raised) || 0) : 0;
  const pct = g ? Math.min(100, Math.round((raised / g.goal) * 100)) : 0;
  const cur = g?.currency || "₽";
  const done = !!g && goalDone(g);
  return (
    <a className="bx-donate" id="donate" href="https://www.donationalerts.com/r/broskiplay" title={done ? g?.note_done : g?.note} {...ext}>
      <Heart />
      <span className="bx-donate-text">
        <b>{done ? "Поддержать автора" : "Поддержать проект"}</b>
        {g && done && <span>Цель месяца собрана — спасибо вам!</span>}
        {g && !done && (
          <span>
            {g.title || "Цель сбора"}: {fmt(raised, cur)} из {fmt(g.goal, cur)}
            {g.deadline && <DonateDaysLeft deadline={g.deadline} />}
          </span>
        )}
      </span>
      {g && (
        <span className="bx-donate-bar" role="progressbar" aria-label="Собрано" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <i style={{ width: pct + "%" }}></i>
        </span>
      )}
    </a>
  );
}

/** Строка благодарности донатерам (goal.json → thanks). */
export function DonateThanks({ initial }: { initial: Goal | null }) {
  const thanks = (useGoal(initial)?.thanks || []).filter(Boolean);
  if (!thanks.length) return null;
  return (
    <p className="bx-footer-thanks">
      <Heart />
      <span>
        <b>Спасибо за поддержку:</b> {thanks.slice(0, THANKS_SHOWN).join(", ")}
        {thanks.length > THANKS_SHOWN && ` и ещё ${thanks.length - THANKS_SHOWN}`}
      </span>
    </p>
  );
}
