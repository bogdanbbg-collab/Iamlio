#!/usr/bin/env python3
"""Verifică lecțiile obișnuite (`facts` sau `words`) din public/assets/lectii/: formatul, lungimea replicilor, imaginile,
variantele. Nu poate judeca dacă o afirmație e adevărată; asta o fac verificatorii.

    python3 scripts/verifica_lectii.py               toate lecțiile
    python3 scripts/verifica_lectii.py engleza       doar o materie
"""

import re
import sys
from collections import Counter
from itertools import combinations
from pathlib import Path

import lectii
import sunete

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
        check = {**PRACTICE, **BORROWED}.get(s.get("mec"))
        if not check:
            yield f"practica {n}: mecanică necunoscută „{s.get('mec')}”"
            continue
        if not re.search(r"[.!?:]$", s.get("say", "")) or len(s["say"]) > 95:
            yield f"practica {n}: replica are cel mult 95 de semne și se termină cu punct, !, ? sau :"
        if "en" in s and s["en"] not in [w["en"] for w in lesson.get("words", [])]:
            yield f"practica {n}: „{s['en']}” nu e un cuvânt al lecției, deci nu are voce"
        for problem in check(s):
            yield f"practica {n}: {problem}"


def roads():
    """Drumurile fără litere ale mecanicii „urma” (`drum`)."""
    text = (lectii.ASSETS / "js" / "mecanici.js").read_text(encoding="utf-8")
    return set(re.findall(r'^    "([a-z]+)": ', text.split("var ROADS = {")[1].split("};")[0], re.M))


def check_trace(s):
    if s.get("ajutor") not in (None, "punct", "memorie"):
        yield "`ajutor` e punct sau memorie; fără el, se văd săgeata și punctele"
    if "drum" in s:
        if s["drum"] not in roads() or "semn" in s or "ajutor" in s or not s.get("cine") or bool(s.get("spre")) == s["drum"].startswith("colt"):
            yield "un drum: `drum` din ROADS (mecanici.js), `cine` merge și `spre` ce (la colțurile gurii, fără `spre`), fără `semn` și `ajutor`"
        return
    if not 1 <= len(s.get("semn", "")) <= 2 or set(s["semn"]) - signs():
        yield f"„{s.get('semn')}” nu se poate scrie cu degetul (unul sau două semne din mecanici.js)"


def check_clock(s):
    if "ceasuri" in s:
        if not 2 <= len(s["ceasuri"]) <= 4 or len(set(s["ceasuri"])) != len(s["ceasuri"]) or not all(CLOCK.fullmatch(f"@ceas {x}") for x in s["ceasuri"]):
            yield "`ceasuri`: 2–4 ore diferite, scrise ca 3:30 (prima e cea bună)"
        return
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
    if "cine" in s and (s["cine"] not in FRIENDS or s.get("scena") not in ("camera", "odaie", "curte")):
        yield "`cine` (lio, mia, pufi, hopi) se ascunde doar în camera, odaie sau curte"


WAYS = {"sus": (0, -1), "dreapta": (1, 0), "jos": (0, 1), "stanga": (-1, 0)}


def move(rows, state, command, wanted=""):
    """Unde ajunge după o comandă (inainte, stanga, dreapta sau, la „pasi”, o direcție 0–3); None = drum închis. Starea: x, y, direcția, câte
    litere din `wanted` a strâns; sosirea se deschide după ultima."""
    x, y, way, got = state
    if command in ("stanga", "dreapta"):
        return x, y, (way + (3 if command == "stanga" else 1)) % 4, got
    way = way if command == "inainte" else command
    x, y = x + list(WAYS.values())[way][0], y + list(WAYS.values())[way][1]
    here = rows[y][x] if 0 <= y < len(rows) and 0 <= x < len(rows[0]) else "#"
    got += got < len(wanted) and here == wanted[got]
    return (x, y, way, got) if re.fullmatch(r"[.STa-z\d]", here) and (here != "T" or got == len(wanted)) else None


def start_of(rows, way):
    return next((x, y, list(WAYS).index(way), 0) for y, row in enumerate(rows) for x, c in enumerate(row) if c == "S")


def shortest(rows, way, turning, wanted=""):
    """Câte comenzi are cel mai scurt drum de la S la T, fără capetele greșite (cifrele); None dacă nu se poate ajunge."""
    now, seen, count = {start_of(rows, way)}, set(), 0
    while now:
        if any(rows[y][x] == "T" for x, y, *_ in now):
            return count
        seen |= now
        after = {move(rows, state, c, wanted) for state in now for c in (("inainte", "stanga", "dreapta") if turning else range(4))}
        now, count = {t for t in after if t and not rows[t[1]][t[0]].isdigit()} - seen, count + 1
    return None


