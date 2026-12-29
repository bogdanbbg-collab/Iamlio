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


def spots():
    """Scenele din mecanici.js și locurile lor: {"camera": {"pe-pat", …}, …}."""
    text = (lectii.ASSETS / "js" / "mecanici.js").read_text(encoding="utf-8").split("var SCENES = {")[1].split("\n  };")[0]
    scenes = re.findall(r'^    "?([a-z-]+)"?: \{ w: (.*?)^    \} \}', text, re.M | re.S)
    return {name: set(re.findall(r'^      "([a-z-]+)": \[', body, re.M)) for name, body in scenes}


def check_scene(s):
    if s.get("loc") not in spots().get(s.get("scena"), ()):
        yield f"locul „{s.get('loc')}” nu e în scena „{s.get('scena')}” (vezi SCENES din mecanici.js)"


ROAD = re.compile(r"[.ST\d]")
WAYS = {"sus": (0, -1), "dreapta": (1, 0), "jos": (0, 1), "stanga": (-1, 0)}


def shortest(rows, way, turning):
    """Câte comenzi are cel mai scurt drum de la S la T, fără capetele greșite (cifrele); None dacă nu se poate ajunge."""
    ways = list(WAYS.values())
    start = next((x, y) for y, row in enumerate(rows) for x, c in enumerate(row) if c == "S")
    now, seen, count = {(*start, list(WAYS).index(way))}, set(), 0
    while now:
        if any(rows[y][x] == "T" for x, y, _ in now):
            return count
        seen |= now
        after = set()
        for x, y, w in now:
            turned = {(w + 3) % 4, (w + 1) % 4} if turning else set()
            after |= {(x, y, t) for t in turned}
            for t in ({w} if turning else range(4)):
                to = (x + ways[t][0], y + ways[t][1])
                if 0 <= to[0] < len(rows[0]) and 0 <= to[1] < len(rows) and rows[to[1]][to[0]] in ".ST":
                    after.add((*to, t))
        now, count = after - seen, count + 1
    return None


def check_maze(s):
    rows, signs_ = s.get("harta") or [""], s.get("semne") or {}
    if not 3 <= len(rows) <= 5 or not 3 <= len(rows[0]) <= 5 or len({len(row) for row in rows}) > 1:
        yield "harta are 3–5 rânduri egale, de 3–5 pătrate"
        return
    text = "".join(rows)
    if text.count("S") != 1 or text.count("T") != 1 or not re.fullmatch(r"[.#A-Z\d]+", text):
        yield "harta are o singură plecare (S), o singură sosire (T) și doar semnele . # A–Z 0–9"
        return
    if set(re.sub(r"[.#S]", "", text)) != set(signs_):
        yield "fiecare literă și cifră de pe hartă (în afară de S) are imaginea ei în `semne`, și nimic în plus"
    if s.get("cum") not in ("pasi", "intoarceri", "comenzi") or s.get("spre", "sus") not in WAYS or s.get("cine", "lio") not in ("lio", "masina"):
        yield "`cum` = pasi, intoarceri sau comenzi; `spre` = sus, dreapta, jos, stanga; `cine` = lio sau masina"
        return
    way = shortest(rows, s.get("spre", "sus"), s["cum"] != "pasi")
    if way is None:
        yield "nu există drum de la S la T"
    elif s["cum"] == "comenzi" and not way <= s.get("locuri", 0) <= 8:
        yield f"`locuri` trebuie să fie între {way} (drumul cel mai scurt) și 8"
    same = [c for c in signs_ if c.isdigit() and signs_[c] == signs_.get("T")]
    if same and not re.search(r"stâng|drea?pt", s.get("say", "")) and "en" not in s:
        yield "capetele de drum arată la fel, deci replica trebuie să spună încotro"


def check_rhythm(s):
    beats = s.get("ritm", "")
    if not re.fullmatch(r"[Tt.](?:-?[Tt.]){0,9}", beats) or beats[-1] == ".":
        yield f"ritmul „{beats}”: cel mult 10 bătăi T (tare), t (încet), . (așteaptă), cu câte o pauză -; ultima e a copilului"
    if ("." in beats) != (s.get("prieten") in {f"@{x}" for x in FRIENDS}):
        yield "`prieten` (@lio, @mia, @pufi, @hopi) merge împreună cu bătăile „.”"
    if s.get("numar") and "-" in beats:
        yield "când se numără, ritmul nu are pauze"


def check_breath(s):
    if s.get("forma") not in ("floare", "nor"):
        yield "`forma` e floare sau nor"


def check_fingers(s):
    if s.get("tinta") not in range(11) or s.get("start") not in range(11) or s["tinta"] == s["start"]:
        yield "`tinta` și `start` sunt numere diferite, de la 0 la 10"


def check_market(s):
    goods, notes = s.get("marfa") or [], s.get("bani") or []
    if not 1 <= len(goods) <= 2 or any(not EMOJI.fullmatch(icon) or type(price) is not int or price < 1 for icon, price in goods):
        yield "`marfa`: unul sau două produse, [emoji, preț în lei întregi]"
        return
    if not 2 <= len(notes) <= 4 or notes != sorted(set(notes)) or set(notes) - LEI:
        yield f"`bani`: 2–4 bancnote care există, în ordine ({sorted(LEI)})"
        return
    price = sum(p for _, p in goods)
    goal = s["platit"] - price if "platit" in s else price
    if "platit" in s and s["platit"] not in LEI:
        yield f"nu există o bancnotă de {s['platit']} lei"
    ways = [0] + [99] * max(goal, 0)  # cu câte bancnote se poate face fiecare sumă
    for total in range(1, goal + 1):
        ways[total] = min([ways[total - n] + 1 for n in notes if n <= total] or [99])
    if goal < 1 or ways[goal] > 5:
        yield f"suma de pus ({goal} lei) trebuie să iasă din cel mult 5 bancnote"


