#!/usr/bin/env python3
"""Conținutul lecțiilor (/invata/) și al jocurilor pe niveluri, împărțit pe fișiere mici.

public/assets/lectii/index.json          meniul: materiile și unitățile (scrise de mână), lista lecțiilor (generată)
public/assets/lectii/<materie>-<vârstă>.json   lecțiile unei materii la o vârstă; se încarcă doar când se deschide una
public/assets/lectii/comune.json         replicile comune ale lecțiilor cu tehnică: ritual, instrucțiuni, laude (generat)
public/assets/jocuri/<joc>.json          un joc pe niveluri, scris de mână (planificare/jocuri/SPEC.md); se încarcă doar când se deschide
public/assets/jocuri/index.json          meniul jocurilor (generat din fișierele lor; ordinea din el se păstrează)
public/assets/jocuri/silabe.json         jocurile pilotului de silabe (generat)
public/assets/audio/manifeste/<nume>.json      ce voci folosește fiecare fișier de mai sus (generat din manifestele
                                               din audio/invata și audio/engleza, care rămân ale robotului de voce)

O lecție obișnuită (`facts` sau `words`, plus ecranele cu mecanică din `practica`) se scrie direct în fișierul ei. Lecțiile pilotului de silabe vin din
planificare/pilot-silabe/continut.json (singura lor sursă) și au „sursa”: nu se modifică aici, ci acolo.

    python3 scripts/lectii.py            scrie din nou tot ce e generat
    python3 scripts/lectii.py --verifica spune (cod de ieșire 1) dacă fișierele generate nu sunt la zi
"""

import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "public" / "assets"
LESSONS_DIR = ASSETS / "lectii"
GAMES_DIR = ASSETS / "jocuri"
AUDIO_DIR = ASSETS / "audio"
VIEWS_DIR = AUDIO_DIR / "manifeste"
PILOT = ROOT / "planificare" / "pilot-silabe" / "continut.json"
SOURCE = "pilot-silabe"
VOICE = "feminin"

MECHANICS = {"BATE": "bate", "ALEGE": "alege", "COȘ": "cos", "PERECHI": "perechi", "PUNTE": "punte", "TREN": "tren"}
WORD = r"[0-9A-Za-zĂÂÎȘȚăâîșț]+"


# ---------- citire și scriere ----------

def read(path, default=None):
    if not path.exists():
        return {} if default is None else default
    return json.loads(path.read_text(encoding="utf-8"))


def dump(data):
    """JSON cu câte o lecție, o replică sau un ecran pe rând: se citește ușor și nu umflă diferențele din git."""
    def lines(value, depth):
        pad = " " * depth
        flat = json.dumps(value, ensure_ascii=False)
        if depth >= 4 or len(flat) < 110 or not isinstance(value, (dict, list)):
            return flat
        if isinstance(value, dict):
            rows = [f"{pad} {json.dumps(k, ensure_ascii=False)}: {lines(v, depth + 1)}" for k, v in value.items()]
            return "{\n" + ",\n".join(rows) + f"\n{pad}}}"
        return "[\n" + ",\n".join(f"{pad} {lines(v, depth + 1)}" for v in value) + f"\n{pad}]"

    return lines(data, 0) + "\n"


def subject_file(subject, age):
    return LESSONS_DIR / f"{subject}-{age}.json"


def subject_files():
    """Fișierele cu lecții, în ordinea materiilor din index și a vârstelor."""
    subjects = [s["id"] for s in read(LESSONS_DIR / "index.json").get("materii", [])]
    return [f for s in subjects for f in sorted(LESSONS_DIR.glob(f"{s}-[0-9]-[0-9].json"))]


# ---------- replicile ----------

def parts_of(text):
    """Bucățile rostite separat: după „…” vocea face o pauză, iar ce urmează e o silabă sau un cuvânt anume. Și o silabă
    care începe o propoziție stă singură: „S-a rupt un cuvânt! | Ba… | na… | nă.”, ca și ultima silabă înainte de altă
    propoziție: „pa… | nă. | Puntea stă…” (altfel vocea născocește sunete). La fel ca Joaca.partsOf."""
    text = re.sub(r"…\s+", "…\n", text.strip())
    text = re.sub(r"([.!?])\s+(?=\w+…)", r"\1\n", text)
    text = re.sub(r"(?<=…\n)(\w{1,6}[.!?])[^\S\n]+", r"\1\n", text)
    return [p for p in text.split("\n") if p]