def arrives(rows, way, plan):
    """Ajunge șirul acesta de comenzi la T? Lio se oprește la primul drum închis, iar la T, chiar dacă au mai rămas comenzi."""
    state = start_of(rows, way)
    for command in plan:
        state = move(rows, state, command)
        if not state or rows[state[1]][state[0]].isdigit():
            return False
        if rows[state[1]][state[0]] == "T":
            return True
    return False


def check_maze(s):
    rows, signs_ = s.get("harta") or [""], s.get("semne") or {}
    if not 3 <= len(rows) <= 5 or not 3 <= len(rows[0]) <= 5 or len({len(row) for row in rows}) > 1:
        yield "harta are 3–5 rânduri egale, de 3–5 pătrate"
        return
    text = "".join(rows)
    if text.count("S") != 1 or text.count("T") != 1 or not re.fullmatch(r"[.#A-Za-z\d]+", text):
        yield "harta are o singură plecare (S), o singură sosire (T) și doar semnele . # A–Z 0–9"
        return
    if set(re.sub(r"[.#Sa-z]", "", text)) != set(signs_):
        yield "fiecare literă și cifră de pe hartă (în afară de S) are imaginea ei în `semne`, și nimic în plus"
    seen_from_above = s.get("cum") != "pasi"
    if s.get("cum") not in ("pasi", "intoarceri", "comenzi") or s.get("spre", "sus") not in WAYS or \
            s.get("cine", "lio") not in ({"lio", "masina"} if seen_from_above else FRIENDS):
        yield "`cum` = pasi, intoarceri sau comenzi; `spre` = sus, dreapta, jos, stanga; `cine` = lio sau masina (la pasi: lio, mia, pufi, hopi)"
        return
    wanted = s.get("aduna", "").lower()
    if sorted(re.sub(r"[^a-z]", "", text)) != sorted(wanted) or len(set(wanted)) != len(wanted) or "aduna" in s and not 2 <= len(wanted) <= 5:
        yield "`aduna`: 2–5 litere diferite, fiecare o singură dată pe hartă, scrisă mic"
        return
    if s.get("decor", "mare") != "mare" or "decor" in s and not seen_from_above:
        yield "`decor`: doar „mare”, la intoarceri sau comenzi (Lio stă în barcă)"
    way = shortest(rows, s.get("spre", "sus"), seen_from_above, wanted)
    if way is None:
        yield "nu există drum de la S la T"
    elif s["cum"] == "comenzi" and not way <= s.get("locuri", 0) <= 8:
        yield f"`locuri` trebuie să fie între {way} (drumul cel mai scurt) și 8"
    if "plan" in s and (s["cum"] != "comenzi" or not 1 <= len(s["plan"]) <= s.get("locuri", 0) or set(s["plan"]) - {"inainte", "stanga", "dreapta"}
                        or arrives(rows, s.get("spre", "sus"), s["plan"])):
        yield "`plan`: comenzi care încap în șir, dar nu ajung la sosire (copilul le repară)"
    same = [c for c in signs_ if c.isdigit() and signs_[c] == signs_.get("T")]
    if same and not re.search(r"stâng|drea?pt", s.get("say", "")) and "en" not in s:
        yield "capetele de drum arată la fel, deci replica trebuie să spună încotro"


def check_rhythm(s):
    beats = s.get("ritm", "")
    if not re.fullmatch(r"[Tt.](?:-?[Tt.]){0,9}", beats) or beats[-1] == ".":
        yield f"ritmul „{beats}”: cel mult 10 bătăi T (tare), t (încet), . (așteaptă), cu câte o pauză -; ultima e a copilului"
    if ("." in beats) != (s.get("prieten") in {f"@{x}" for x in FRIENDS}):
        yield "`prieten` (@lio, @mia, @pufi, @hopi) merge împreună cu bătăile „.”"
    if s.get("tacere") and ("-" not in beats or "." in beats):
        yield "`tacere` merge doar la un ritm cu pauze, fără prieten"
    if s.get("numar") and "-" in beats:
        yield "când se numără, ritmul nu are pauze"


def check_breath(s):
    if s.get("forma") not in ("floare", "nor"):
        yield "`forma` e floare sau nor"


