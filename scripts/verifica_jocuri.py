#!/usr/bin/env python3
"""Verifică jocurile pe niveluri scrise de mână (public/assets/jocuri/<joc>.json): trei niveluri a câte cinci runde, un singur
răspuns bun, nimic care seamănă în aceeași rundă, imagini care există, replici cu text. Cum se scrie un joc:
planificare/jocuri/SPEC.md. Nu poate judeca dacă un enunț e adevărat sau frumos; asta o fac verificatorii.

    python3 scripts/verifica_jocuri.py            toate jocurile
    python3 scripts/verifica_jocuri.py toba       doar unul
"""

import re
import sys
from functools import lru_cache

import lectii
from verifica_lectii import DRAWINGS, EMOJI, FLAGS, FREE, ICONS, PRACTICE, SCENES, code, icon_codes, made

LEVELS, ROUNDS = 3, 5
# Jocurile de dinaintea nivelurilor: stelele lor vechi sunt ale nivelului 1. Lista e închisă; un joc nou nu primește `vechi`.
OLD = {"hraneste", "animale", "forme", "litere", "numara", "perechi", "cuvinte", "socoteste", "urmeaza"}
SHAPE = re.compile(r"@forma (cerc|patrat|triunghi|stea|inima)(?: (rosu|galben|albastru|verde|mov))?(?: (mic|mijlociu))?")


def alike(ids, groups):
    """Perechile din `ids` care seamănă."""
    return [(a, b) for i, a in enumerate(ids) for b in ids[i + 1:] if any(a in g and b in g for g in groups)]


def enough(wanted, pool, count, game):
    """Ajung lucrurile care nu seamănă între ele pentru `count` variante? (Fiecare lucru e în cel mult un grup din `seamana`.)"""
    groups = game.get("seamana", [])
    left = [x for x in pool if x not in wanted and not any(alike([w, x], groups) for w in wanted)]
    kinds = {next((i for i, g in enumerate(groups) if x in g), x) for x in left}
    return len(wanted) + len(kinds) >= count


def unknown(ids, game):
    return [x for x in ids if x not in game.get("lucruri", {})]


def check_feed(r, game, text):
    wanted, pool = r.get("vrea", []), r.get("din", list(game.get("lucruri", {})))
    if unknown(wanted + pool, game):
        yield f"nu sunt în `lucruri`: {unknown(wanted + pool, game)}"
        return
    if not 1 <= len(wanted) <= 2 or len(set(wanted)) != len(wanted) or not len(wanted) < r.get("cate", 0) <= 4:
        yield "`vrea` are unul sau două lucruri, iar `cate` e mai mare decât ele, cel mult 4"
    if (len(wanted) == 2) != ("apoi" in r):
        yield "`apoi` e replica dintre primul și al doilea lucru: e nevoie de ea doar când sunt două"
    if alike(wanted, game.get("seamana", [])) or not enough(wanted, pool, r.get("cate", 0), game):
        yield "lucrurile seamănă între ele sau nu ajung"
    if any(game["lucruri"][x][1] not in text for x in wanted):
        yield "replica nu spune ce vrea Lio"


def check_choose(r, game, text):
    words = game.get("lucruri", {})
    right, wrong, count = r.get("buna"), r.get("rele", list(words)), r.get("cate", 0)
    if not right or not 2 <= count <= 4:
        yield "are nevoie de `buna` și de `cate` (2–4)"
        return
    if right in r.get("rele", []) or len(set(wrong)) != len(wrong):
        yield "răspunsul bun e și printre cele greșite, sau o variantă apare de două ori"
    if len({x in words for x in [right, *wrong]}) > 1:
        yield "ori toate variantele sunt din `lucruri`, ori niciuna"
    if not enough([right], wrong, count, game):
        yield f"nu ajung variante care să nu semene ({count})"
    if "umbra" in r:
        if r["umbra"] not in ("sus", "jos") or "pic" in r or unknown([right, *wrong], game):
            yield "`umbra` e sus sau jos, fără `pic`, cu variante din `lucruri`"
        else:
            yield from same_shadow([right, *wrong], game)
    if "lipsa" in r:
        whole = r["lipsa"].replace("_", right)
        if r["lipsa"].count("_") != 1 or any(len(x) != 1 for x in [right, *wrong]) or not r.get("pic"):
            yield "`lipsa`: cuvântul cu un singur „_” în locul literei, cu `pic` și variante de câte o literă"
        elif whole.lower() in text.lower():
            yield f"replica spune chiar cuvântul „{whole}”"
    ask = re.search(r"literă (începe|se termină) cuvântul (\w+)\?", text)
    if ask and ask[2][0 if ask[1] == "începe" else -1].upper() != right:
        yield f"„{ask[2]}” nu {ask[1]} cu {right}"