def plain(text):
    return re.sub(r"[^\w]", "", text.lower())


def beats_of(voice, words):
    """Unde bate Lio din labe într-o replică: [cuvânt, [[bucata, partea din ea], …]], după silabele rostite separat."""
    parts = parts_of(voice)
    found = []
    i = 0
    while i < len(parts):
        for word, syllables in words:
            n = len(syllables)
            # silabele de la mijloc stau singure în bucata lor; ultima poate fi urmată de restul propoziției
            if n > 1 and i + n <= len(parts) and all(plain(parts[i + k]) == syllables[k] for k in range(n - 1)) and \
                    re.match(rf"{syllables[-1]}\b", parts[i + n - 1].lower()):
                found.append([word, [[i + k, 0] for k in range(n)]])
                i += n - 2  # bucata ultimei silabe nu mai poate începe alt cuvânt
                break
        i += 1
    return found


def single_beat(voice, word):
    """Cuvântul de o silabă nu are pauze în jur: momentul lui se află din locul în text („Uite ce scurt: urs!”)."""
    for pattern in (rf"\b{word}!", rf"\b{word}\b"):
        for i, part in enumerate(parts_of(voice)):
            match = re.search(pattern, part.lower())
            if match:
                return [[word, [[i, round(match.start() / len(part), 2)]]]]
    return []


def set_apart(voice, word):
    """„Norul e scurt: nor! Bate.” → „Norul e scurt… nor! Bate.”: cuvântul pe care bate Lio e o bucată a lui, ca momentul
    să fie cel măsurat în fișier, nu ghicit după litere."""
    beats = single_beat(voice, word)
    if not beats or not beats[0][1][0][1]:
        return voice
    match = re.search(rf"\b{word}!", voice, re.I) or re.search(rf"\b{word}\b", voice, re.I)
    return re.sub(r"[:,]?\s+$", "", voice[:match.start()]) + "… " + voice[match.start():]


def closing_beats(voice, syllables):
    """Încheierea unui ecran BATE („Ascund… ma… și rămâne… și… nă. Șină!”): (câte silabe de la început s-au ascuns, bătăile
    pentru ce se mai aude). „Se aude… sa.” = doar prima silabă, cu nimic ascuns."""
    parts = parts_of(voice)

    def at(left):
        for i in range(1, len(parts) - len(left) + 1):
            if all(re.match(rf"{s}\b", parts[i + k].lower()) for k, s in enumerate(left)):
                yield i

    for hidden in range(1, len(syllables)):
        left = syllables[hidden:]
        for i in at(left):
            if re.search(r"rămâne…$", parts[i - 1]):
                return hidden, [["".join(left), [[i + k, 0] for k in range(len(left))]]]
    for i in at(syllables[:1]):
        if parts[i - 1].endswith("aude…"):
            return 0, [[syllables[0], [[i, 0]]]]
    return 0, []


def spoken_title(title):
    """„Două bătăi: ca-să” → „Două bătăi… ca… să”: silabele se spun rar, iar cratima nu se citește."""
    out = re.sub(rf"[:,]?\s*({WORD}(?:-{WORD})+)", lambda m: "… " + m[1].replace("-", "… "), title).lstrip("… ")
    return out[0].upper() + out[1:]


class Lines:
    """Replicile unui fișier: același text se înregistrează o singură dată."""

    def __init__(self):
        self.all = {}
        self.ids = {}

    def add(self, name, line, mood):
        if not line:
            return None
        key = (line.get("tts") or line["text"], line["text"], mood)
        if key not in self.ids:
            self.ids[key] = name
            self.all[name] = {"text": line["text"], **({"tts": line["tts"]} if line.get("tts") else {}), "ton": mood}
        return self.ids[key]