def check_fingers(s):
    if s.get("tinta") not in range(11) or s.get("start") not in range(11) or s["tinta"] == s["start"]:
        yield "`tinta` și `start` sunt numere diferite, de la 0 la 10"


def check_market(s):
    if "buget" in s:
        prices = [m[1] for m in s.get("marfa") or [] if len(m) == 3 and m[2] and EMOJI.fullmatch(m[0]) and type(m[1]) is int and m[1] > 0]
        if not 3 <= len(prices) <= 4 or len(prices) != len(s["marfa"]) or not 2 <= s.get("cate", 0) < len(prices):
            yield "la `buget`: 3–4 produse [emoji, preț, nume], din care se aleg `cate` (cel puțin două, nu toate)"
        elif sum(sum(c) == s["buget"] for c in combinations(prices, s["cate"])) != 1:
            yield f"trebuie exact o alegere de {s['cate']} produse care costă {s['buget']} lei"
        return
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


def check_read(s):
    wagons, options, done = s.get("vagoane", []), s.get("variante", []), s.get("gata", "")
    if "vagoane" in s and (not 2 <= len(wagons) <= 4 or any(not re.fullmatch(r"[A-Za-zĂÂÎȘȚăâîșț]{1,3}", w) for w in wagons)):
        yield "`vagoane`: 2–4 litere sau silabe de cel mult 3 litere, în ordinea citirii"
    if not wagons and not options:
        yield "are nevoie de `vagoane`, de `variante` sau de amândouă"
    if options:
        pictures = [bool(EMOJI.match(o)) for o in options]
        if not 2 <= len(options) <= 3 or len(set(options)) != len(options) or len(set(pictures)) > 1:
            yield "`variante`: 2–3, diferite, toate cu imagine sau toate scrise (prima e cea bună)"
        elif pictures[0] and any(not label(o) or len(EMOJI.findall(o)) > 2 for o in options):
            yield "o variantă cu imagine are una sau două imagini și numele ei, pentru cititoarele de ecran"
        elif any(len(o) > 28 for o in options) and not pictures[0]:
            yield "o variantă scrisă are cel mult 28 de semne"
    if not re.search(r"[.!?]$", done) or len(done) > 95:
        yield "`gata`: ce se aude după ce a citit, cel mult 95 de semne"
    word = "".join(wagons).lower()
    if word and re.search(rf"\b{word}\b", s.get("say", "").lower()):
        yield f"replica spune „{word}” înainte să îl citească copilul"
    if word and not re.search(rf"\b{word}\b", done.lower()):
        yield f"`gata` nu spune ce scrie pe tren („{word}”)"


def check_sound(name, options):
    """Un sunet adevărat și variantele lui: „🌧️ ploaia”. Cele care se pot confunda la ureche nu stau împreună."""
    if name not in sunete.SOUNDS:
        yield f"sunet necunoscut: „{name}” (vezi SOUNDS din scripts/sunete.py)"
        return
    if not (lectii.AUDIO_DIR / "sunete" / lectii.VOICE / f"sunet-{name}.mp3").exists():
        yield f"„{name}” nu are fișier: rulează python3 scripts/sunete.py"
    icons = [option.split(" ")[0] for option in options]
    if SOUND_ICONS[name] != icons[0]:
        yield f"„{name}” se arată cu {SOUND_ICONS[name]}, prima variantă"
    if any(name in group and SOUND_ICONS[other] in icons for group in sunete.ALIKE for other in group - {name}):
        yield f"o variantă sună aproape ca „{name}” (ALIKE din scripts/sunete.py)"


def check_listening(s):
    options = s.get("variante") or []
    if ("sunet" in s) == ("en" in s) or not 2 <= len(options) <= 4 or len(set(options)) != len(options):
        yield "`sunet` sau `en`, nu amândouă, și 2–4 `variante` diferite (prima e cea bună)"
    elif "sunet" in s:
        if not all(EMOJI.match(x) and label(x) for x in options):
            yield "la un sunet, fiecare variantă are imagine și nume"
        yield from check_sound(s["sunet"], options)
    elif options[0] != s["en"]:
        yield "prima variantă e chiar cuvântul care se aude"
    if "sunet" in s or "gata" in s:
        if not re.search(r"[.!?]$", s.get("gata", "")) or len(s["gata"]) > 95:
            yield "`gata`: ce a fost sunetul („Da, e trenul!”), cel mult 95 de semne"