SHADOWS = 0.12  # cât din cele două umbre, puse una peste alta, trebuie să difere ca un copil să le deosebească sigur


@lru_cache(maxsize=None)
def silhouette(emoji):
    """Umbra unei iconițe, mică: ce e plin (1) și ce e gol (0)."""
    from PIL import Image

    with Image.open(ICONS / f"{code(emoji)}.webp") as image:
        return [a > 127 for a in image.convert("RGBA").getchannel("A").resize((48, 48)).tobytes()]


def same_shadow(ids, game):
    """Umbrele care nu se pot deosebi sigur (🐻 și 🐼 au aceeași umbră)."""
    pictures = {x: game["lucruri"][x][0] for x in ids}
    drawn = {x: silhouette(p) for x, p in pictures.items() if EMOJI.fullmatch(p) and (ICONS / f"{code(p)}.webp").exists()}
    for i, a in enumerate(drawn):
        for b in list(drawn)[i + 1:]:
            both, either = (sum(f(x, y) for x, y in zip(drawn[a], drawn[b])) for f in (lambda x, y: x and y, lambda x, y: x or y))
            if 1 - both / either < SHADOWS:
                yield f"umbrele seamănă prea mult: {a} și {b}"


def check_place(r, game, text):
    items, words = r.get("piese", []), game.get("lucruri", {})
    if unknown(items, game):
        yield f"nu sunt în `lucruri`: {unknown(items, game)}"
        return
    if not 2 <= len(items) <= 4 or len(set(items)) != len(items) or r.get("casa") not in ("umbra", "cos"):
        yield "`piese` are 2–4 lucruri diferite, iar `casa` e umbra sau cos"
        return
    pictures = [words[x][0] for x in items]
    if r["casa"] == "cos":
        homes = [SHAPE.fullmatch(p) and SHAPE.fullmatch(p)[2] for p in pictures]  # coșul are culoarea piesei
    else:
        homes = [re.sub(r" (rosu|galben|albastru|verde|mov)", "", p) for p in pictures]  # umbra nu are culoare
    if None in homes or len(set(homes)) != len(homes) or alike(items, game.get("seamana", [])):
        yield "două locuri arată la fel, deci nu se vede unde merge piesa"
    elif r["casa"] == "umbra":
        yield from same_shadow(items, game)


BOX_COLORS = {"rosu": ("@mingerosie", "🚗", "@cubrosu"), "albastru": ("@mingealbastra", "🚙", "@cubalbastru"),
              "galben": ("@mingegalbena", "🚕", "@cubgalben")}  # ce are, fără îndoială, o singură culoare