# ---------- pilotul de silabe ----------

def pilot_words(bank):
    """Cuvintele cu cel puțin două silabe, cele lungi întâi: „co-pi-ii” înaintea lui „co-pii”."""
    return sorted(((w["cuvant"], w["silabe"]) for w in bank.values() if w["numar"] > 1), key=lambda x: -len(x[1]))


def convert_screen(screen, lines, used, bank):
    words = pilot_words(bank)
    out = {"id": screen["id"], "mec": MECHANICS[screen["mecanica"]]}
    for old, new in (("faza", "faza"), ("cuvant", "cuvant"), ("imagine", "imagine"), ("imagineDupa", "dupa"),
                     ("ascunde", "ascunde"), ("variante", "variante"), ("mod", "mod"), ("incap", "incap"),
                     ("vagoaneInPlus", "inPlus"), ("explicatieCorect", "explicatie"), ("corect", "corect")):
        if screen.get(old) not in (None, []):
            out[new] = screen[old]
    if isinstance(screen["gresite"], list) and screen["gresite"]:
        out["gresite"] = screen["gresite"]
    if out["mec"] == "cos":
        out["corect"] = [{"nume": g["eticheta"], "cuvinte": g["cuvinte"]} for g in screen["corect"]]
    # rundele jocurilor nu au fază: „Rândul meu… Acum tu!” = Lio bate întâi, apoi copilul
    out.setdefault("faza", "impreuna" if screen["linie"]["text"].endswith("Acum tu!") else "singur")
    for key, field, mood in (("linie", "linie", "vesel"), ("laGreseala", "greseala", "calm")):
        line = screen.get(key)
        if not line:
            continue
        voice = line.get("tts") or line["text"]
        beats = beats_of(voice, words)
        word = screen.get("cuvant")
        # o singură bătaie se vede doar când o face Lio; în „singur”, cuvântul e al copilului
        if not beats and word and bank[word]["numar"] == 1 and (key != "linie" or out.get("faza") in ("eu", "impreuna")):
            voice = set_apart(voice, word)
            beats = single_beat(voice, word)
        name = lines.add(screen["id"] + ("" if key == "linie" else "-g"),
                         {**line, "tts": voice} if voice != line["text"] else line, mood)
        out[field] = name
        if beats:
            lines.all[name]["batai"] = beats
            used.update(b[0] for b in beats)
    if screen.get("cuvant"):
        used.add(screen["cuvant"])
    if screen.get("dupa"):  # ce spune Lio după reușită, înainte de ecranul următor
        name = lines.add(screen["id"] + "-d", screen["dupa"], "vesel")
        out["incheiere"] = name
        hidden, beats = closing_beats(screen["dupa"].get("tts") or screen["dupa"]["text"], bank[screen["cuvant"]]["silabe"])
        if hidden:
            out["acopera"] = hidden
        if beats:
            lines.all[name]["batai"] = beats
    if out["mec"] == "alege" and out.get("variante") == "imagini" and not out.get("imagine"):
        # „Ce începe la fel ca ba-lon?”: cuvântul cu care se compară se și vede
        like = re.search(r"la fel ca ([\w-]+)", screen["linie"]["text"])
        word = like and like[1].replace("-", "")
        if word in bank:
            out["imagine"] = bank[word]["iconita"]
    if out["mec"] == "alege" and out.get("variante") == "imagini":
        used.update([screen["corect"], *screen["gresite"]])
    if out["mec"] == "cos":
        used.update(w for g in screen["corect"] for w in g["cuvinte"])
    if out["mec"] == "perechi":
        used.update(x for pair in screen["corect"] for x in pair if isinstance(x, str))
    return out


def word_entry(word):
    audio = word["audio"]
    entry = {"silabe": word["silabe"], "imagine": word["iconita"],
             "intreg": [audio["intreg"]["fisier"], audio["intreg"]["tts"]]}
    if "rar" in audio:
        entry["rar"] = [audio["rar"]["fisier"], audio["rar"]["tts"]]
    return entry


