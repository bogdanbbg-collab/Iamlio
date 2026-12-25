"""Atelierul de imagini: variante de probă pentru imaginile poveștilor, fără să atingă site-ul.

Citește planificare/atelier.json și desenează variantele cerute în build/atelier/ (în GitHub Actions: workflow-ul
„Atelier de imagini”, care le pune la Artifacts). Nu modifică poveștile, nu face commit, nu publică nimic. Cine alege
o variantă o copiază el în public/stories/<id>/images/.

Formatul fișierului (ordinea din fișier e ordinea priorităților):

  {"id-poveste": {
      "personaje": {"Piu": {"descriere": "a small blue songbird with …"},
                    "Zâna": {"descriere": "…", "din": "pagina-12.webp", "decupaj": [0.63, 0.44, 0.87, 0.88]}},
      "coperta": {"imagePrompt": "…", "variante": 2},
      "03": {"imagePrompt": "…", "variante": 2}}}

„personaje” e opțional: o descriere scurtă doar pentru atelier (altfel cea din story.json; Lio are una scurtă, LIO) și,
cu „din” + „decupaj” (stânga, sus, dreapta, jos, ca fracții din imagine), fișa personajului se taie dintr-o imagine bună
a poveștii, ca noua imagine să semene cu celelalte pagini. imagePrompt descrie doar scena; personajele pe care le
numește primesc singure fișa și descrierea (cel mult patru), iar stilul se adaugă automat.

Doar Cloudflare FLUX.2 klein (gratuit), scris fix în cod: celelalte servicii nu primesc fișele personajelor sau pot
costa bani. Se numără fiecare cerere (și fișele, și reîncercările), nu doar imaginile reușite.
"""

import json
import os
import re
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

import consum
import imagini

ROOT = Path(__file__).resolve().parent.parent
JOB = ROOT / "planificare" / "atelier.json"
STORIES = ROOT / "public" / "stories"
BUDGET = ROOT / "rapoarte" / "buget-imagini.json"
OUT = ROOT / "build" / "atelier"
DEFAULT_MAX = 24
HARD_MAX = 40
MAX_VARIANTS = 4
MAX_CAST = 4
# Descrierea oficială are peste 500 de caractere și, în cele mai multe pagini, se taie la limita de 2048. Eșarfa e
# descrisă aici cum se vede în fișa lui Lio (legată scurt, în triunghi); „scarf” singur dă uneori o eșarfă lungă.
LIO = ("a small chubby lion cub with golden-yellow fur, a fluffy caramel mane with one curl on top, a short triangular "
       "turquoise neckerchief with yellow stars, and one tail with a caramel tuft")


class JobError(ValueError):
    """Fișierul sau parametrii sunt greșiți: se spune înainte de prima cerere, ca să nu se consume cota."""


class Stop(RuntimeError):
    """Limita de cereri a rulării a fost atinsă."""


class CountingOpener:
    """Trimite cererile și le numără; după limită nu mai trimite nimic."""

    def __init__(self, limit, opener=None):
        self.limit, self.opener, self.count, self.stopped = limit, opener or urllib.request.urlopen, 0, False

    def __call__(self, request, timeout):
        if self.count >= self.limit:
            self.stopped = True
            raise Stop("limita de cereri a rulării a fost atinsă")
        self.count += 1
        return self.opener(request, timeout=timeout)


def number(value, default, low, high, name):
    text = str(value or "").strip()
    if not text:
        return default
    if not re.fullmatch(r"[0-9]{1,3}", text) or not low <= int(text) <= high:
        raise JobError(f"{name}: trebuie un număr între {low} și {high}")
    return int(text)