def check_cut(s):
    friends = s.get("prieteni") or []
    if s.get("forma") not in ("turta", "pizza") or s.get("parti") not in (2, 4):
        yield "`forma` e turta sau pizza, iar `parti` 2 sau 4"
    elif len(friends) < 2 or set(friends) - FRIENDS or len(set(friends)) != len(friends) or s["parti"] % len(friends):
        yield "`prieteni`: 2–4 dintre lio, mia, pufi, hopi, ca bucățile să ajungă egal la toți"


def check_jumps(s):
    numbers = [s.get(k) for k in ("de", "pas", "pana")]
    if any(type(n) is not int for n in numbers) or s["pas"] == 0 or (s["pana"] - s["de"]) % abs(s["pas"]) or not 3 <= (s["pana"] - s["de"]) // s["pas"] <= 6:
        yield "`de`, `pas`, `pana` sunt numere întregi, iar drumul are 3–6 sărituri egale"
        return
    if min(s["de"], s["pana"]) < 0 or max(s["de"], s["pana"]) > 100:
        yield "numerele sunt între 0 și 100"
    if "lipsa" in s:
        if s["lipsa"] not in range(s["de"] + s["pas"], s["pana"] + s["pas"] // abs(s["pas"]), s["pas"]) or set(s) & {"treapta", "semn"}:
            yield "`lipsa` e unul dintre numerele șirului (nu primul), fără `treapta` și `semn`"
        return
    step = s.get("treapta", 1)
    if step < 1 or s["pas"] < 2 * step or s["pas"] % step or (s["pana"] - s["de"]) // step > 20:
        yield "o săritură trece peste cel puțin o piatră, iar pe drum sunt cel mult 21 de pietre (`treapta`)"
    if not EMOJI.fullmatch(s.get("semn", "")):
        yield "`semn` e emoji-ul de la capătul drumului"


SENTENCE = re.compile(r"[A-ZĂÂÎȘȚ][^.?!]*[^\s.?!][.?!]")


def check_train(s):
    text, signs = s.get("fraza", ""), s.get("finaluri", [])
    if not SENTENCE.fullmatch(text) or not 3 <= len(text.split(" ")) <= 6 or any(len(w) > 12 for w in text[:-1].split(" ")):
        yield "`fraza` are 3–6 cuvinte de cel mult 12 litere, începe cu literă mare și se termină cu . ? sau !"
        return
    if len(set(text.split(" "))) != len(text.split(" ")):
        yield "un cuvânt apare de două ori în propoziție"
    if signs and (text[-1] not in signs or set(signs) - set(".?!") or len(set(signs)) != len(signs)):
        yield "`finaluri`: semnul propoziției și, dacă se alege, altele dintre . ? !"
    if any(x == text or sorted(x[:-1].split(" ")) != sorted(text[:-1].split(" ")) or x[-1] != text[-1] for x in s.get("altele", [])):
        yield "`altele` au aceleași cuvinte și același semn, în altă ordine"
    if text in s.get("say", ""):
        yield "replica spune chiar propoziția"


FRIENDS = {"lio", "mia", "pufi", "hopi"}
LEI = {1, 5, 10, 20, 50, 100}  # bancnotele desenate de mecanici.js; toate există (BNR, emisiunea 2026)
PRACTICE = {"urma": check_trace, "ceas": check_clock, "scena": check_scene, "labirint": check_maze,
            "ritm": check_rhythm, "sufla": check_breath, "degete": check_fingers, "piata": check_market, "taie": check_cut,
            "salturi": check_jumps, "tren": check_train}


def made(text):
    """Imaginile desenate de cod: un ceas, bancnote („@bani 5 1”), două palme („@degete 7”), o formă („@forma stea galben mic”)."""
    if text.startswith("@bani "):
        values = text[6:].split(" ")
        return len(values) <= 4 and all(v.isdigit() and int(v) in LEI for v in values)
    return bool(CLOCK.fullmatch(text) or re.fullmatch(r"@degete (\d|10)", text)
                or re.fullmatch(r"@forma (cerc|patrat|triunghi|stea|inima)( rosu| galben| albastru| verde| mov)?( mic| mijlociu)?", text))


def icon_codes():
    text = (lectii.ASSETS / "js" / "iconite.js").read_text(encoding="utf-8")
    return set(re.findall(r"\b[0-9a-f]{4,5}(?:-[0-9a-f]{4,5})*\b", text)) & {p.stem for p in ICONS.glob("*.webp")}


def code(emoji):
    return "-".join(f"{ord(c):x}" for c in emoji if c != "\uFE0F")


def label(option):
    """Textul spus sau citit al unei variante, fără imagine."""
    if made(option):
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
        pictures += [s["pic"] for s in lesson["practica"] if "pic" in s] + [m[0] for s in lesson["practica"] for m in s.get("marfa", [])]
        out.extend(check_practice(lesson))
        pictures += [sign for s in lesson["practica"] for sign in s.get("semne", {}).values()]
    elif not final and not lesson.get("words"):
        fail("lipsește provocarea de la final (practica, sort sau order)")
    for text in pictures:
        if made(text):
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
