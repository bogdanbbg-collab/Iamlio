#!/usr/bin/env python3
"""Verifică lecțiile obișnuite (`facts` sau `words`) din public/assets/lectii/: formatul, lungimea replicilor, imaginile,
variantele. Nu poate judeca dacă o afirmație e adevărată; asta o fac verificatorii.

    python3 scripts/verifica_lectii.py               toate lecțiile
    python3 scripts/verifica_lectii.py engleza       doar o materie
"""

import re
import sys
from collections import Counter
from pathlib import Path

import lectii

ICONS = lectii.ASSETS / "img" / "iconite"
DRAWINGS = lectii.ASSETS / "img" / "lume"
SCENES = {"apus", "gradina", "iarna", "lac", "padure", "toamna", "pajiste"}
FLAGS = {"ro", "fr", "it", "de", "hu", "bg", "ua"}
TEACH = {"3-4": 70, "5-6": 110, "7-8": 130}
# Lecțiile de dinaintea regulilor de lungime: rămân cum au fost înregistrate.
OLD = set((
    "opuse obiecte vocale corect parti pana5 forme-obiecte comparam adunare inmultire timp en-animale en-culori en-familie "
    "en-mancare en-salut en-scoala anotimpuri locuri romania pamant capitale continente simturi ferma plante hrana corp grupe").split())
EMOJI = re.compile("[\U0001F000-\U0001FAFF\u2600-\u27BF\u2B00-\u2BFF\u23E9-\u23FA](?:\uFE0F)?(?:\u200D[\U0001F000-\U0001FAFF\u2600-\u27BF]\uFE0F?)*")
FREE = set("🟢🔴🔵🟡🟠🟣🟤⚫⚪🟥🟦🟨🟩🟧🟪⬛⬜")


CLOCK = re.compile(r"@ceas (1[0-2]|[1-9]):([0-5]\d)")  # „@ceas 3:30”: un ceas cu ace, desenat de mecanici.js


def signs():
    """Literele și cifrele pe care mecanica „urma” știe să le arate."""
    text = (lectii.ASSETS / "js" / "mecanici.js").read_text(encoding="utf-8")
    return set(re.findall(r'^    "(.)": ', text.split("var SIGNS = {")[1].split("};")[0], re.M))


def minutes(time):
    hour, minute = time.split(":")
    return int(hour) % 12 * 60 + int(minute)


def check_practice(lesson):
    """Ecranele cu mecanică („practica”); câte o verificare pentru fiecare mecanică din mecanici.js."""
    screens = lesson["practica"]
    if not 2 <= len(screens) <= 5:
        yield f"practica: {len(screens)} ecrane (2–5)"
    for n, s in enumerate(screens, 1):
        check = PRACTICE.get(s.get("mec"))
        if not check:
            yield f"practica {n}: mecanică necunoscută „{s.get('mec')}”"
            continue
        if not re.search(r"[.!?:]$", s.get("say", "")) or len(s["say"]) > 95:
            yield f"practica {n}: replica are cel mult 95 de semne și se termină cu punct, !, ? sau :"
        if "en" in s and s["en"] not in [w["en"] for w in lesson.get("words", [])]:
            yield f"practica {n}: „{s['en']}” nu e un cuvânt al lecției, deci nu are voce"
        for problem in check(s):
            yield f"practica {n}: {problem}"


def check_trace(s):
    if not 1 <= len(s.get("semn", "")) <= 2 or set(s["semn"]) - signs():
        yield f"„{s.get('semn')}” nu se poate scrie cu degetul (unul sau două semne din mecanici.js)"


def check_clock(s):
    if not CLOCK.fullmatch(f"@ceas {s.get('ora')}"):
        yield f"ora „{s.get('ora')}” nu e scrisă ca 3:30"
        return
    if "variante" in s:
        if not 2 <= len(s["variante"]) <= 4 or len(set(s["variante"])) != len(s["variante"]) or any(len(x) > 28 for x in s["variante"]):
            yield "2–4 variante diferite, scurte (prima e cea bună)"
        return
    if s.get("pas") not in (5, 15) or not CLOCK.fullmatch(f"@ceas {s.get('start')}"):
        yield "are nevoie de `pas` (5 sau 15) și de `start`"
        return
    way = (minutes(s["ora"]) - minutes(s["start"])) % 720
    if way % s["pas"] or minutes(s["ora"]) % s["pas"] or not 0 < way <= 30:
        yield "de la `start` la `ora` sunt cel mult 30 de minute, înainte: așa, o atingere pe minutul bun duce chiar la ora cerută"


PRACTICE = {"urma": check_trace, "ceas": check_clock}


def icon_codes():
    text = (lectii.ASSETS / "js" / "iconite.js").read_text(encoding="utf-8")
    return set(re.findall(r"\b[0-9a-f]{4,5}(?:-[0-9a-f]{4,5})*\b", text)) & {p.stem for p in ICONS.glob("*.webp")}


def code(emoji):
    return "-".join(f"{ord(c):x}" for c in emoji if c != "\uFE0F")


def label(option):
    """Textul spus sau citit al unei variante, fără imagine."""
    if CLOCK.fullmatch(option):
        return ""
    return EMOJI.sub("", re.sub(r"@[a-z]+", "", option)).strip()