def check_boxes(r, game, text):
    words, before = game.get("lucruri", {}), None
    if ("altfel" in r) != ("apoi" in r):
        yield "`altfel` (a doua regulă) merge împreună cu `apoi`, replica ei"
    for boxes in [r.get("cutii", [])] + ([r["altfel"]] if "altfel" in r else []):
        things = [x for b in boxes for x in b.get("ce", [])]
        signs = [b["semn"] for b in boxes if "semn" in b]
        if unknown(things + signs, game):
            yield f"nu sunt în `lucruri`: {unknown(things + signs, game)}"
            return
        if not 2 <= len(boxes) <= 3 or not 3 <= len(things) <= 6 or any(not 1 <= len(b.get("ce", [])) <= 3 for b in boxes):
            yield "2–3 cutii, cu 3–6 lucruri în total, cel mult trei într-o cutie"
        if len(set(things)) != len(things) or len({words[x][0] for x in things}) != len(things):
            yield "un lucru apare de două ori"
        if len(signs) not in (0, len(boxes)) or len({b.get("semn") or b.get("culoare") for b in boxes}) != len(boxes):
            yield "fiecare cutie are semnul ei, iar toate sunt ori cu `semn`, ori cu `culoare`"
        for b in boxes:
            if "culoare" in b and any(words[x][0] not in BOX_COLORS.get(b["culoare"], "") for x in b["ce"]):
                yield f"în cutia „{b['culoare']}” e ceva de altă culoare"
        if before is not None:
            if sorted(things) != sorted(x for b in before for x in b["ce"]):
                yield "la a doua regulă sunt alte lucruri"
            if {frozenset(b["ce"]) for b in boxes} == {frozenset(b["ce"]) for b in before} or ("culoare" in boxes[0]) == ("culoare" in before[0]):
                yield "a doua regulă trebuie să fie alta: întâi culoarea, apoi felul (sau invers)"
        before = boxes


PAGE = re.compile(r"stories/([a-z0-9-]+)/images/[a-z0-9-]+\.webp")


def check_puzzle(r, game, text):
    page = PAGE.fullmatch(r.get("poza", ""))
    if not page or not (lectii.ROOT / "public" / page[0]).is_file():
        yield f"imaginea „{r.get('poza')}” nu există (stories/<poveste>/images/pagina-01.webp)"
        return
    story = lectii.read(lectii.ROOT / "public" / "stories" / page[1] / "story.json", {})
    if story.get("verified") is False or story.get("approved") is not None:
        yield f"povestea „{page[1]}” nu e publicată sau e personalizată"
    columns, rows = r.get("coloane", 0), r.get("randuri", 0)
    if not 2 <= columns <= 3 or not 1 <= rows <= 3 or rows > columns:
        yield "`coloane` e 2 sau 3, iar `randuri` de la 1 la 3, cel mult câte coloane: 2, 3, 4, 6 sau 9 piese"

FINGER = 102  # în unitățile tabloului (600 x 400): cât are cel puțin locul unei diferențe, ca pe cel mai mic telefon să fie de 44 px
THING = {"pic", "nume", "x", "y", "h", "lat", "sus", "intors", "culoare", "rotit"}


def picture_path(pic):
    return DRAWINGS / f"{pic[1:]}.webp" if pic.startswith("@") else ICONS / f"{code(pic)}.webp"


def check_thing(x, icons):
    from PIL import Image

    if set(x) - THING or not {"pic", "nume", "x", "y", "h"} <= set(x):
        yield f"„{x.get('nume')}”: câmpurile sunt pic, nume, x, y, h și, la nevoie, lat, sus, intors, culoare, rotit"
        return
    wrong = list(missing(x["pic"], icons))
    if wrong or not picture_path(x["pic"]).exists():
        yield from wrong or [f"imaginea „{x['pic']}” nu există"]
        return
    with Image.open(picture_path(x["pic"])) as image:
        ratio = image.width / image.height
    if abs(ratio - x.get("lat", 1)) > 0.05:
        yield f"„{x['nume']}”: `lat` trebuie să fie {ratio:.2f}, cât imaginea"
    half = x["h"] * x.get("lat", 1) / 2
    if x["x"] - half < -30 or x["x"] + half > 630 or x["y"] - x["h"] < 0 or x["y"] > 400 or x["h"] < 34:
        yield f"„{x['nume']}” iese din tablou (600 x 400) sau e mai mic de 34"


def spot(before, after):
    """Locul de atins al unei diferențe: tot ce ocupă lucrul în cele două poze, cel puțin cât un deget."""
    boxes = [(x["x"] - x["h"] * x.get("lat", 1) / 2, x["y"] - x["h"], x["x"] + x["h"] * x.get("lat", 1) / 2, x["y"]) for x in (before, after or before)]
    left, top = max(0, min(b[0] for b in boxes)), max(0, min(b[1] for b in boxes))
    right, bottom = min(600, max(b[2] for b in boxes)), min(400, max(b[3] for b in boxes))
    x, y, w, h = (left + right) / 2, (top + bottom) / 2, max(FINGER, right - left) / 2, max(FINGER, bottom - top) / 2
    return x - w, y - h, x + w, y + h