def pilot_words_used(used, bank):
    return {w: word_entry(bank[w]) for w in bank if w in used}


def convert_pilot(pilot):
    """(lecțiile pe fișiere, replicile comune, jocurile) din continut.json."""
    bank = {w["cuvant"]: w for w in pilot["cuvinte"]}
    files = {}
    for lesson in pilot["lectii"]:
        name = f"{lesson['materie']}-{lesson['varsta']}"
        out = files.setdefault(name, {"lectii": [], "recapitulari": [], "parinti": {}, "lines": Lines(), "used": set()})
        lines, used = out["lines"], out["used"]
        out["lectii"].append({"id": lesson["id"], "age": lesson["varsta"], "subject": lesson["materie"],
                              "unit": lesson["unitate"], "title": lesson["titlu"], "icon": lesson["iconita"],
                              "scene": lesson["scena"], "sursa": SOURCE,
                              # avea deja stele de la o lecție mai veche cu același id: „Continuă” o propune din nou
                              **({"refacuta": True} if lesson.get("idExistent") else {}),
                              "ecrane": [convert_screen(s, lines, used, bank) for s in lesson["ecrane"]],
                              "laFinal": lines.add(lesson["id"] + "-gata", lesson["laFinal"], "entuziasmat")})
    for review in pilot["recapitulari"]:
        subject = next(iter(n for n, f in files.items() if any(x["unit"] == review["unitate"] for x in f["lectii"])))
        files[subject]["recapitulari"].append({"id": review["id"], "unit": review["unitate"], "ecrane": review["ecrane"]})
        parent = next(p for p in pilot["parinti"] if p["unitate"] == review["unitate"])
        files[subject]["parinti"][review["unitate"]] = {
            **{k: parent[k] for k in ("titlu", "silabe", "acasa", "dacaGreseste", "pregatit", "deStiut")},
            "cuvinte": ["-".join(bank[w]["silabe"]) for w in parent["cuvinte"]]}

    common = Lines()
    ritual = {k: {"versuri": pilot["ritual"][k]["versuri"],
                  "linie": common.add(f"ritual-{k}", pilot["ritual"][k]["linie"], "entuziasmat"),
                  "scurt": common.add(f"ritual-{k}-scurt", pilot["ritual"][k]["scurt"], "entuziasmat"),
                  "versuriScurt": pilot["ritual"][k]["scurt"].get("versuri") or [pilot["ritual"][k]["scurt"]["text"]]}
              for k in ("inceput", "sfarsit")}
    technique = pilot["tehnica"]
    shared = {
        "ritual": ritual,
        "tehnica": {"id": technique["id"], "versuri": technique["versuri"],
                    **{k: common.add(f"tehnica-{k}", technique[k], "entuziasmat" if k in ("linie", "scurt") else "vesel")
                       for k in ("linie", "scurt", "invitatie", "barbie")}},
        "instructiuni": {name: common.add("fa-" + key, pilot["instructiuni"][old], "vesel") for old, name, key in (
            ("BATE", "bate", "bate"), ("ALEGE", "alege", "alege"), ("COȘ", "cos", "cos"), ("PERECHI", "perechi", "perechi"),
            ("PUNTE", "punte", "punte"), ("PUNTE-rand", "punte-rand", "punte-rand"), ("TREN", "tren", "tren"))},
        "treceri": {k: common.add("acum-" + k, v, "entuziasmat") for k, v in pilot["treceri"].items()},
        "laTacere": [common.add(f"tacere-{i}", v, "calm") for i, v in enumerate(pilot["laTacere"], 1)],
        "aDouaGreseala": [common.add(f"ajutor-{i}", v, "calm") for i, v in enumerate(pilot["aDouaGreseala"], 1)],
        "laude": [common.add(f"lauda-{i}", v, "entuziasmat") for i, v in enumerate(pilot["laude"], 1)],
        # lauda care vorbește despre bătăi se aude doar unde s-au bătut: {lauda: mecanicile ei}; fără listă, merge oriunde
        "laudePentru": {f"lauda-{i}": [MECHANICS[m] for m in v["pentru"]] for i, v in enumerate(pilot["laude"], 1) if v.get("pentru")},
        "replici": common.all}

    lines, used, wagons = Lines(), set(), set()
    games, tiles = [], []
    for game in pilot["jocuri"]:
        levels = []
        lines.add("nume-" + game["id"], {"text": game["titlu"]}, "vesel")
        for level in game["niveluri"]:
            rounds = [convert_screen(r, lines, used, bank) for r in level["runde"]]
            wagons.update(s for r in rounds if r["mec"] == "tren" for s in r["corect"] + r.get("inPlus", []))
            levels.append({"titlu": level["titlu"], "intro": lines.add(f"{game['id']}-n{level['nivel']}-intro", level["intro"], "vesel"),
                           "runde": rounds})
        meta = {"id": game["id"], "age": game["varsta"], "title": game["titlu"], "icon": game["iconita"], "scene": game["scena"]}
        games.append({**meta, "niveluri": levels})
        tiles.append({**meta, "niveluri": len(levels), "fisier": "silabe"})
    game_file = {"sursa": SOURCE, "jocuri": games, "replici": lines.all, "cuvinte": pilot_words_used(used, bank),
                 "vagoane": {s["silaba"]: [s["fisier"], s["tts"]] for s in pilot["sunete"] if s["silaba"] in wagons}}
    for out in files.values():
        out["replici"] = out.pop("lines").all
        out["cuvinte"] = pilot_words_used(out.pop("used"), bank)
    return files, shared, {"jocuri": tiles}, game_file