def left_today(budget_path=BUDGET, now=None):
    """Câte imagini mai sunt azi (UTC) din cota Cloudflare, după buget-imagini.json (doar citit). Bugetul nu știe de
    fișe și de alte rulări ale atelierului; pentru ele rămâne oprirea la eroarea de cotă."""
    day = (now or datetime.now(timezone.utc)).date().isoformat()
    history = imagini.Budget(budget_path).history
    used = ((history.get(day[:7]) or {}).get("zile") or {}).get(day) or {}
    quota = int(imagini._number("CLOUDFLARE_IMAGES_DAY", consum.CLOUDFLARE_IMAGES_DAY))
    return max(0, quota - int(used.get("cloudflare", 0)))


def _keys(value, allowed, where):
    if not isinstance(value, dict) or set(value) - set(allowed):
        raise JobError(f"{where}: trebuie un obiect cu câmpurile {', '.join(allowed)}")


def story_cast(folder, story, custom, where):
    """Personajele poveștii, cu descrierile atelierului."""
    cast = {c["name"]: {"name": c["name"], "description": c["description"]} for c in story.get("characters") or []}
    if "Lio" in cast:
        cast["Lio"]["description"] = LIO
    if not isinstance(custom, dict) or set(custom) - set(cast):
        raise JobError(f"{where}: „personaje” are nume care nu sunt în story.json")
    for name, change in custom.items():
        _keys(change, ("descriere", "din", "decupaj"), f"{where}, {name}")
        cast[name]["description"] = str(change.get("descriere") or cast[name]["description"]).strip().rstrip(".")
        if "din" in change or "decupaj" in change:
            source, box = str(change.get("din")), change.get("decupaj")
            if not re.fullmatch(r"(coperta|pagina-\d\d)\.webp", source) or not (folder / "images" / source).is_file():
                raise JobError(f"{where}, {name}: „din” trebuie să fie o imagine a poveștii (ex. pagina-04.webp)")
            if (not isinstance(box, list) or len(box) != 4 or not all(isinstance(n, (int, float)) for n in box)
                    or not (0 <= box[0] < box[2] <= 1 and 0 <= box[1] < box[3] <= 1)):
                raise JobError(f"{where}, {name}: „decupaj” = [stânga, sus, dreapta, jos], între 0 și 1")
            cast[name]["crop"] = (folder / "images" / source, box)
    return list(cast.values())


def page_prompt(scene, cast):
    """(promptul pentru client, personajele din scenă). Personajele sunt cele numite în scenă."""
    present = [c for c in cast if re.search(rf"\b{re.escape(c['name'])}\b", scene)]
    listed = "; ".join(f"{c['name']}: {c['description']}" for c in present)
    return (f"Characters in this scene: {listed}. Setting: {scene}" if present else scene), present


def sent_length(prompt, present):
    """Cât are promptul trimis de fapt, netăiat."""
    return len(imagini.cast_intro(present) + imagini.scene_first(prompt, present, limit=None))


