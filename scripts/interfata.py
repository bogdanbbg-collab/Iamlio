#!/usr/bin/env python3
"""Interfața conturilor și a abonamentului, la publicare (planificare/conturi/SPEC.md, secțiunile 1 și 8).

`stories.py stage` cheamă prepare(site, "oprit"), iar `stories.py abonament` pune modul din variabila ABONAMENT peste site-ul gata
pregătit: prepare(site, mod) înainte de amprentele fișierelor și finish(site, mod) la sfârșit:
- oprit (implicit): paginile, scripturile și stilul conturilor se scot din ce se publică; restul rămâne neatins;
- proba: paginile există, dar conținutul lor stă într-un <template>, arătat de cont.js doar cu cookie-ul de probă; noindex;
- pornit: se văd pentru toată lumea; textele „gratuit, fără cont” se schimbă după planificare/conturi/texte.json.

Cifrele (`<span data-cifra="lectii"></span>`) se scriu aici, din conținutul publicat: nicio cifră scrisă de mână.

Pentru teste, pe o copie a unui site deja pregătit: python3 scripts/interfata.py <folder> proba|pornit
"""
import json
import os
import re
import shutil
import sys
from html import escape as html_escape
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"
PLAN = ROOT / "planificare" / "conturi"

PRIVACY = "confidentialitate-conturi.html"  # la „pornit” ia locul lui confidentialitate.html
PAGES = ["abonament/index.html", "cont/index.html", "termeni.html", "retragere.html", PRIVACY]
ASSETS = ["assets/js/cont.js", "assets/js/cont-pagini.js", "assets/css/cont.css"]
IMAGES = [f"assets/img/abonament/{name}.webp" for name in ("poveste", "silabe", "piata", "ceas")]  # capturi din site, pentru abonament/
IN_SITEMAP = ["abonament/", "termeni.html", "retragere.html"]

PRICE = {"suma": 999, "moneda": "ron", "text": "9,99 lei"}
TRIAL_DAYS = 7
BLANK = re.compile(r"\[DE COMPLETAT[^\]]*\]")
NUMBER = re.compile(r'(<span data-cifra="([a-z-]+)">)[^<]*(</span>)')
OPERATOR = re.compile(r'(<span data-operator="([a-z]+)">)[^<]*(</span>)')
NOINDEX = '  <meta name="robots" content="noindex">\n'


def mode():
    """Modul cerut; orice altceva decât „proba” și „pornit” înseamnă oprit."""
    value = (os.environ.get("ABONAMENT") or "").strip().lower()
    return value if value in ("proba", "pornit") else "oprit"


def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


# ---------- cifrele ----------

def counted(count, one, many):
    """1 lecție, 3 lecții, 20 de lecții, 101 lecții, 300 de lecții."""
    if count == 1:
        return f"o {one}" if one in ("poveste", "lecție", "materie") else f"un {one}"
    last = count % 100
    return f"{count}{' de' if count >= 20 and (last == 0 or last >= 20) else ''} {many}"


def numbers(site):
    """Cifrele site-ului, numărate din ce se publică."""
    site = Path(site)
    games = read_json(site / "assets/jocuri/index.json")["jocuri"]
    lessons = read_json(site / "assets/lectii/index.json")
    return {
        "povesti": len(read_json(site / "stories/index.json")["stories"]),
        "jocuri": len(games),
        "niveluri": sum(g["niveluri"] for g in games),
        "lectii": len(lessons["lectii"]),
        "materii": len(lessons["materii"]),
        "varste": len({x["age"] for x in lessons["lectii"]}),
    }


WORDS = {"povesti": ("poveste", "povești"), "jocuri": ("joc", "jocuri"), "niveluri": ("nivel", "niveluri"),
         "lectii": ("lecție", "lecții"), "materii": ("materie", "materii")}


def spoken(config):
    """Ce se scrie în fiecare <span data-cifra>: „lectii” → 300, „lectii-text” → 300 de lecții, „lectii-gratuite” → 3 lecții."""
    found = config["cifre"]
    out = {key: str(value) for key, value in found.items() if isinstance(value, int)}
    for key, (one, many) in WORDS.items():
        out[f"{key}-text"] = counted(found[key], one, many)
        if key in config["gratuit"]:
            out[f"{key}-gratuite"] = counted(len(config["gratuit"][key]), one, many)
    out["pret"] = config["pret"]["text"]
    out["proba-zile"] = counted(config["proba_zile"], "zi", "zile")
    return out