def check_street(s):
    """Copilul nu trece niciodată singur (perechea e în desen), iar din ecran trebuie să se poată ieși cu bine."""
    known = {"semafor": ("rosu", "verde", "clipeste"), "vine": ("stanga", "dreapta", "iar"), "cum": ("incetineste", "trece"),
             "capcana": ("minge", "telefon", "casti", "parcata")}
    for field, values in known.items():
        if field in s and s[field] not in values:
            yield f"`{field}` e {', '.join(values[:-1])} sau {values[-1]}"
    if set(s) - {"mec", "say", "gata", "masina", "spre", "mana", "numai", "ajutor", *known} or any(s.get(k, True) is not True for k in ("mana", "numai", "ajutor")):
        yield "câmpurile sunt semafor, vine, cum, masina, spre, capcana, mana, numai, ajutor (ultimele trei: true)"
    if ("cum" in s or "masina" in s) and "vine" not in s:
        yield "`cum` și `masina` sunt ale mașinii care vine: au nevoie de `vine`"
    if s.get("cum") == "trece" and "semafor" in s:
        yield "la verdele pietonilor, mașina se oprește; `trece` e doar fără semafor"
    if s.get("masina", "🚗") not in CARS_LEFT:
        yield f"`masina` e una dintre {' '.join(CARS_LEFT)}"
    if not EMOJI.fullmatch(s.get("spre", "")):
        yield "`spre` e emoji-ul locului de dincolo de stradă"
    if s.get("mana") and "capcana" in s:
        yield "`mana` nu merge cu `capcana`: Lio e întâi de mână"
    if s.get("numai") and (not s.get("mana") or set(s) & set(known)):
        yield "`numai` = doar îi dă mâna bunicului: merge cu `mana`, fără semafor, mașini sau capcane"


CARS_LEFT = ("🚗", "🚙", "🚕", "🚌", "🚚", "🚐")  # iconițele care privesc spre stânga


SOUND_ICONS = {"ploaie": "🌧️", "sonerie": "🔔", "claxon": "🚗", "ceas": "⏰", "usa": "🚪", "toba": "🥁", "sirena": "🚒", "tren": "🚂", "pasare": "🐦"}
FRIENDS = {"lio", "mia", "pufi", "hopi"}
LEI = {1, 5, 10, 20, 50, 100}  # bancnotele desenate de mecanici.js; toate există (BNR, emisiunea 2026)
def check_pairs(s):
    pairs = s.get("intelesuri", [])
    if not 2 <= len(pairs) <= 3 or any(len(p) != 3 or not all(p) for p in pairs):
        yield "`intelesuri`: 2 sau 3 perechi [imaginea, ce înseamnă, ce se vede în ea]"
        return
    if any(len({p[i] for p in pairs}) != len(pairs) for i in range(3)) or any(len(p[1]) > 24 or p[1].lower() in p[2].lower() for p in pairs):
        yield "fiecare imagine are înțelesul ei, de cel mult 24 de semne, iar descrierea ei nu îl spune"


def check_scale(s):
    if any(len(s.get(k, [])) != 2 or not all(s[k]) for k in ("greu", "usor")) or s["greu"] == s["usor"]:
        yield "`greu` și `usor` = [imaginea (cu „_” în față: desenată mai mică), numele articulat]"


# felurile de runde ale jocurilor (runde.js) folosite și ca ecran de lecție; în jocuri au regulile lor, în verifica_jocuri.py
BORROWED = {"perechi": check_pairs}
PRACTICE = {"cantar": check_scale, "urma": check_trace, "ceas": check_clock, "scena": check_scene, "labirint": check_maze,
            "ritm": check_rhythm, "sufla": check_breath, "degete": check_fingers, "piata": check_market, "taie": check_cut,
            "salturi": check_jumps, "tren": check_train, "citeste": check_read, "asculta": check_listening, "strada": check_street}


