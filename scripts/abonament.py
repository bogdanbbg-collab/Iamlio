#!/usr/bin/env python3
"""Partea de server a conturilor și abonamentului, la publicare (planificare/conturi/SPEC.md, secțiunile 1–3).

Site-ul se pregătește mereu întâi ca și când abonamentul ar fi oprit (așa trece și prin teste), apoi, dacă variabila
ABONAMENT e „proba” sau „pornit”, `python3 scripts/stories.py abonament build/site`:
- scrie api/data/abonament.json (setările), api/data/abonament-pornit (semnul) și assets/cont.json (public);
- pune conținutul cu abonament în api/data/continut/, pe care serverul nu îl servește direct; la „pornit” îl scoate din
  partea publică;
- adaugă în .htaccess regula care trimite cererile lui prin api/continut.php;
- cu --secrete, scrie api/data/secrete.php din variabilele de mediu. Doar chiar înainte de urcarea pe host: testele rulează
  fără nicio cheie adevărată. Fișierul nu ajunge în repository, în artefacte sau în jurnal.
"""

import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FREE_FILE = ROOT / "planificare" / "conturi" / "gratuit.json"
AGES = ("3-4", "5-6", "7-8")
FREE_STORIES = 3

PRICE = {"suma": 999, "moneda": "ron", "text": "9,99 lei"}
TRIAL_DAYS = 7
SECRETS = ("STRIPE_SECRET_KEY", "DB_DSN", "DB_USER", "DB_PASSWORD", "SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASSWORD", "SMTP_FROM")

HTACCESS_ANCHOR = "  RewriteRule ^games(/.*)?$ /jocuri/ [R=301,L]\n"
CONTENT = r"^(stories/[a-z0-9-]+/story\.json|assets/(?:jocuri|lectii)/[a-z0-9-]+\.json)$"


def mode():
    """Modul cerut de variabila ABONAMENT; orice altceva decât „proba” și „pornit” înseamnă oprit."""
    value = (os.environ.get("ABONAMENT") or "").strip().lower()
    return value if value in ("proba", "pornit") else "oprit"


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


def free_content(site):
    """Partea gratuită, verificată: 3 povești, câte un joc și câte o lecție la fiecare vârstă, toate publicate."""
    free = read(FREE_FILE)
    stories = {s["id"] for s in read(site / "stories/index.json")["stories"]}
    games = {g["id"]: g["age"] for g in read(site / "assets/jocuri/index.json")["jocuri"]}
    lessons = {x["id"]: x["age"] for x in read(site / "assets/lectii/index.json")["lectii"]}
    problems = [f"poveste necunoscută: {i}" for i in free["povesti"] if i not in stories]
    if len(set(free["povesti"])) != FREE_STORIES:
        problems.append(f"trebuie exact {FREE_STORIES} povești gratuite")
    for kind, known in (("jocuri", games), ("lectii", lessons)):
        if sorted(known.get(i, i) for i in free[kind]) != list(AGES):
            problems.append(f"{kind}: trebuie exact unul pentru fiecare vârstă ({', '.join(AGES)})")
    if problems:
        raise SystemExit("planificare/conturi/gratuit.json: " + "; ".join(problems))
    return free


def numbers(site):
    """Cifrele site-ului, numărate din ce se publică: se schimbă singure la fiecare poveste, joc sau lecție nouă."""
    games = read(site / "assets/jocuri/index.json")["jocuri"]
    lessons = read(site / "assets/lectii/index.json")
    return {"povesti": len(read(site / "stories/index.json")["stories"]), "jocuri": len(games),
            "niveluri": sum(g["niveluri"] for g in games), "lectii": len(lessons["lectii"]),
            "materii": len(lessons["materii"]), "varste": len({x["age"] for x in lessons["lectii"]})}


def progress_ids(site):
    """Numele sub care se ține progresul (iamlio.js, jocuri.js, invata.js): serverul nu salvează altceva în cont."""
    stories = [s["id"] for s in read(site / "stories/index.json")["stories"]]
    lessons = read(site / "assets/lectii/index.json")
    games = [name for g in read(site / "assets/jocuri/index.json")["jocuri"]
             for name in (g["id"], *(f"{g['id']}-{level}" for level in range(1, g["niveluri"] + 1)))]
    return {"povesti": stories, "unitati": [u["id"] for u in lessons["unitati"]],
            "activitati": [*games, *(f"poveste-{s}" for s in stories), *(f"lectie-{x['id']}" for x in lessons["lectii"]),
                           *(f"lectie-{u['rec']}" for u in lessons["unitati"] if u.get("rec"))]}


# ---------- ce e încuiat ----------

def strings(value):
    """Toate textele dintr-o bucată de conținut (și cheile)."""
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for key, item in value.items():
            yield key
            yield from strings(item)
    elif isinstance(value, list):
        for item in value:
            yield from strings(item)