def check_differences(r, game, text):
    icons, scene, changes = icon_codes(), game.get("tablouri", {}).get(r.get("tablou")), r.get("altfel", {})
    if not scene or not (DRAWINGS / f"{scene.get('fundal')}.webp").exists():
        yield f"tabloul „{r.get('tablou')}” sau fundalul lui nu există"
        return
    things = scene["lucruri"]
    for x in things.values():
        yield from check_thing(x, icons)
    if not 3 <= r.get("cate", 0) <= 7 or len(changes) < r["cate"] + 1 or unknown(changes, {"lucruri": things}):
        yield "`cate` e între 3 și 7, iar `altfel` schimbă lucruri din tablou, cel puțin una în plus: jocul e altul de fiecare dată"
        return
    spots = {}
    for key, change in changes.items():
        after = {**things[key], **change} if change else None
        if change is not False and (not change or after == things[key]):
            yield f"„{key}” nu se schimbă"
            continue
        if after:
            yield from check_thing(after, icons)
            if not change.keys() - {"h"} and abs(after["h"] - things[key]["h"]) < 14:
                yield f"„{key}”: mărimea se schimbă prea puțin ca să se vadă"
            if "pic" in change and change["pic"] != things[key]["pic"] and "nume" not in change:
                yield f"„{key}” are altă imagine, deci și alt `nume`"
        spots[key] = spot(things[key], after)
    names = list(spots)
    for i, one in enumerate(names):
        for two in names[i + 1:]:
            a, b = spots[one], spots[two]
            if min(a[2], b[2]) - max(a[0], b[0]) > 0 and min(a[3], b[3]) - max(a[1], b[1]) > 0:
                yield f"diferențele „{one}” și „{two}” sunt prea apropiate ca să se atingă sigur"


def check_count(r, game, text):
    others = r.get("printre", ["", 0])
    ids = [r.get("ce"), *([others[0]] if others[0] else [])]
    if unknown(ids, game):
        yield f"nu sunt în `lucruri`: {unknown(ids, game)}"
        return
    count, tens = r.get("cate", 0), r.get("zeci", 0)
    low, high = r.get("min", 1), r.get("max", 10)
    if not max(low, 10 * tens, 1) <= count <= high <= 20 or high - low < 2:
        yield "`cate` e între `min` (1) și `max` (10, cel mult 20), iar cutiile pline (`zeci`) nu au mai multe decât se cer"
    if count - 10 * tens + others[1] > 12:
        yield "sunt mai mult de 12 lucruri de numărat unul câte unul: pune o cutie plină (`zeci`)"
    if ids[0] in ids[1:] or alike(ids, game.get("seamana", [])):
        yield "ce nu se numără seamănă cu ce se numără"
    if others[0] and "doar" not in text:
        yield "replica trebuie să spună ce se numără („Numără doar…”)"


def plain_word(word):
    return word.lower().translate(str.maketrans("âî", "îî"))


def first_sound(word):
    """Primul sunet, după litere: „ce”, „ci”, „ghe”… nu sună ca „ca” și „ga”."""
    soft = re.match(r"([cg])(h?)[ei]", word)
    return {"c": "k", "ch": "k", "g": "g", "gh": "g"}[soft[1] + soft[2]] if soft and soft[2] else soft[1] + "e" if soft else {"c": "k"}.get(word[0], word[0])


def check_heard_pairs(r, game):
    """`legate`: perechi care rimează („rima”) sau încep cu același sunet („sunet”), fără o a doua pereche posibilă."""
    words, pairs = game.get("lucruri", {}), r["legate"]
    ids = [x for pair in pairs for x in pair]
    if unknown(ids, game) or len(set(ids)) != len(ids) or any(len(p) != 2 or len(words[x]) != 3 for p in pairs for x in p if x in words):
        yield "`legate`: perechi de lucruri diferite, fiecare cu replica lui"
        return
    if r.get("dupa") not in ("rima", "sunet") or not 2 <= r.get("cate", 0) <= min(4, len(pairs)):
        yield "`dupa` e rima sau sunet, iar `cate` e între 2 și 4 perechi"
        return
    key = (lambda x: plain_word(words[x][1])[-2:]) if r["dupa"] == "rima" else (lambda x: first_sound(plain_word(words[x][1])))
    for a, b in pairs:
        if key(a) != key(b):
            yield f"„{a}” și „{b}” nu se potrivesc ({r['dupa']})"
    if len({key(a) for a, _ in pairs}) != len(pairs):
        yield "două perechi se potrivesc și între ele"