def made(text):
    """Imaginile desenate de cod: un ceas, bancnote („@bani 5 1”), două palme („@degete 7”), o formă („@forma stea galben mic”)."""
    if text.startswith("@bani "):
        values = text[6:].split(" ")
        return len(values) <= 4 and all(v.isdigit() and int(v) in LEI for v in values)
    return bool(CLOCK.fullmatch(text) or re.fullmatch(r"@degete (\d|10)( ascunse)?", text)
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
        if lesson["id"] != "en-zile" or len(entries) != 7:  # săptămâna are șapte zile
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
            shown = e.get("scris", e["en"])
            if re.sub(r"[^a-z']", "", shown.lower()) != re.sub(r"[^a-z']", "", e["en"].lower()) or "scris" in e and shown == e["en"]:
                fail(f"{n}: `scris` e „{e['en']}”, dar cu literă mare sau cu semnele de punctuație")
            if e["ro"][0].isupper() and not shown[0].isupper():
                fail(f"{n}: „{shown}” e o propoziție, deci se scrie cu literă mare (`scris`)")
            if "nota" in e and (not re.search(r"[.!?]$", e["nota"]) or len(e["nota"]) > 60):
                fail(f"{n}: `nota` are cel mult 60 de semne și se termină cu punct, ! sau ?")
            if "grup" in e and shown.count(e["grup"]) != 1:
                fail(f"{n}: `grup` = literele care se citesc împreună, o singură dată în „{shown}”")
            continue
        if "sunet" in e:
            out.extend(f"{n}: {x}" for x in check_sound(e["sunet"], e["options"]))
            if "askPic" in e:
                fail(f"{n}: la întrebare se ascultă, nu se arată (`askPic`)")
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
        if "citit" in e and (e["citit"] is not True or age == "3-4" or any(EMOJI.search(o) or "@" in o for o in e["options"])):
            fail(f"{n}: `citit`: true = variante scrise pe care copilul le citește singur (nu la 3–4 ani)")
        right = label(e["options"][0]).lower()
        if "gata" in e and (not re.search(r"[.!?]$", e["gata"]) or len(e["gata"]) > 95):
            fail(f"{n}: `gata`: ce se aude după răspuns, cel mult 95 de semne")
        if e.get("citit") and not re.search(rf"\b{re.escape(right.rstrip('.!?'))}\b", e.get("gata", "").lower()):
            fail(f"{n}: la `citit`, `gata` spune cuvântul citit („{right}”)")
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
        for word in lectii.sorted_words(lesson):
            if word not in {w["en"] for x in lectii.all_lessons()["lectii"] for w in x.get("words") or []}:
                fail(f"sort: „{word}” nu e un cuvânt predat, deci nu are voce")
        if len(lesson["sort"].get("scris", "")) > 60:
            fail("sort: `scris` (ce se vede în balon) are cel mult 60 de semne")
    if lesson.get("order"):
        items = lesson["order"]["items"]
        pictures += items
        if not 3 <= len(items) <= 6 or len(set(items)) != len(items):
            fail("order: 3–6 lucruri, toate diferite")
    final = lesson.get("sort") or lesson.get("order")
    if final and len(final["ask"]) > 100:
        fail("provocarea are întrebarea prea lungă")
    if lesson.get("practica"):
        pictures += [s["pic"] for s in lesson["practica"] if "pic" in s] + [x for s in lesson["practica"] if "sunet" in s for x in s["variante"]] + [m[0] for s in lesson["practica"] for m in s.get("marfa", [])]
        pictures += [s[k][0] for s in lesson["practica"] if s["mec"] == "cantar" for k in ("greu", "usor")]
        pictures += [p[0] for s in lesson["practica"] for p in s.get("intelesuri", [])] + [s[k] for s in lesson["practica"] for k in ("cine", "spre", "masina") if s["mec"] in ("urma", "strada") and k in s]
        out.extend(check_practice(lesson))
        reading = [o for s in lesson["practica"] if s.get("mec") == "citeste" for o in s.get("variante", [])]
        pictures += reading
        if age != "7-8" and not all(EMOJI.match(o) for o in reading):
            fail("practica: sub 7 ani, variantele de la „citeste” au imagine")
        pictures += [sign for s in lesson["practica"] for sign in s.get("semne", {}).values()]
    elif not final and not lesson.get("words"):
        fail("lipsește provocarea de la final (practica, sort sau order)")
    if "parinti" in lesson:
        out.extend(f"parinti: {x}" for x in check_parents(lesson["parinti"]))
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


def check_parents(card):
    """„Faceți lecția împreună”, de la sfârșitul unei lecții de siguranță: ce vorbiți acasă și numerele oficiale (NUMBERS din parinti.js)."""
    if set(card) - {"vorbiti", "numere"}:
        yield "doar `vorbiti` și `numere`"
    talk = card.get("vorbiti", [])
    if not 1 <= len(talk) <= 3 or any(len(t) > 130 or not re.search(r"[.!?]$", t) for t in talk):
        yield "`vorbiti`: 1–3 îndemnuri, de cel mult 130 de semne, terminate cu punct, ! sau ?"
    if set(card.get("numere", [])) - {"112", "119", "116111"}:
        yield "`numere`: numai 112, 119 și 116111"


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