def free_part(name, content, free):
    """Un fișier de jocuri sau lecții din care rămâne doar partea gratuită. Recapitulările cer toată unitatea, deci nu sunt
    gratuite; textele comune ale fișierului (replici, cuvinte) rămân doar cele folosite de ce e gratuit."""
    kind = "jocuri" if name.startswith("assets/jocuri/") else "lectii"
    kept = [x for x in content[kind] if x["id"] in free[kind]]
    out = {"versiune": content.get("versiune"), "incuiat": len(kept) < len(content[kind]) or bool(content.get("recapitulari")), kind: kept}
    if not kept:
        return out
    used = set(strings(kept))
    units = {x.get("unit") for x in kept}
    for key, value in content.items():
        if key in ("versiune", kind):
            continue
        if key == "recapitulari":
            out[key] = []
        elif key == "parinti":
            out[key] = {unit: card for unit, card in value.items() if unit in units}
        elif key in ("replici", "cuvinte") and isinstance(value, dict):
            out[key] = {k: v for k, v in value.items() if k in used}
        elif kind == "jocuri":
            out[key] = value  # obiectele și laudele jocului
    if out.get("cuvinte"):  # și replicile de care au nevoie cuvintele rămase
        used |= set(strings(out["cuvinte"]))
        out["replici"] = {k: v for k, v in content.get("replici", {}).items() if k in used}
    return out


def locked_files(site, free):
    """Fișierul întreg → varianta gratuită (None la povești). Ce e gratuit în întregime nu e în listă."""
    out = {}
    for story in read(site / "stories/index.json")["stories"]:  # cele personalizate au link secret și rămân ale familiei lor
        if story["id"] not in free["povesti"]:
            out[f"stories/{story['id']}/story.json"] = None
    for folder in ("jocuri", "lectii"):
        for path in sorted((site / "assets" / folder).glob("*.json")):
            if path.name in ("index.json", "comune.json"):  # meniul și replicile ritualului
                continue
            name = f"assets/{folder}/{path.name}"
            part = free_part(name, read(path), free)
            if part["incuiat"]:
                out[name] = part
    return out


def htaccess_rule(wanted, open_files=()):
    if wanted == "pornit":
        # și un fișier întreg rămas de la o publicare veche trece prin continut.php: nu contează dacă există
        names = "|".join(name.replace(".", r"\.") for name in open_files)
        return ("  # conținutul cu abonament (scris de scripts/abonament.py); cel gratuit în întregime rămâne servit direct\n"
                f"  RewriteRule ^(?:{names})$ - [L]\n"
                f"  RewriteRule {CONTENT} api/continut.php?f=$1 [L]\n")
    who = ("  # doar în browserul administratorului intrat în probă\n"
           "  RewriteCond %{HTTP_COOKIE} (?:^|;\\s*)iamlio_proba=\\d\n")
    return ("  # conținutul cu abonament (scris de scripts/abonament.py)\n" + who
            + f"  RewriteRule {CONTENT} api/continut.php?f=$1 [L]\n")


def prepare(site, wanted):
    """Partea de server, pe un site pregătit cu abonamentul oprit. Întoarce partea gratuită."""
    site = Path(site)
    data = site / "api" / "data"
    if (data / "abonament.json").exists():
        raise SystemExit("Abonamentul e deja pus pe acest site; pregătește-l din nou cu „stage”.")
    free = free_content(site)
    config = {"mod": wanted, "pret": PRICE, "proba_zile": TRIAL_DAYS, "gratuit": free, "cifre": numbers(site)}
    write(site / "assets" / "cont.json", config)
    locked = locked_files(site, free)
    open_files = sorted({f"stories/{s}/story.json" for s in free["povesti"]}
                        | {f"assets/{k}/{p.name}" for k in ("jocuri", "lectii") for p in (site / "assets" / k).glob("*.json")} - set(locked))
    for name, part in locked.items():
        source, target = site / name, data / "continut" / name
        target.parent.mkdir(parents=True, exist_ok=True)
        if wanted == "pornit":
            source.replace(target)
        else:
            target.write_bytes(source.read_bytes())
        if part is not None:
            write(data / "continut" / "gratuit" / name, part)
    card = "optional" if (os.environ.get("PROBA_CARD") or "").strip().lower() == "optional" else "mereu"
    write(data / "abonament.json", {"mod": wanted, "site": (os.environ.get("SITE_URL") or "https://iamlio.ro").rstrip("/"),
                                    "pret": PRICE, "proba_zile": TRIAL_DAYS, "proba_card": card, "incuiate": sorted(locked), "iduri": progress_ids(site)})
    (data / "abonament-pornit").write_text(wanted + "\n", encoding="utf-8")
    htaccess = site / ".htaccess"
    text = htaccess.read_text(encoding="utf-8")
    if text.count(HTACCESS_ANCHOR) != 1:
        raise SystemExit("public/.htaccess: nu găsesc locul regulii pentru conținutul cu abonament")
    htaccess.write_text(text.replace(HTACCESS_ANCHOR, HTACCESS_ANCHOR + htaccess_rule(wanted, open_files)), encoding="utf-8")
    print(f"[abonament] mod „{wanted}”: {len(locked)} fișiere cu abonament, gratuite: {sum(len(v) for v in free.values())} activități")
    return free


# ---------- secretele ----------

def php_string(value):
    return "'" + value.replace("\\", "\\\\").replace("'", "\\'") + "'"


def write_secrets(site):
    """api/data/secrete.php. În jurnal ajung doar numele celor puse, niciodată valorile."""
    found = {name: (os.environ.get(name) or "").strip() for name in SECRETS}
    path = Path(site) / "api" / "data" / "secrete.php"
    rows = "".join(f"    {php_string(name)} => {php_string(value)},\n" for name, value in found.items() if value)
    path.touch(mode=0o600)
    path.write_text("<?php\nreturn [\n" + rows + "];\n", encoding="utf-8")
    print("[abonament] secrete puse: " + (", ".join(name for name, value in found.items() if value) or "niciunul"))
