#!/usr/bin/env python3
"""Сумма сбора с виджета цели DonationAlerts → data/goal.json (поля raised и goal).

Виджет рисуется скриптом, поэтому страница открывается в headless Chrome (--dump-dom),
а числа берутся из надписи на полосе (.goal-progress-text, «1 7 0 0 / 1 5 0 0 R U B»).
Ссылка виджета с токеном — только из переменной окружения DA_GOAL_URL (секрет в GitHub Actions),
в вывод и в файлы не попадает.

Строка благодарности (поле thanks — имена донатеров, новые первыми) — из API DonationAlerts
GET /api/v1/alerts/donations, если задан DA_TOKEN (OAuth-токен со scope oauth-donation-index, секрет Actions).
Получить токен: donationalerts.com/application/clients → «Создать приложение» (redirect — любой свой адрес,
например https://broskiplay.ru/), затем открыть
  https://www.donationalerts.com/oauth/authorize?client_id=<ID>&redirect_uri=<адрес>&response_type=token&scope=oauth-donation-index
и взять access_token из адресной строки после перехода. Без DA_TOKEN или при ошибке API thanks не меняется.

  DA_GOAL_URL=… python3 scripts/donate_goal.py            # обновить data/goal.json
  DA_GOAL_URL=… python3 scripts/donate_goal.py --dry-run  # только показать найденное
Путь к Chrome — переменная CHROME (по умолчанию google-chrome / Chrome на macOS).
Месячный сбор: в goal.json "period": "month" — виджет не нужен, «собрано» = сумма донатов с 1-го числа
текущего месяца по Москве (API, DA_TOKEN), thanks — донатеры за последние 90 дней, deadline = 1-е число следующего месяца; 1-го числа счёт сам начинается с нуля.
Код выхода: 0 — готово (в т. ч. без изменений), 1 — не удалось прочитать виджет.
"""
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.request
from datetime import datetime, timedelta, timezone
from html.parser import HTMLParser
from pathlib import Path

GOAL_FILE = Path(__file__).resolve().parent.parent / "data" / "goal.json"
MAC_CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"


class ClassText(HTMLParser):
    """Собирает текст внутри элементов с заданным классом (включая вложенные)."""

    def __init__(self, cls):
        super().__init__()
        self.cls = cls
        self.depth = 0  # глубина внутри элемента
        self.parts = []

    def handle_starttag(self, tag, attrs):
        if self.depth:
            self.depth += 1
        elif self.cls in (dict(attrs).get("class") or "").split():
            self.depth = 1
            self.parts.append("")

    def handle_endtag(self, tag):
        if self.depth:
            self.depth -= 1

    def handle_data(self, data):
        if self.depth:
            self.parts[-1] += data


def texts_of(dom, cls):
    p = ClassText(cls)
    p.feed(dom)
    return [t for t in p.parts if t.strip()]


def chrome_bin():
    for c in (os.environ.get("CHROME"), "google-chrome", "google-chrome-stable", "chromium", MAC_CHROME):
        if c and (shutil.which(c) or Path(c).exists()):
            return c
    sys.exit("donate_goal: Chrome не найден (задайте CHROME)")


def dump_dom(url):
    cmd = [chrome_bin(), "--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars",
           "--virtual-time-budget=20000", "--dump-dom", url]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=90)
    return r.stdout


def num(s):
    return float(re.sub(r"[\s  ]", "", s).replace(",", "."))


def parse(dom):
    """(raised, goal) из надписи на полосе виджета (.goal-progress-text).

    Виджет выводит её по буквам («1 7 0 0 / 1 5 0 0 R U B»), поэтому пробелы убираются целиком.
    Подписи краёв полосы (.flat-text «0» и «1 500») — не сумма, их не берём.
    """
    texts = texts_of(dom, "goal-progress-text")
    for t in texts:
        m = re.search(r"(\d+(?:[.,]\d+)?)/(\d+(?:[.,]\d+)?)", re.sub(r"\s+", "", t))
        if m:
            return num(m.group(1)), num(m.group(2)), texts
    return None, None, texts + texts_of(dom, "flat-text")


MSK = timezone(timedelta(hours=3))
API = "https://www.donationalerts.com/api/v1/alerts/donations"
THANKS_MAX = 30
THANKS_DAYS = 90  # в «Нас поддержали» — только донатеры за последние 90 дней, старые уходят сами
ANON = {"", "аноним", "anonymous", "anon", "гость"}


def clean_name(s):
    """Имя для показа: без управляющих символов и ссылок, не длиннее 32 знаков; None — не показывать."""
    s = re.sub(r"[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e]", "", str(s or ""))
    s = re.sub(r"\s+", " ", s).strip()[:32].strip()
    if s.lower() in ANON or re.search(r"https?:|www\.|\.(ru|com|net|org|me|gg|io)\b", s, re.I):
        return None
    return s