def load_job(path=JOB, stories=STORIES):
    """Lista imaginilor cerute, în ordinea din fișier; refuză tot fișierul dacă ceva e greșit."""
    try:
        job = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise JobError(f"{path}: nu se poate citi ({exc})") from exc
    if not isinstance(job, dict) or not job:
        raise JobError("fișierul trebuie să fie un obiect cu povești")
    images = []
    for story_id, pages in job.items():
        folder = Path(stories) / story_id
        if not re.fullmatch(r"[a-z0-9-]+", story_id) or not (folder / "story.json").is_file():
            raise JobError(f"{story_id}: povestea nu există")
        if not isinstance(pages, dict):
            raise JobError(f"{story_id}: trebuie un obiect cu pagini")
        story = json.loads((folder / "story.json").read_text(encoding="utf-8"))
        if story.get("personalized"):
            raise JobError(f"{story_id}: poveștile personalizate nu trec prin atelier (artefactele sunt publice)")
        cast = story_cast(folder, story, pages.get("personaje", {}), story_id)
        for key, wanted in pages.items():
            if key == "personaje":
                continue
            where = f"{story_id}/{key}"
            numbered = re.fullmatch(r"\d\d", key) and 1 <= int(key) <= len(story["pages"])
            if key != "coperta" and not numbered:
                raise JobError(f"{where}: pagina nu există (coperta sau două cifre, ex. 03)")
            _keys(wanted, ("imagePrompt", "variante"), where)
            scene, count = wanted.get("imagePrompt"), wanted.get("variante", 2)
            if not isinstance(scene, str) or not scene.strip():
                raise JobError(f"{where}: lipsește imagePrompt")
            if type(count) is not int or not 1 <= count <= MAX_VARIANTS:
                raise JobError(f"{where}: „variante” e un număr între 1 și {MAX_VARIANTS}")
            prompt, present = page_prompt(scene.strip(), cast)
            if len(present) > MAX_CAST:
                raise JobError(f"{where}: cel mult {MAX_CAST} personaje într-o imagine")
            length = sent_length(prompt, present)
            if length > imagini.CLOUDFLARE_MAX_PROMPT:
                raise JobError(f"{where}: promptul întreg are {length} de caractere; modelul primește doar "
                               f"{imagini.CLOUDFLARE_MAX_PROMPT}, scurtează scena")
            entry = story["cover"] if key == "coperta" else story["pages"][int(key) - 1]
            images.append({"story": story_id, "key": key, "prompt": prompt, "cast": present, "count": count,
                           "first": int(entry.get("imageVariant") or 0) + 1, "folder": folder,
                           "current": folder / str(entry.get("image") or "")})
    return images


def choose(images, wanted):
    """„id” (toată povestea) sau „id/03” (o pagină), separate prin spațiu; gol = tot fișierul."""
    names = (wanted or "").split()
    known = {i["story"] for i in images} | {f"{i['story']}/{i['key']}" for i in images}
    if set(names) - known:
        raise JobError("nu sunt în atelier.json: " + ", ".join(sorted(set(names) - known))[:300])
    return [i for i in images if not names or i["story"] in names or f"{i['story']}/{i['key']}" in names]


def prepare_sheets(folder, cast, target):
    """Pune în target fișele care există deja; ce lipsește desenează clientul (o singură dată pe poveste)."""
    from PIL import Image

    target.mkdir(parents=True, exist_ok=True)
    for character in cast:
        sheet = target / f"{imagini.character_slug(character['name'])}.png"
        own = folder / imagini.CHARACTER_DIR / sheet.name
        if sheet.exists():
            continue
        if character.get("crop"):
            source, (left, top, right, bottom) = character["crop"]
            with Image.open(source) as image:
                width, height = image.size
                image.convert("RGB").crop((round(left * width), round(top * height), round(right * width),
                                           round(bottom * height))).save(sheet)
        elif own.is_file():
            sheet.write_bytes(own.read_bytes())
        elif character["name"] == "Lio":
            sheet.write_bytes(imagini.LIO_SHEET.read_bytes())


def quota_error(text):
    return "4006" in text or "daily free allocation" in text


def run(images, limit, offset=0, out=OUT, opener=None, account="", token=""):
    """Desenează variantele, în ordine. Întoarce (rânduri de raport, cereri trimise, motivul opririi sau "")."""
    out = Path(out)
    counter = CountingOpener(limit, opener)
    rows, reason = [], ""
    for image in images:
        folder = out / image["story"]
        client = imagini.CloudflareClient(account, token, imagini.CLOUDFLARE_MODEL, image["story"], opener=counter,
                                          characters=image["cast"])
        # fără personaje: un folder gol, ca o eroare să nu treacă pe modelul vechi (alt aspect decât restul cărții)
        client.reference_dir = folder / imagini.CHARACTER_DIR
        for variant in range(image["first"] + offset, image["first"] + offset + image["count"]):
            name = f"{image['key']}-v{variant}.png"
            if counter.count >= limit:
                reason = f"s-a atins limita rulării ({limit} de cereri)"
                break
            try:
                prepare_sheets(image["folder"], image["cast"], client.reference_dir)
                imagini.save(client.images.generate(prompt=image["prompt"], variant=variant), folder / name)
            except Exception as exc:
                if counter.stopped:
                    reason = f"s-a atins limita rulării ({limit} de cereri)"
                elif quota_error(str(exc)):
                    reason = "s-a terminat cota gratuită Cloudflare a zilei"
                if reason:
                    break
                rows.append((image["story"], name, f"nu a mers: {str(exc)[:200]}"))
                continue
            rows.append((image["story"], name, "ok"))
        if reason:
            break
    return rows, counter.count, reason