# ---------- fișierele generate ----------

TINTS = {"bate": "#FFE0B0", "silabe-tren": "#FFD3C4", "liniuta": "#CDE4FF"}  # jocurile pilotului; celelalte își au culoarea în fișier


def game_files():
    """Jocurile scrise de mână, câte unul în fiecare fișier: tot ce nu e meniul sau fișierul pilotului."""
    return [p for p in sorted(GAMES_DIR.glob("*.json")) if p.stem not in ("index", "silabe")]


def games_index(pilot_tiles):
    """Meniul: ordinea de până acum se păstrează (se poate muta de mână), iar jocurile noi vin la coadă."""
    tiles = {t["id"]: {**t, "color": TINTS[t["id"]], "tehnica": True} for t in pilot_tiles}
    for path in game_files():
        for game in read(path)["jocuri"]:
            tiles[game["id"]] = {**{k: game[k] for k in ("id", "age", "title", "icon", "scene")}, "niveluri": len(game["niveluri"]),
                                 "fisier": path.stem, "color": game["color"], **({"vechi": True} if game.get("vechi") else {})}
    before = [t["id"] for t in read(GAMES_DIR / "index.json", {"jocuri": []})["jocuri"] if t["id"] in tiles]
    return {"jocuri": [tiles[i] for i in before + [i for i in tiles if i not in before]]}


def rounds_of(level):
    """Toate rundele unui nivel, în ordinea numerelor lor; un loc cu `din` are mai multe, din care se aleg câteva (jocuri.js)."""
    return [r for slot in level["runde"] for r in (slot["din"] if "din" in slot and "mec" not in slot else [slot])]


SPOKEN = {"say": "", "apoi": "-a", "gata": "-d"}
KEY = re.compile(r"[a-z0-9-]+")


def game_lines(content):
    """Replicile unui joc scris de mână: {nume: {text, tts?, ton}}, cu aceleași nume ca în assets/js/jocuri.js (linesOf): cele din
    `replici`, numele jocului și textele scrise direct în runde („toba-n2-3”). Un nume („numara”) trimite la o replică."""
    lines = {}

    def add(name, line):
        line = {"text": line} if isinstance(line, str) else line
        lines[name] = {"ton": "vesel", **line}

    for name, line in content.get("replici", {}).items():
        add(name, line)
    for game in content["jocuri"]:
        add(f"nume-{game['id']}", {"text": game["title"], "tts": game["tts"]} if game.get("tts") else game["title"] + ("" if game["title"][-1] in "?!" else "!"))
        for n, level in enumerate(game["niveluri"], 1):
            for i, item in enumerate(rounds_of(level), 1):
                for field, end in SPOKEN.items():
                    if item.get(field) and not KEY.fullmatch(item[field]):
                        add(f"{game['id']}-n{n}-{i}{end}", item[field])
    return lines