def check_pairs(r, game, text):
    if "legate" in r:
        yield from check_heard_pairs(r, game)
        return
    if r.get("sunet") and any(len(game.get("lucruri", {}).get(x, [])) != 3 for x in r.get("din", [])):
        yield "la `sunet`, fiecare lucru are replica lui"
    pool, words = r.get("din", []), game.get("lucruri", {})
    if unknown(pool, game):
        yield f"nu sunt în `lucruri`: {unknown(pool, game)}"
        return
    if not 2 <= r.get("cate", 0) <= 6 or not enough([], pool, r["cate"], game):
        yield "`cate` e între 2 și 6 perechi, din lucruri care nu seamănă"
    if r.get("litere") and len({words[x][1][0] for x in pool}) != len(pool):
        yield "două lucruri încep cu aceeași literă"


def check_word(r, game, text):
    word, extra = r.get("cuvant", ""), r.get("inPlus", [])
    if not re.fullmatch(r"[A-ZĂÂÎȘȚ]{3,8}", word) or not r.get("pic"):
        yield "`cuvant` are 3–8 litere mari, iar `pic` e imaginea lui"
    if any(not re.fullmatch(r"[A-ZĂÂÎȘȚ]", x) or x in word for x in extra) or len(set(extra)) != len(extra) or len(word) + len(extra) > 9:
        yield "`inPlus`: litere mari care nu sunt în cuvânt; în total cel mult 9 cartonașe"
    if word.lower() not in text.lower():
        yield "replica nu spune cuvântul"


def check_sum(r, game, text):
    parts = re.fullmatch(r"(\d+) ([-+x]) (\d+)", r.get("calcul", ""))
    if not parts:
        yield "`calcul` se scrie „7 + 5”, „12 - 4” sau „3 x 4”"
        return
    a, sign, b = int(parts[1]), parts[2], int(parts[3])
    result = {"+": a + b, "-": a - b, "x": a * b}[sign]
    if not 1 <= result <= 100 or max(a, b) > 100 or sign == "x" and not (2 <= a <= 10 and 2 <= b <= 10 and result < 100):
        yield f"{r['calcul']} = {result}: rezultatul e între 1 și 100, iar la înmulțire factorii sunt între 2 și 10"


def period(items):
    """Ce urmează într-un șir care se repetă; None dacă perioada nu se vede de cel puțin două ori la început."""
    for p in range(1, len(items) - 1):
        if all(items[i] == items[i - p] for i in range(p, len(items))):
            return items[len(items) - p]
    return None


def following(items):
    """Ce urmează într-un șir de numere, de litere cu numere („A1 B2”) sau de forme colorate; None dacă nu e o regulă limpede."""
    if all(x.isdigit() for x in items):
        values = [int(x) for x in items]
        steps = {b - a for a, b in zip(values, values[1:])}
        if len(steps) == 1:
            return str(values[-1] + steps.pop())
        if len(values) < 5:
            return None
        turn = values[len(values) % 2::2]  # două șiruri care merg pe rând: cel care urmează
        steps = {b - a for a, b in zip(turn, turn[1:])}
        other = values[1 - len(values) % 2::2]
        return str(turn[-1] + steps.pop()) if len(steps) == 1 and len({b - a for a, b in zip(other, other[1:])}) == 1 else None
    if all(re.fullmatch(r"[A-Z]\d+", x) for x in items):
        number = following([x[1:] for x in items])
        letters = {ord(b[0]) - ord(a[0]) for a, b in zip(items, items[1:])}
        return f"{chr(ord(items[-1][0]) + letters.pop())}{number}" if len(letters) == 1 and number else None
    shapes = [SHAPE.fullmatch(x) for x in items]
    if not all(shapes):
        return period(items)
    shape, color = period([s[1] for s in shapes]), period([s[2] for s in shapes])
    return f"@forma {shape} {color}" if shape and color else None