def comparison(images, rows, out=OUT):
    """O planșă pe poveste: în stânga imaginea de acum, apoi variantele, câte un rând pe pagină."""
    from PIL import Image

    made = {(story, name) for story, name, result in rows if result == "ok"}
    for story in dict.fromkeys(story for story, _ in made):
        lines = []
        for image in (i for i in images if i["story"] == story):
            files = sorted(name for s, name in made if s == story and name.startswith(image["key"] + "-v"))
            if files:
                lines.append([image["current"]] + [Path(out) / story / name for name in files])
        board = Image.new("RGB", (600 * max(map(len, lines)), 400 * len(lines)), "white")
        for y, line in enumerate(lines):
            for x, path in enumerate(line):
                if path.is_file():
                    with Image.open(path) as picture:
                        board.paste(picture.convert("RGB").resize((596, 396)), (600 * x, 400 * y))
        board.save(Path(out) / story / "comparatie.jpg", quality=88)


def report(images, rows, count, reason):
    planned = sum(i["count"] for i in images)
    made = sum(result == "ok" for _, _, result in rows)
    lines = ["## Atelier de imagini", "", f"{made} din {planned} variante desenate, cu {count} cereri la Cloudflare "
             "(și fișele personajelor)." + (f" Oprit: {reason}." if reason else ""), "",
             "| Poveste | Imagine | Rezultat |", "| --- | --- | --- |"]
    clean = lambda text: re.sub(r"[|\r\n<>`]", " ", text)  # noqa: E731
    lines += [f"| {story} | {name} | {clean(result)} |" for story, name, result in rows]
    return "\n".join(lines) + "\n"


def main(argv=None, env=os.environ):
    argv = sys.argv[1:] if argv is None else argv
    if argv not in (["verifica"], ["genereaza"]):
        print("Folosire: python3 scripts/atelier.py verifica | genereaza")
        return 2
    try:
        limit = number(env.get("ATELIER_MAX"), DEFAULT_MAX, 1, HARD_MAX, "max_imagini")
        offset = number(env.get("ATELIER_DECALAJ"), 0, 0, 900, "decalaj")
        images = choose(load_job(), env.get("ATELIER_POVESTI"))
    except JobError as exc:
        print(f"Atelier: {exc}")
        return 1
    if argv == ["verifica"]:
        print(f"[OK] {len(images)} imagini, {sum(i['count'] for i in images)} variante, cel mult {limit} cereri")
        return 0
    if not env.get("CLOUDFLARE_ACCOUNT_ID") or not env.get("CLOUDFLARE_API_TOKEN"):
        print("Atelier: lipsesc CLOUDFLARE_ACCOUNT_ID și CLOUDFLARE_API_TOKEN")
        return 1
    left = left_today()
    if left < limit:
        print(f"Atelier: azi mai sunt cam {left} imagini în cota Cloudflare; limita rulării scade la atât.")
    rows, count, reason = run(images, min(limit, left), offset, account=env["CLOUDFLARE_ACCOUNT_ID"],
                              token=env["CLOUDFLARE_API_TOKEN"])
    comparison(images, rows)
    text = report(images, rows, count, reason)
    print(text)
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "raport.md").write_text(text, encoding="utf-8")
    if env.get("GITHUB_STEP_SUMMARY"):
        with open(env["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as handle:
            handle.write(text)
    # oprirea la limită sau la cotă nu e o eroare; „totul a picat” este
    return 0 if reason or any(result == "ok" for _, _, result in rows) else 1


if __name__ == "__main__":
    raise SystemExit(main())