def fill_numbers(html, texts):
    def put(match):
        if match[2] not in texts:
            raise KeyError(f"cifră necunoscută: data-cifra=\"{match[2]}\"")
        return match[1] + texts[match[2]] + match[3]

    return NUMBER.sub(put, html)


def write_config(site, wanted):
    """assets/cont.json: ce știe pagina despre mod, preț, partea gratuită și cifre. Ce scrie deja serverul rămâne."""
    path = Path(site) / "assets/cont.json"
    known = read_json(path) if path.is_file() else {}
    config = {"pret": PRICE, "proba_zile": TRIAL_DAYS, "gratuit": read_json(PLAN / "gratuit.json"), **known, "mod": wanted}
    config["cifre"] = {**numbers(site), **(known.get("cifre") or {})}
    path.write_text(json.dumps(config, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    return config


# ---------- paginile ----------

def operator(wanted):
    """Cine oferă accesul, din variabile de mediu: repository-ul e public, deci datele nu stau în el. Fără ele (și mereu în probă, ca să nu
    apară în paginile publice înainte de vreme) se scriu exemple marcate clar. Întoarce datele și ce lipsește pentru „pornit”."""
    def env(name):
        return " ".join((os.environ.get("OPERATOR_" + name) or "").split()) if wanted == "pornit" else ""

    missing = [f"variabila OPERATOR_{name}" for name in ("NUME", "ADRESA") if not env(name)]
    who = env("NUME") or "[EXEMPLU: numele creatorului]"
    if env("FORMA") and env("FORMA").lower() not in who.lower().split():
        who += " " + env("FORMA")
    if env("CUI"):
        who += ", CUI " + env("CUI")
    return {"identitate": who, "adresa": env("ADRESA") or "[EXEMPLU: adresa creatorului]", "email": env("EMAIL") or "contact@iamlio.ro",
            "telefon": env("TELEFON")}, missing


def fill_operator(html, who):
    texts = {key: html_escape(value) for key, value in {**who, "telefon": f" sau mă suni la {who['telefon']}" if who["telefon"] else ""}.items()}
    return OPERATOR.sub(lambda m: m[1] + texts[m[2]] + m[3], html)


def blanks(folder=PUBLIC):
    """Locurile rămase de completat (date, termene) în paginile conturilor: cu ele, modul „pornit” nu se publică."""
    found = []
    for name in PAGES:
        path = Path(folder) / name
        if path.is_file():
            found += [f"{name}: {text}" for text in BLANK.findall(path.read_text(encoding="utf-8"))]
    return found


def edit(path, change):
    text = path.read_text(encoding="utf-8")
    new = change(text)
    if new != text:
        path.write_text(new, encoding="utf-8")


def add_script(html, wanted):
    """cont.js vine imediat după iamlio.js, ca lista de jocuri, lecții și povești să știe ce e încuiat."""
    if "assets/js/cont.js" in html or "assets/js/iamlio.js" not in html:
        return html
    html = re.sub(r'(\n\s*<script src="assets/js/iamlio\.js[^"]*" defer></script>)',
                  rf'\1\n  <script src="assets/js/cont.js" data-mod="{wanted}" defer></script>', html, count=1)
    if "assets/css/cont.css" not in html:
        html = html.replace("</head>", '  <link rel="stylesheet" href="assets/css/cont.css">\n</head>', 1)
    return html


def hide_for_trial(html):
    """În probă, cine nu are cookie-ul vede doar atât; conținutul adevărat îl pune cont.js din <template>."""
    if 'name="robots"' not in html:
        html = html.replace("</head>", NOINDEX + "</head>", 1)
    return re.sub(r"(<main[^>]*>)(.*)(</main>)", lambda m: (
        '<main class="legal" id="simplu">\n    <h1>Pagina aceasta se pregătește</h1>\n    <p>Între timp, Lio te așteaptă cu '
        'povești, jocuri și lecții.</p>\n    <p><a class="pill" href="./">Înapoi la Lio</a></p>\n  </main>\n'
        f'  <template id="proba">{m[1]}{m[2]}{m[3]}</template>'), html, count=1, flags=re.S)


def html_pages(site):
    return [*sorted(site.glob("*.html")), *sorted(site.glob("*/index.html")), *sorted(site.glob("metoda/*/index.html"))]


def prepare(site, wanted=None):
    site, wanted = Path(site), wanted or mode()
    if wanted == "oprit":
        for name in [*PAGES, *ASSETS, *IMAGES]:
            (site / name).unlink(missing_ok=True)
        for name in [*PAGES, *IMAGES]:
            folder = (site / name).parent
            if folder != site and folder.is_dir() and not any(folder.iterdir()):
                folder.rmdir()
        return
    who, missing = operator(wanted)
    empty = missing + blanks()
    if wanted == "pornit" and empty and os.environ.get("ABONAMENT_TEST") != "1":
        raise SystemExit("Accesul cu plată nu poate fi pornit: lipsesc date din textele legale.\n  " + "\n  ".join(empty))
    for name in [*PAGES, *ASSETS, *IMAGES]:  # lipsesc doar dintr-un site pregătit înainte cu „oprit”
        if not (site / name).is_file():
            (site / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(PUBLIC / name, site / name)
    texts = spoken(write_config(site, wanted))
    server = site / "api/data/abonament.json"
    if server.is_file():  # mailurile cu confirmarea contractului spun și ele cine oferă accesul (api/mailuri.php)
        server.write_text(json.dumps({**read_json(server), "operator": who}, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    if wanted == "pornit":
        (site / PRIVACY).replace(site / "confidentialitate.html")
        edit(site / "confidentialitate.html", lambda html: html.replace(PRIVACY, "confidentialitate.html"))
    for page in html_pages(site):
        name = page.relative_to(site).as_posix()
        if name == "admin/index.html":
            continue
        if wanted == "proba" and name in PAGES:
            edit(page, hide_for_trial)
        edit(page, lambda html: add_script(fill_operator(fill_numbers(html, texts), who), wanted))


# ---------- după seo.py: textele, subsolul, sitemap-ul ----------

def footer_links(root, offer):
    """offer: legătura spre preț; doar unde o ține poarta părinților (cont.js), ca un copil să nu ajungă la ea."""
    return ((f' · <a href="{root}abonament/">Acces complet</a>' if offer else "") + f' · <a href="{root}termeni.html">Termeni</a>'
            f' · <a href="{root}retragere.html">Retrage-te din contract aici</a>')


def new_footer(html):
    """Lângă „Confidențialitate” din fiecare subsol: abonamentul, termenii și funcția de retragere."""
    head, mark, foot = html.rpartition("<footer")
    if not mark or "retragere.html" in foot:
        return html
    return head + mark + re.sub(r'(<a href="((?:\.\./)*)confidentialitate\.html"[^>]*>Confidențialitate</a>)',
                                lambda m: m[1] + footer_links(m[2], "assets/js/cont.js" in html), foot, count=1)


def mark_locked(html, free):
    """În pagina tehnicii, lecțiile și jocurile care cer acces complet o spun înainte să fie atinse."""
    def put(match):
        open_now = match[2] in free["lectii" if match[1] == "lectie" else "jocuri"]
        return match[0] if open_now else match[0].replace("</span></a>", " · 🔒 cu acces complet</span></a>")
    return re.sub(r'<a href="[^"]*(?:invata|jocuri)/\?(lectie|joc)=([a-z0-9-]+)"(?:(?!</a>).)*</a>', put, html, flags=re.S)


def finish(site, wanted=None):
    site, wanted = Path(site), wanted or mode()
    if wanted != "pornit":
        return
    config = read_json(site / "assets/cont.json")
    texts = spoken(config)
    changes = [(old, fill_numbers(new, texts)) for old, new in read_json(PLAN / "texte.json")]

    def reword(text):
        for old, new in changes:
            text = text.replace(old, new)
        return text

    for page in [*html_pages(site), *sorted(site.glob("p/*.html"))]:
        if page.parent.name != "admin":
            edit(page, lambda html: new_footer(reword(html)))
    for page in site.glob("metoda/*/index.html"):
        edit(page, lambda html: mark_locked(html, config["gratuit"]))
    for name in ("llms.txt", "llms-full.txt"):
        if (site / name).is_file():
            edit(site / name, reword)
    sitemap = site / "sitemap.xml"
    if sitemap.is_file():
        def add(xml):
            base = re.search(r"<loc>(https?://[^/<]+)", xml)[1]
            rows = [f"  <url>\n    <loc>{base}/{name}</loc>\n  </url>\n" for name in IN_SITEMAP if f"{base}/{name}<" not in xml]
            return xml.replace("</urlset>", "".join(rows) + "</urlset>")
        edit(sitemap, add)


if __name__ == "__main__":
    prepare(sys.argv[1], sys.argv[2])
    finish(sys.argv[1], sys.argv[2])