def title_line(lesson):
    # `tts`: cum spune vocea română un titlu englezesc („My toys” → „Jucăriile mele, în engleză”)
    # doar la lecțiile cu silabe cratima desparte silabe; „s-a sau sa?” se citește întreg
    voice = spoken_title(lesson["title"]) if "ecrane" in lesson else lesson.get("tts") or lesson["title"]
    return {"id": lesson["id"], "title": lesson["title"], **({"tts": voice} if voice != lesson["title"] else {})}


def build():
    """Tot ce e generat, ca {fișier: conținut}; nu scrie nimic."""
    index = read(LESSONS_DIR / "index.json")
    units = {u["id"]: u for u in index["unitati"]}
    by_name = {(u["subject"], u["age"], u["name"]): u["id"] for u in index["unitati"]}
    files, shared, tiles, game_file = convert_pilot(read(PILOT))
    out = {}
    lessons, reviews = [], {}
    for subject in index["materii"]:
        for age in ("3-4", "5-6", "7-8"):
            path = subject_file(subject["id"], age)
            old = read(path, {"lectii": []})
            made = files.get(path.stem)
            content = {"lectii": [x for x in old["lectii"] if x.get("sursa") != SOURCE]}
            if made:
                for lesson in made["lectii"]:
                    lesson["unit"] = by_name[(subject["id"], age, lesson["unit"])]
                for review in made["recapitulari"]:
                    review["unit"] = by_name[(subject["id"], age, review["unit"])]
                content = {"lectii": made["lectii"] + content["lectii"], "recapitulari": made["recapitulari"],
                           "parinti": {by_name[(subject["id"], age, k)]: v for k, v in made["parinti"].items()},
                           "cuvinte": made["cuvinte"], "replici": made["replici"]}
                reviews.update({r["unit"]: r["id"] for r in made["recapitulari"]})
            out[path] = content
            for lesson in content["lectii"]:
                if units[lesson["unit"]]["age"] != age or units[lesson["unit"]]["subject"] != subject["id"]:
                    raise ValueError(f"{lesson['id']}: unitatea „{lesson['unit']}” e la altă materie sau vârstă")
                lessons.append({**title_line(lesson), "icon": lesson["icon"], "age": age, "subject": subject["id"],
                                "unit": lesson["unit"], **({"refacuta": True} if lesson.get("refacuta") else {})})
    index["unitati"] = [{**u, "rec": reviews.get(u["id"], "rec-" + u["id"])} for u in index["unitati"]]
    index["lectii"] = lessons
    out[LESSONS_DIR / "index.json"] = index
    out[LESSONS_DIR / "comune.json"] = {"sursa": SOURCE, **shared}
    out[GAMES_DIR / "index.json"] = games_index(tiles["jocuri"])
    out[GAMES_DIR / "silabe.json"] = game_file
    return out


# ---------- tot conținutul, pentru voce și verificări ----------

def slug(text):
    """„I am Lio” → „i-am-lio”, „It's hot” → „its-hot”: numele fișierului de voce (la fel ca în invata.js)."""
    return text.lower().replace("'", "").replace(" ", "-")


def all_lessons():
    """Lecțiile obișnuite, în forma veche a lui invata.json: {materii, cum, replici, lectii}."""
    index = read(LESSONS_DIR / "index.json", {"materii": [], "replici": {}, "cum": ""})
    lessons = [x for f in subject_files() for x in read(f)["lectii"] if "ecrane" not in x]
    return {"materii": index["materii"], "cum": index["cum"], "replici": index["replici"], "lectii": lessons}