def check(lesson, icons):
    out = []
    age = lesson["age"]
    fail = out.append
    entries = lesson.get("words") or lesson.get("facts") or []
    if bool(lesson.get("words")) == bool(lesson.get("facts")):
        fail("trebuie `facts` sau `words`, nu amândouă")
    if len(entries) not in ((4, 6) if age == "3-4" else (6,)):
        fail(f"{len(entries)} noțiuni (6; la 3–4 ani și 4)")
    if lesson.get("scene") not in SCENES or any(e.get("scene", "pajiste") not in SCENES for e in entries):
        fail("scenă necunoscută")
    if len(lesson["title"]) > 32:
        fail("titlu mai lung de 32 de semne")

    if lesson["subject"] == "engleza" and not re.search(r"engleză|[ăâîșț]", lesson.get("tts") or lesson["title"], re.I):
        fail("titlul englezesc are nevoie de `tts` în română (îl citește vocea română)")

    pictures = [lesson["icon"]]
    for n, e in enumerate(entries, 1):
        pictures.append(e["pic"])
        if lesson.get("words"):
            if not re.fullmatch(r"[A-Za-z][A-Za-z' ]*", e["en"]):
                fail(f"{n}: „{e['en']}” poate avea doar litere, spații și apostrof")
            continue
        pictures += [e.get("askPic", ""), *e["options"]]
        if len(e["teach"]) > TEACH[age]:
            fail(f"{n}: explicația are {len(e['teach'])} semne (cel mult {TEACH[age]})")
        if len(e["ask"]) > (60 if age == "3-4" else 80):
            fail(f"{n}: întrebarea are {len(e['ask'])} semne")
        if not re.search(r"[.!?]$", e["teach"]) or not re.search(r"[.!?]$", e["ask"]):
            fail(f"{n}: replica nu se termină cu punct, ! sau ?")
        if not 2 <= len(e["options"]) <= 4 or len(set(e["options"])) != len(e["options"]):
            fail(f"{n}: trebuie 2–4 variante diferite")
        if len({label(o).lower() for o in e["options"]}) != len(e["options"]) and all(label(o) for o in e["options"]):
            fail(f"{n}: două variante cu același cuvânt")
        if len({EMOJI.search(o) is not None or "@" in o for o in e["options"]}) > 1:
            fail(f"{n}: ori toate variantele au imagine, ori niciuna")
        if any(len(label(o)) > (18 if EMOJI.search(o) else 28) for o in e["options"]):
            fail(f"{n}: o variantă prea lungă pentru buton")
        if age == "3-4" and not all(EMOJI.search(o) or "@" in o for o in e["options"]):
            fail(f"{n}: la 3–4 ani fiecare variantă are imagine")
        right = label(e["options"][0]).lower()
        if len(right) > 3 and re.search(rf"\b{re.escape(right)}\b", e["ask"].lower()):
            fail(f"{n}: întrebarea conține răspunsul")
    if lesson.get("words"):
        for key in ("pic", "en", "ro"):
            if len({e[key] for e in entries}) != len(entries):
                fail(f"două cuvinte au același „{key}”")
    if lesson.get("sort") and lesson.get("order"):
        fail("o singură provocare: sort sau order")
    if lesson.get("sort"):
        groups = lesson["sort"]["groups"]
        items = [i for g in groups for i in g["items"]]
        pictures += [g["name"] for g in groups] + items
        if len(groups) != 2 or any(not 2 <= len(g["items"]) <= 3 for g in groups):
            fail("sort: două coșuri a câte 2–3 lucruri")
        if len(set(items)) != len(items):
            fail("sort: același lucru de două ori")
        if any(len(label(g["name"])) > 18 for g in groups):
            fail("sort: numele coșului are cel mult 18 semne")
    if lesson.get("order"):
        items = lesson["order"]["items"]
        pictures += items
        if not 3 <= len(items) <= 6 or len(set(items)) != len(items):
            fail("order: 3–6 lucruri, toate diferite")
    final = lesson.get("sort") or lesson.get("order")
    if final and len(final["ask"]) > 100:
        fail("provocarea are întrebarea prea lungă")
    if lesson.get("practica"):
        out.extend(check_practice(lesson))
    elif not final and not lesson.get("words"):
        fail("lipsește provocarea de la final (practica, sort sau order)")
    for text in pictures:
        if CLOCK.fullmatch(text):
            continue
        for drawing in re.findall(r"@([a-z]+)", text):
            if drawing not in FLAGS and not (DRAWINGS / f"{drawing}.webp").exists():
                fail(f"desen necunoscut: @{drawing}")
        for emoji in EMOJI.findall(text):
            if emoji not in FREE and code(emoji) not in icons:
                fail(f"fără iconiță 3D: {emoji} ({code(emoji)})")
    return out


def problems(subject=""):
    icons = icon_codes()
    found, english = [], {}
    for path in lectii.subject_files():
        if not path.stem.startswith(subject):
            continue
        for lesson in lectii.read(path)["lectii"]:
            if "ecrane" in lesson:
                continue
            for word in lesson.get("words", []):  # același cuvânt = aceeași înregistrare și aceeași traducere
                if english.setdefault(word["en"], word["ro"]) != word["ro"]:
                    found.append(f"{lesson['id']}: „{word['en']}” are două traduceri: {english[word['en']]} / {word['ro']}")
            if lesson["id"] not in OLD:
                found += [f"{lesson['id']}: {x}" for x in check(lesson, icons)]
    return found


if __name__ == "__main__":
    wrong = problems(sys.argv[1] if len(sys.argv) > 1 else "")
    print("\n".join(wrong) or "[OK]")
    sys.exit(bool(wrong))