def fetch_donations(token, since=None):
    """Донаты из API, новые первыми: первая страница, а при since — все страницы до этого момента (UTC).
    None — API недоступен."""
    out = []
    for page in range(1, 51):
        req = urllib.request.Request(f"{API}?page={page}", headers={"Authorization": "Bearer " + token, "Accept": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                body = json.load(r)
        except Exception as e:  # noqa: BLE001 — сообщаем без подробностей запроса (в них токен)
            print("donate_goal: API донатов недоступен:", type(e).__name__, getattr(e, "code", ""), file=sys.stderr)
            return None
        data = body.get("data") or []
        out += data
        last = (body.get("meta") or {}).get("last_page") or page
        if since is None or not data or page >= last or min(when(d) for d in data) < since:
            break
    out.sort(key=when, reverse=True)
    return out


def when(d):
    """Время доната (API отдаёт «ГГГГ-ММ-ДД чч:мм:сс» в UTC)."""
    try:
        return datetime.strptime(str(d.get("created_at"))[:19], "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)
    except ValueError:
        return datetime.min.replace(tzinfo=timezone.utc)


def month_bounds(now=None):
    """Начало текущего месяца и начало следующего по Москве; начало — в UTC для сравнения с API."""
    now = (now or datetime.now(timezone.utc)).astimezone(MSK)
    start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    nxt = (start + timedelta(days=32)).replace(day=1)
    return start.astimezone(timezone.utc), nxt


def amount_rub(d):
    """Сумма доната в валюте получателя (рубли); для старых записей без поля — amount, если он в рублях."""
    v = d.get("amount_in_user_currency")
    if v is None and str(d.get("currency", "")).upper() == "RUB":
        v = d.get("amount")
    try:
        return float(v or 0)
    except (TypeError, ValueError):
        return 0.0


def names_of(donations):
    return [n for n in (clean_name(d.get("username")) for d in donations) if n]


def merge_thanks(new, old):
    """Новые имена первыми, без повторов (без учёта регистра), не больше THANKS_MAX."""
    out, seen = [], set()
    for n in list(new) + list(old or []):
        k = n.casefold()
        if k not in seen:
            seen.add(k)
            out.append(n)
    return out[:THANKS_MAX]


def save(data):
    GOAL_FILE.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("goal.json обновлён")


def monthly(data, token):
    """Месячный сбор (period: "month" в goal.json): сумма донатов с 1-го числа по Москве, сама сбрасывается."""
    if not token:
        print("donate_goal: для месячного сбора нужен DA_TOKEN", file=sys.stderr)
        return 1
    start, nxt = month_bounds()
    recent_from = datetime.now(timezone.utc) - timedelta(days=THANKS_DAYS)
    items = fetch_donations(token, since=min(start, recent_from))
    if items is None:
        return 1
    month = [d for d in items if when(d) >= start]
    raised = int(round(sum(amount_rub(d) for d in month)))
    deadline = nxt.strftime("%Y-%m-%d")
    print(f"месяц с {start.astimezone(MSK):%d.%m}: донатов {len(month)}, собрано {raised} из {data.get('goal')}")
    # благодарность: только донатеры за THANKS_DAYS дней, новые первыми (прежний список не сохраняется)
    thanks = merge_thanks(names_of([d for d in items if when(d) >= recent_from]), [])
    this_month = merge_thanks(names_of(month), [])
    if "--dry-run" in sys.argv:
        return 0
    if (data.get("raised"), data.get("deadline"), data.get("thanks"), data.get("thanks_month", [])) == (raised, deadline, thanks, this_month):
        print("goal.json без изменений")
        return 0
    data["raised"], data["deadline"], data["thanks"], data["thanks_month"] = raised, deadline, thanks, this_month
    save(data)
    return 0


def main():
    data = json.loads(GOAL_FILE.read_text(encoding="utf-8"))
    token = os.environ.get("DA_TOKEN", "").strip()
    if data.get("period") == "month":
        return monthly(data, token)
    url = os.environ.get("DA_GOAL_URL", "").strip()
    if not url:
        sys.exit("donate_goal: нет DA_GOAL_URL")
    items = fetch_donations(token) if token else None
    names = names_of(items) if items is not None else None
    raised, goal, texts = parse(dump_dom(url))
    if raised is None:
        # токен в DOM не выводим: только тексты виджета без длинных буквенно-цифровых строк
        safe = [re.sub(r"[A-Za-z0-9]{20,}", "***", t) for t in texts]
        print("donate_goal: сумма не найдена; тексты виджета:", safe, file=sys.stderr)
        return 1
    raised, goal = int(round(raised)), int(round(goal))
    print(f"виджет: собрано {raised}, цель {goal}")
    if "--dry-run" in sys.argv:
        return 0
    if names is not None:
        print("донатеры:", len(names))
    thanks = merge_thanks(names, data.get("thanks")) if names is not None else data.get("thanks")
    if data.get("raised") == raised and data.get("goal") == goal and data.get("thanks") == thanks:
        print("goal.json без изменений")
        return 0
    data["raised"], data["goal"] = raised, goal
    if thanks:
        data["thanks"] = thanks
    save(data)
    return 0


if __name__ == "__main__":
    sys.exit(main())