def menu_lines():
    """Ce spune Lio în meniul lecțiilor: numele materiilor, al lecțiilor și „Recapitulare”: {nume: (text, ton)}."""
    index = read(LESSONS_DIR / "index.json", {"materii": [], "lectii": []})
    lines = {f"materie-{s['id']}": (s["name"] + "!", "vesel") for s in index["materii"]}
    lines.update({f"nume-{x['id']}": (x.get("tts") or x["title"], "vesel") for x in index["lectii"]})
    if lines:
        lines["nume-recapitulare"] = ("Recapitulare!", "vesel")
    return lines


def sound_lines(content):
    """Cuvintele și vagoanele unui fișier: {nume: (textul pentru voce, ton)}. Cele rare, fără grabă, pe tonul calm."""
    lines = {}
    for word in content.get("cuvinte", {}).values():
        lines[word["intreg"][0]] = (word["intreg"][1], "vesel")
        if "rar" in word:
            lines[word["rar"][0]] = (word["rar"][1], "calm")
    lines.update({name: (voice, "calm") for name, voice in content.get("vagoane", {}).values()})
    return lines


def technique_files():
    return [LESSONS_DIR / "comune.json", *subject_files(), GAMES_DIR / "silabe.json", *game_files()]


def file_lines(content):
    if "jocuri" in content and content.get("sursa") != SOURCE:
        content = {"replici": game_lines(content)}
    return {**{name: (x.get("tts") or x["text"], x["ton"]) for name, x in content.get("replici", {}).items() if "text" in x},
            **sound_lines(content)}


def voice_lines():
    """Toate replicile noi (în afara lecțiilor obișnuite): {nume: (textul pentru voce, ton)}, fiecare o singură dată."""
    lines = menu_lines()
    for path in technique_files():
        for name, line in file_lines(read(path)).items():
            if lines.setdefault(name, line) != line:
                raise ValueError(f"{path.name}: „{name}” are două texte diferite")
    return lines


def sorted_words(lesson):
    """Cuvintele englezești spuse de Lio la sortarea după sunet (`rostit`): „🐟 fish” → fish. Sunt cuvinte ale altor lecții, deci au voce."""
    sort = lesson.get("sort") or {}
    return [item.split(" ", 1)[1] for g in sort["groups"] for item in g["items"]] if sort.get("rostit") else []


def lesson_names(lesson):
    """Fișierele de voce ale unei lecții obișnuite: (invata, engleza)."""
    names, english = [], []
    for n, fact in enumerate(lesson.get("facts") or [], 1):
        names += [f"{lesson['id']}-{n}", f"{lesson['id']}-{n}-q"] + ([f"{lesson['id']}-{n}-d"] if fact.get("gata") else [])
    for n, word in enumerate(lesson.get("words") or [], 1):
        names += ["cum-" + slug(word["en"])] + ([f"{lesson['id']}-{n}"] if word.get("nota") else [])
        english.append("en-" + slug(word["en"]))
    for n, screen in enumerate(lesson.get("practica") or [], 1):
        names += [f"{lesson['id']}-p{n}"] + ([f"{lesson['id']}-p{n}-d"] if screen.get("gata") else [])
    if lesson.get("sort") or lesson.get("order"):
        names.append(lesson["id"] + "-final")
    return names, english + ["en-" + slug(word) for word in sorted_words(lesson)]


def sound_names(lesson):
    """Sunetele adevărate ale unei lecții (`sunet`, făcute de scripts/sunete.py)."""
    return [f"sunet-{x['sunet']}" for x in [*(lesson.get("facts") or []), *(lesson.get("practica") or [])] if "sunet" in x]


def views():
    """Ce voci folosește fiecare fișier de conținut: {numele vederii: (invata, engleza)}."""
    index = read(LESSONS_DIR / "index.json", {"replici": {}})
    out = {"meniu": (list(menu_lines()) + [name for lines in index["replici"].values() for name in lines], []),
           "comune": (list(file_lines(read(LESSONS_DIR / "comune.json"))), []),
           **{f"joc-{p.stem}": (list(file_lines(read(p))), []) for p in [GAMES_DIR / "silabe.json", *game_files()]}}
    for path in subject_files():
        content = read(path)
        names, english = list(file_lines(content)), []
        for lesson in content["lectii"]:
            mine, words = lesson_names(lesson)
            names += mine
            english += words
        out[path.stem] = (names, english)
    return out


