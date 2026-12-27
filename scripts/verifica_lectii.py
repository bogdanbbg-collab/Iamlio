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


def icon_codes():
    text = (lectii.ASSETS / "js" / "iconite.js").read_text(encoding="utf-8")
    return set(re.findall(r"\b[0-9a-f]{4,5}(?:-[0-9a-f]{4,5})*\b", text)) & {p.stem for p in ICONS.glob("*.webp")}


def code(emoji):
    return "-".join(f"{ord(c):x}" for c in emoji if c != "\uFE0F")


def label(option):
    """Textul spus sau citit al unei variante, fără imagine."""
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
    if not final and not lesson.get("words"):
        fail("lipsește provocarea de la final (sort sau order)")
    for text in pictures:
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
