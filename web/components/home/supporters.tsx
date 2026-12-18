"use client";

import type { Goal } from "@/lib/data";
import { Heart } from "@/components/shell/icons";
import { goalDone, useGoal } from "@/components/shell/donate-goal";
import { DonateDaysLeft } from "@/components/shell/donate-days-left";

const DONATE_URL = "https://www.donationalerts.com/r/broskiplay";
const SHOWN = 30;

/**
 * Блок «Нас поддержали» на главной: имена донатеров (goal.json → thanks, кто поддержал в этом месяце — thanks_month — выделен),
 * полоса месячного сбора и кнопка доната. Без имён — приглашение стать первым.
 */
export function Supporters({ initial }: { initial: Goal | null }) {
  const g = useGoal(initial);
  if (!g) return null;
  const names = (g.thanks || []).filter(Boolean).slice(0, SHOWN);
  const fresh = new Set((g.thanks_month || []).map((n) => n.toLowerCase()));
  const cur = g.currency || "₽";
  const raised = Math.max(0, Number(g.raised) || 0);
  const pct = Math.min(100, Math.round((raised / g.goal) * 100));
  const done = goalDone(g);
  return (
    <section className="bx-thanks" aria-labelledby="thanks-title" data-reveal="">
      <div className="bx-thanks-head">
        <h2 id="thanks-title">
          <Heart />
          Нас поддержали
        </h2>
        <p>Карты бесплатны и без регистрации благодаря тем, кто помогает проекту. Спасибо каждому!</p>
      </div>
      {names.length ? (
        <ul className="bx-thanks-list" aria-label="Донатеры">
          {names.map((n) => (
            <li key={n} className={fresh.has(n.toLowerCase()) ? "is-fresh" : undefined} title={fresh.has(n.toLowerCase()) ? "Поддержал(а) в этом месяце" : undefined}>
              {n}
            </li>
          ))}
        </ul>
      ) : (
        <p className="bx-thanks-empty">Здесь пока пусто — ваше имя может стать первым.</p>
      )}
      <div className="bx-thanks-foot">
        <div className="bx-thanks-goal">
          <span>
            {g.title || "Цель сбора"}: <b>{raised.toLocaleString("ru-RU")}</b> из {g.goal.toLocaleString("ru-RU")} {cur}
            {g.deadline && <DonateDaysLeft deadline={g.deadline} />}
          </span>
          <span className="bx-donate-bar" role="progressbar" aria-label="Собрано" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <i style={{ width: pct + "%" }}></i>
          </span>
          {done && (
            <span>
              <b>Цель собрана!</b> {g.note_done}
            </span>
          )}
        </div>
        <a className="bx-btn bx-btn-primary" href={DONATE_URL} target="_blank" rel="noopener noreferrer">
          <Heart />
          {done ? "Поддержать автора" : "Поддержать"}
        </a>
      </div>
      <p className="bx-thanks-note">Имя из доната появится здесь в течение часа. Не хотите в списке — подпишитесь «Аноним».</p>
    </section>
  );
}