def view(names, manifest, onsets=None):
    """Partea din manifest de care are nevoie pagina: versiunea fiecărui fișier și momentele replicilor cu pauze.
    onsets (debut.json): cu cât întârzie sunetul față de începutul fiecărei bucăți, măsurat în fișier."""
    onsets = onsets or {}
    files = manifest.get(VOICE) or {}
    times = (manifest.get("timing") or {}).get(VOICE) or {}
    have = [f"{n}.mp3" for n in names if f"{n}.mp3" in files]
    return {VOICE: {n: files[n][:10] for n in have},
            "timing": {VOICE: {n: heard(times[n], onsets.get(n), files[n]) for n in have
                               if len(times.get(n) or []) > 1 or times.get(n) and n in onsets}}}


def heard(times, onset, digest):
    """Momentele mutate pe sunetul adevărat; o măsurătoare făcută pe alt fișier (altă amprentă) nu se ia în seamă."""
    if not onset or onset[0] != digest[:10] or len(onset[1]) != len(times):
        return times
    return [[round(start + late, 2), end] for (start, end), late in zip(times, onset[1])]


def on_clap(name, times):
    """Fișierele pe care bate Lio: replicile cu pauze și cuvintele."""
    return len(times) > 1 or name.startswith(("cuv-", "vagon-"))


def write_views(assets=ASSETS):
    """După generarea vocilor: manifestele mici, câte unul pentru fiecare fișier de conținut."""
    audio = assets / "audio"
    lessons, english = (read(audio / name / "manifest.json") for name in ("invata", "engleza"))
    onsets = read(audio / "invata" / "debut.json")
    folder = audio / "manifeste"
    folder.mkdir(parents=True, exist_ok=True)
    made = views()
    sounds = read(audio / "sunete" / "manifest.json")
    heard_in = {p.stem: [n for x in read(p)["lectii"] for n in sound_names(x)] for p in subject_files()}
    for old in folder.glob("*.json"):
        if old.stem not in made:
            old.unlink()
    for name, (mine, words) in made.items():
        data = {"invata": view(mine, lessons, onsets), **({"engleza": view(words, english)} if words else {}),
                **({"sunete": view(heard_in[name], sounds)} if heard_in.get(name) else {})}
        (folder / f"{name}.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


def write_versions(assets):
    """La publicare: fiecare fișier de conținut își spune versiunea, iar index.json le știe pe toate. O filă rămasă
    deschisă peste o publicare vede așa că meniul ei nu se mai potrivește cu lecțiile (joaca.js, json)."""
    versions = {}
    for path in [*sorted((assets / "lectii").glob("*.json")), *sorted((assets / "jocuri").glob("*.json"))]:
        if path.name != "index.json":
            text = path.read_text(encoding="utf-8")
            version = hashlib.sha1(text.encode()).hexdigest()[:10]
            path.write_text(dump({"versiune": version, **json.loads(text)}), encoding="utf-8")
            versions[path.relative_to(assets.parent).as_posix()] = version
    for view_file in sorted((assets / "audio" / "manifeste").glob("*.json")):
        versions[view_file.relative_to(assets.parent).as_posix()] = hashlib.sha1(view_file.read_bytes()).hexdigest()[:10]
    for index in (assets / "lectii" / "index.json", assets / "jocuri" / "index.json"):
        index.write_text(dump({**read(index), "versiuni": versions}), encoding="utf-8")


def main():
    stale = [path for path, content in build().items()
             if not path.exists() or path.read_text(encoding="utf-8") != dump(content)]
    if "--verifica" in sys.argv:
        for path in stale:
            print(f"[DE REFĂCUT] {path.relative_to(ROOT)}: rulează python3 scripts/lectii.py")
        return 1 if stale else 0
    for path in stale:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(dump(build()[path]), encoding="utf-8")
        print(f"scris: {path.relative_to(ROOT)}")
    write_views()
    voice_lines()  # spune dacă un nume de fișier are două texte
    return 0


if __name__ == "__main__":
    sys.exit(main())