def check_row(r, game, text):
    if "model" in r:
        if not re.fullmatch(r"[ABC]{6}", r["model"]) or period(list(r["model"][:-1])) != r["model"][-1]:
            yield f"modelul „{r['model']}” nu are un singur răspuns (șase litere A, B, C; ultima e cea cerută)"
        if unknown(r.get("din", []), game) or not enough([], r.get("din", []), 3, game):
            yield "`din` are nevoie de cel puțin trei lucruri care nu seamănă"
        return
    pic = lambda x: game.get("lucruri", {}).get(x, [x])[0]  # noqa: E731
    row, right, wrong = r.get("sir", []), r.get("buna"), r.get("rele", [])
    if not 4 <= len(row) <= 6 or not 2 <= len(wrong) <= 3 or right in wrong or len(set(wrong)) != len(wrong):
        yield "`sir` are 4–6 lucruri, iar `rele` 2–3 variante greșite, diferite"
    if following([pic(x) for x in row]) != pic(right):
        yield f"după {' '.join(row)} urmează {following([pic(x) for x in row])}, nu {right}"


def check_sort(r, game, text):
    groups = r.get("groups", [])
    items = [i for g in groups for i in g.get("items", [])]
    if len(groups) != 2 or any(not g.get("name") or not 2 <= len(g["items"]) <= 3 for g in groups) or len(set(items)) != len(items):
        yield "două coșuri cu nume, a câte 2–3 lucruri diferite"


def check_order(r, game, text):
    if not 3 <= len(r.get("items", [])) <= 6 or len(set(r["items"])) != len(r["items"]):
        yield "3–6 lucruri, toate diferite"


# Rundele din runde.js; cele din mecanici.js se verifică la fel ca în lecții (verifica_lectii.py).
KINDS = {"hraneste": check_feed, "alege": check_choose, "loc": check_place, "cutii": check_boxes, "puzzle": check_puzzle, "diferente": check_differences, "numara": check_count, "perechi": check_pairs,
         "cuvant": check_word, "socoteste": check_sum, "sir": check_row, "cos": check_sort, "ordine": check_order}


def pictures_of(r):
    yield from (r[k] for k in ("pic", "prieten", *(("cine", "spre") if "drum" in r else ("spre", "masina") if r["mec"] == "strada" else ()), *(("semn",) if r["mec"] != "urma" else ())) if k in r)
    yield from (m[0] for m in r.get("marfa", []))
    yield from r.get("semne", {}).values()
    yield from (x for g in r.get("groups", []) for x in (g["name"], *g["items"]))
    yield from r.get("items", [])


def missing(picture, icons):
    if made(picture):
        return
    for drawing in re.findall(r"@([a-z]+)", picture):
        if drawing not in FLAGS and not (DRAWINGS / f"{drawing}.webp").exists():
            yield f"desen necunoscut: {picture}"
    for emoji in EMOJI.findall(picture):
        if emoji not in FREE and code(emoji) not in icons:
            yield f"fără iconiță 3D: {emoji} ({code(emoji)})"


def check_round(r, game, lines):
    """O rundă; `lines`: toate replicile care se pot chema după nume."""
    say = lines.get(r.get("say"), r.get("say", ""))
    for field in lectii.SPOKEN:
        if field in r and lectii.KEY.fullmatch(r[field]) and r[field] not in lines:
            yield f"replica „{r[field]}” nu există"
    if not re.search(r"[.!?:]$", say) or len(say) > 95:
        yield "replica (`say`) are cel mult 95 de semne și se termină cu punct, !, ? sau :"
    kind = r.get("mec")
    if kind in PRACTICE:
        yield from PRACTICE[kind](r)
        if kind == "tren" and r["fraza"] not in lines.get(r.get("gata"), r.get("gata", r["fraza"])):
            yield "lauda (`gata`) trebuie să spună chiar propoziția"
    elif kind in KINDS:
        yield from KINDS[kind](r, game, say)
    else:
        yield f"fel de rundă necunoscut: „{kind}”"


def check(content, name, icons, shared):
    """Greșelile unui fișier. shared: replicile comune ale jocurilor (jocuri-replici.json)."""
    own = {k: line["text"] for k, line in lectii.game_lines(content).items()}
    for key in own.keys() & shared.keys():
        yield f"replica „{key}” există deja în jocuri-replici.json: alt nume"
    lines = {**shared, **own}
    things, groups = content.get("lucruri", {}), content.get("seamana", [])
    grouped = [x for g in groups for x in g]
    if len(set(grouped)) != len(grouped) or unknown(grouped, content):
        yield "`seamana`: fiecare lucru e din `lucruri` și stă într-un singur grup"
    for key, word in things.items():
        if not lectii.KEY.fullmatch(key) or not 2 <= len(word) <= 3 or not all(word):
            yield f"lucrul „{key}” se scrie [imaginea, numele, numele replicii (dacă are)]"
        elif len(word) == 3 and word[2] not in lines:
            yield f"replica „{word[2]}” nu există"
        yield from missing(word[0], icons)
    for key in content.get("laude", []):
        if key not in lines:
            yield f"replica „{key}” nu există"

    for game in content["jocuri"]:
        say = f"{game['id']}: "
        if game["id"] != name:
            yield say + "id-ul jocului e și numele fișierului"
        if re.search(r"-\d$", game["id"]) or not lectii.KEY.fullmatch(game["id"]):
            yield say + "id-ul are litere mici fără diacritice și nu se termină cu -1, -2… (acelea sunt nivelurile)"
        if bool(game.get("vechi")) != (game["id"] in OLD):
            yield say + "`vechi` au doar jocurile de dinaintea nivelurilor"
        if game.get("age") not in ("3-4", "5-6", "7-8") or game.get("scene") not in SCENES or not re.fullmatch(r"#[0-9A-F]{6}", game.get("color", "")):
            yield say + "vârsta, scena sau culoarea nu există"
        if not 3 <= len(game.get("title", "")) <= 24:
            yield say + "titlul are cel mult 24 de semne"
        yield from (say + x for x in missing(game["icon"], icons))
        if len(game["niveluri"]) != LEVELS:
            yield say + f"are {len(game['niveluri'])} niveluri, nu {LEVELS}"
        seen = {}
        for n, level in enumerate(game["niveluri"], 1):
            at = f"{game['id']}, nivelul {n}"
            if not level.get("titlu"):
                yield f"{at}: fără titlu"
            pools = [s for s in level["runde"] if "din" in s and "mec" not in s]
            if sum(s.get("cate", 0) if s in pools else 1 for s in level["runde"]) != ROUNDS or any(not 1 <= s.get("cate", 0) <= len(s["din"]) for s in pools):
                yield f"{at}: trebuie exact {ROUNDS} runde ({{\"cate\": n, \"din\": […]}} ține locul a n)"
            for i, r in enumerate(lectii.rounds_of(level), 1):
                for problem in check_round(r, content, lines):
                    yield f"{at}, runda {i}: {problem}"
                for picture in pictures_of(r):
                    yield from (f"{at}, runda {i}: {x}" for x in missing(picture, icons))
                same = repr(sorted((k, v) for k, v in r.items() if k not in ("say", "gata")))
                fixed = r.get("mec") not in ("perechi", "ritm") and "model" not in r  # acestea sunt altele la fiecare joc
                if fixed and same in seen:
                    yield f"{at}, runda {i}: la fel ca {seen[same]}"
                seen[same] = f"{at}, runda {i}"


def problems(name=""):
    icons = icon_codes()
    shared = {k: v for lines in lectii.read(lectii.ASSETS / "jocuri-replici.json").values() for k, v in lines.items()}
    return [x for path in lectii.game_files() if path.stem.startswith(name) for x in check(lectii.read(path), path.stem, icons, shared)]


if __name__ == "__main__":
    wrong = problems(sys.argv[1] if len(sys.argv) > 1 else "")
    print("\n".join(wrong) or "[OK]")
    sys.exit(bool(wrong))
