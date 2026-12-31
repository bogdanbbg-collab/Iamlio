#!/usr/bin/env python3
"""Instrumente pentru poveștile Iamlio.

Comenzi:
  prepare   repară automat poveștile, generează imaginile lipsă (dacă e configurat), optimizează, verifică
            și scrie rapoartele din rapoarte/ (folosit la publicare)
  stage     copiază în build/site doar ce se publică (poveștile care trec verificarea)
  abonament <folder> [--secrete]  pune conturile și abonamentul (variabila ABONAMENT: proba | pornit) pe un site pregătit de
            „stage”; --secrete scrie și cheile, doar chiar înainte de urcarea pe host
  status    iese cu eroare dacă vreo poveste nu trece verificarea
  new "Titlu"   creează o poveste nouă din șablon (public/stories/<id>/)
  template  regenerează sablon/story.json din scripts/canon.py
  optimize  transformă imaginile .png/.jpg în .webp (max 1536×1024) și actualizează story.json
  validate  verifică toate poveștile după REGULI_POVESTI.md
  personalizate  oprește publicarea dacă repository-ul e public și are povești personalizate
  audio     generează vocea lui Lio (mp3, edge-tts + regie de voce) pentru povești și replicile lui Lio
  verify-audio  verifică faptul că toate fișierele audio există și sunt bune
  index     regenerează public/stories/index.json
  all       optimize + validate + audio + verify-audio + index
"""

import asyncio
import hashlib
import json
import os
import re
import shutil
import sys
import unicodedata
from pathlib import Path

import abonament
import canon
import consum
import imagini
import lectii
import loturi
import pregatire
import seo
import voce

try:
    import interfata  # paginile și scripturile conturilor (planificare/conturi/SPEC.md, secțiunea 8)
except ImportError:
    interfata = None

ROOT = Path(__file__).resolve().parent.parent
STORIES_DIR = ROOT / "public" / "stories"
INDEX_FILE = STORIES_DIR / "index.json"
LIO_LINES_FILE = ROOT / "public" / "assets" / "lio-replici.json"
LIO_AUDIO_DIR = ROOT / "public" / "assets" / "audio"
SERVER_DATA_DIR = ROOT / "public" / "api" / "data"
GAMES_LINES_FILE = ROOT / "public" / "assets" / "jocuri-replici.json"
GAMES_AUDIO_DIR = LIO_AUDIO_DIR / "jocuri"
LESSONS_AUDIO_DIR = LIO_AUDIO_DIR / "invata"
ENGLISH_AUDIO_DIR = LIO_AUDIO_DIR / "engleza"
ENGLISH_VOICES = {"feminin": "en-GB-SoniaNeural"}  # cuvintele englezești, cu accent corect

# Lio are o singură voce, cea feminină; dacă se adaugă alta în voce.py, fiecare fișier se face în fiecare voce.
VOICES = voce.VOICES
TEMPLATE_FILE = ROOT / "sablon" / "story.json"
REPORTS_DIR = ROOT / "rapoarte"
PUBLICATIONS_FILE = REPORTS_DIR / "publicari.json"
BUILD_DIR = ROOT / "build" / "site"
LIO_PROFILE = {"name": "Lio", "voice": canon.LIO_VOICE}  # Lio e un pui: voce puțin mai înaltă
RASTER_EXTENSIONS = {".webp", ".jpg", ".jpeg", ".png"}
IMAGE_PATH = re.compile(r"^images/[a-z0-9][a-z0-9-]*\.(?:webp|png|jpe?g)$")
MAX_IMAGE_SIZE = (1536, 1024)
WEBP_QUALITIES = (82, 72, 62)  # se încearcă pe rând până imaginea scade sub MAX_IMAGE_KB
MIN_PAGES, MAX_PAGES = 6, 24
MIN_WORDS, MAX_WORDS = 20, 70
MIN_MINUTES, MAX_MINUTES = 2, 10
WORDS_PER_MINUTE = 130  # ritmul vocii edge-tts cu regia de voce
SECONDS_PER_PAGE_TURN = 2.5
MP3_BYTES_PER_SECOND = 48000 / 8  # edge-tts: mp3 mono 48 kbit/s
MAX_IMAGE_KB = 450
MIN_PROMPT_CHARS = 60
MIN_DESCRIPTION_CHARS = 40
AGES = {"3-5", "5-7", "3-7"}
ID_PATTERN = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
CEDILLA = re.compile("[şţŞŢ]")
LONG_SENTENCE_WORDS = 25
SUMMARY_WORDS = (8, 60)
# Cuvinte care de obicei nu au ce căuta într-o poveste pentru 3–7 ani (avertisment, nu eroare).
SENSITIVE_WORDS = ["moarte", "mort", "moartă", "murit", "sânge", "ucide", "omoară", "omorât", "armă", "pistol",
                   "cuțit", "bătaie", "prost", "proastă", "idiot", "urât", "drac", "iad", "înjur"]
REQUIRED_FIELDS = ["id", "title", "summary", "moral", "learning", "categories", "created", "illustrationStyle",
                   "characters", "cover", "pages", "review"]


def load_stories():
    stories = []
    for story_file in sorted(STORIES_DIR.glob("*/story.json")):
        try:
            data = json.loads(story_file.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError) as exc:
            data = {"_error": f"JSON invalid: {exc}"}
        if not isinstance(data, dict):
            data = {"_error": "story.json trebuie să fie un obiect JSON ({…}), nu o listă sau o valoare"}
        stories.append((story_file.parent, data))
    return stories


def word_count(text):
    return len(re.findall(r"[\wăâîșțĂÂÎȘȚ]+", text))


def plain(text):
    """Text fără diacritice, cu litere mici (pentru comparații)."""
    return "".join(c for c in unicodedata.normalize("NFD", text) if unicodedata.category(c) != "Mn").lower()


def estimated_minutes(pages):
    words = sum(word_count(p.get("text") or "") for p in pages)
    return words / WORDS_PER_MINUTE + len(pages) * SECONDS_PER_PAGE_TURN / 60


def check_image(folder, rel_path, label, errors, warnings):
    if not rel_path:
        errors.append(f"{label}: lipsește câmpul image")
        return
    path = pregatire.safe_image(folder, rel_path)
    if path is None:
        errors.append(f"{label}: calea imaginii trebuie să fie de forma images/nume.webp|png|jpg (primit: {rel_path})")
        return
    if not path.is_file():
        errors.append(f"{label}: imaginea {rel_path} nu există")
    elif path.stat().st_size > MAX_IMAGE_KB * 1024:
        warnings.append(f"{label}: {rel_path} are {path.stat().st_size // 1024} KB (recomandat sub {MAX_IMAGE_KB} KB)")


def validate_voice_profile(name, profile):
    if profile is None:
        return []
    errors = []
    if not isinstance(profile, dict):
        return [f"personajul {name}: voice trebuie să fie un obiect"]
    if "type" in profile and profile["type"] not in voce.CHARACTER_VOICES:
        errors.append(f"personajul {name}: voice.type trebuie să fie {' sau '.join(voce.CHARACTER_VOICES)}")
    if "chirp" in profile and profile["chirp"] not in voce.CHIRP_VOICES:
        errors.append(f"personajul {name}: voice.chirp trebuie să fie una dintre vocile {', '.join(voce.CHIRP_VOICES)}")
    for key, bounds in (("pitch", voce.CHARACTER_PITCH), ("rate", voce.CHARACTER_RATE)):
        value = profile.get(key, 0)
        if not isinstance(value, int) or not bounds[0] <= value <= bounds[1]:
            errors.append(f"personajul {name}: voice.{key} trebuie să fie un număr întreg între {bounds[0]} și {bounds[1]}")
    return errors


def validate_narration(page, character_names):
    """Regia de voce (opțională) trebuie să conțină exact cuvintele textului afișat."""
    narration = page.get("narration")
    if narration is None:
        return []
    if not isinstance(narration, list) or not narration:
        return ["narration trebuie să fie o listă de replici"]
    errors = []
    for item in narration:
        if not isinstance(item, dict) or not str(item.get("text") or "").strip():
            errors.append("narration: fiecare replică trebuie să aibă text")
            continue
        if item.get("mood", voce.NARRATOR_MOOD) not in voce.MOODS:
            errors.append(f"narration: ton necunoscut „{item.get('mood')}” (permise: {', '.join(voce.MOODS)})")
        if item.get("speaker") and item["speaker"] not in character_names:
            errors.append(f"narration: vorbitorul „{item['speaker']}” nu e în characters")
        pause = item.get("pause", 0)
        if not isinstance(pause, (int, float)) or not 0 <= pause <= voce.PAUSE_MAX:
            errors.append(f"narration: pause trebuie să fie între 0 și {voce.PAUSE_MAX} secunde")
    if not errors:
        spoken = re.findall(r"[\wăâîșțĂÂÎȘȚ]+", plain(" ".join(i["text"] for i in narration)))
        shown = re.findall(r"[\wăâîșțĂÂÎȘȚ]+", plain(page.get("text") or ""))
        if spoken != shown:
            errors.append("narration nu conține exact aceleași cuvinte ca text (vocea trebuie să citească ce scrie)")
    return errors


def validate_questions(folder, questions, image_errors, warnings):
    """Întrebările lui Lio (opționale): 1–3, fiecare cu 2–3 variante ilustrate (imagine sau emoji) și răspunsul corect."""
    if questions is None:
        return []
    if not isinstance(questions, list) or not 1 <= len(questions) <= canon.MAX_QUESTIONS:
        return [f"questions: între 1 și {canon.MAX_QUESTIONS} întrebări (sau deloc)"]
    errors = []
    low, high = canon.OPTIONS_PER_QUESTION
    for n, question in enumerate(questions, start=1):
        label = f"întrebarea {n}"
        if not isinstance(question, dict) or not str(question.get("text") or "").strip():
            errors.append(f"{label}: lipsește textul întrebării")
            continue
        if word_count(question["text"]) > canon.MAX_QUESTION_WORDS:
            errors.append(f"{label}: maximum {canon.MAX_QUESTION_WORDS} de cuvinte (e pentru copii mici)")
        options = question.get("options")
        if not isinstance(options, list) or not low <= len(options) <= high:
            errors.append(f"{label}: trebuie {low}–{high} variante de răspuns")
            continue
        for m, option in enumerate(options, start=1):
            if not isinstance(option, dict) or not str(option.get("text") or "").strip():
                errors.append(f"{label}, varianta {m}: lipsește textul")
                continue
            if option.get("image"):
                check_image(folder, option["image"], f"{label}, varianta {m}", image_errors, warnings)
            elif not str(option.get("emoji") or "").strip():
                errors.append(f"{label}, varianta {m}: are nevoie de o imagine (image) sau de un emoji")
        answer = question.get("answer")
        if not isinstance(answer, int) or isinstance(answer, bool) or not 0 <= answer < len(options):
            errors.append(f"{label}: answer trebuie să fie numărul variantei corecte, începând de la 0")
        explanation = question.get("explanation")
        if explanation is not None and (not isinstance(explanation, str) or word_count(explanation) > 40):
            errors.append(f"{label}: explanation e o frază scurtă (maximum 40 de cuvinte)")
    return errors


def validate_personalized(data):
    """Poveștile personalizate: doar prenumele copilului, link secret, aprobare înainte de a fi trimise."""
    personalized = data.get("personalized")
    if personalized is None:
        return []
    errors = []
    name = personal_name(data)
    if not isinstance(personalized, dict) or not re.fullmatch(r"[^\W\d_]+(?:[ -][^\W\d_]+)?", name) or len(name) > 20:
        errors.append("personalized.for: doar prenumele copilului (sau un alint), fără nume de familie, cifre sau alte date")
    elif not any(name.lower() in (p.get("text") or "").lower() for p in data.get("pages") or [] if isinstance(p, dict)):
        errors.append(f"personalized: prenumele „{name}” trebuie să apară în poveste")
    if not re.search(rf"-[a-z0-9]{{{canon.PERSONAL_SUFFIX_LENGTH},}}$", str(data.get("id", ""))):
        errors.append(f"o poveste personalizată are un id care se termină cu un cod aleator de minimum "
                      f"{canon.PERSONAL_SUFFIX_LENGTH} caractere (folosește: stories.py new \"Titlu\" --pentru Nume)")
    if not isinstance(data.get("approved", False), bool):
        errors.append("approved trebuie să fie true sau false")
    return errors


def narration_in_text(page):
    """Fiecare replică apare, în ordine, exact așa în textul paginii (pentru evidențierea sincronă)."""
    text, cursor = page.get("text") or "", 0
    for item in page.get("narration") or []:
        part = item.get("text") if isinstance(item, dict) else None
        at = text.find(part, cursor) if part else -1
        if at == -1:
            return False
        cursor = at + len(part)
    return True


def check_image_variant(entry, label, errors):
    """imageVariant (opțional): numărul încercării de desen pentru o imagine refăcută (REGULI_POVESTI.md, secțiunea 10)."""
    variant = entry.get("imageVariant")
    if variant is not None and (isinstance(variant, bool) or not isinstance(variant, int) or not 0 <= variant <= 99):
        errors.append(f"{label}: imageVariant trebuie să fie un număr întreg între 0 și 99")


def check_animation(entry, label, errors, warnings):
    """Animația paginii (REGULI_POVESTI.md, secțiunea 6): o mișcare de cameră și un efect, din listele oficiale."""
    animation = entry.get("animation")
    if animation is None:
        warnings.append(f"{label}: lipsește animation (mișcarea camerei și efectul); se alege automat la publicare")
        return
    if not isinstance(animation, dict):
        errors.append(f"{label}: animation trebuie să fie un obiect {{\"camera\": …, \"effect\": …}}")
        return
    if animation.get("camera") not in canon.CAMERAS:
        errors.append(f"{label}: animation.camera necunoscută „{animation.get('camera')}” (permise: {', '.join(canon.CAMERAS)})")
    if animation.get("effect", "none") not in canon.EFFECTS:
        errors.append(f"{label}: animation.effect necunoscut „{animation.get('effect')}” (permise: {', '.join(canon.EFFECTS)})")


def validate_story(folder, data):
    """Verifică o poveste. O structură neașteptată devine o eroare a acestei povești, nu oprește restul."""
    if not isinstance(data, dict):
        return ["story.json trebuie să fie un obiect JSON"], []
    if "_error" in data:
        return [data["_error"]], []
    shape = structure_errors(data)
    if shape:
        return shape, []
    try:
        return check_story(folder, data)
    except Exception as exc:  # orice altă formă ciudată a datelor
        return [f"structură neașteptată în story.json ({type(exc).__name__}: {exc})"], []


def structure_errors(data):
    """Tipurile câmpurilor, verificate înainte de orice altă regulă."""
    errors = []
    expect = {"title": str, "summary": str, "moral": str, "created": str, "illustrationStyle": str,
              "characters": list, "pages": list, "cover": dict, "review": dict, "tags": list, "questions": list,
              "personalized": dict}
    for key, kind in expect.items():
        if key in data and data[key] is not None and not isinstance(data[key], kind):
            errors.append(f"câmpul '{key}' trebuie să fie {dict(str='text', list='listă', dict='obiect')[kind.__name__]}")
    if "verified" in data and not isinstance(data["verified"], bool):
        errors.append("câmpul 'verified' trebuie să fie true sau false")
    for n, page in enumerate(data.get("pages") if isinstance(data.get("pages"), list) else [], start=1):
        if not isinstance(page, dict):
            errors.append(f"pagina {n} trebuie să fie un obiect cu text, narration, image, imagePrompt")
        elif "text" in page and not isinstance(page["text"], str):
            errors.append(f"pagina {n}: text trebuie să fie text")
    for character in data.get("characters") if isinstance(data.get("characters"), list) else []:
        if not isinstance(character, dict):
            errors.append("fiecare personaj din characters trebuie să fie un obiect cu name și description")
            break
    return errors


def check_story(folder, data):
    errors, warnings = [], []

    for field in REQUIRED_FIELDS:
        if not data.get(field):
            errors.append(f"lipsește câmpul obligatoriu '{field}'")

    story_id = data.get("id", "")
    if story_id != folder.name:
        errors.append(f"id-ul '{story_id}' trebuie să fie identic cu numele folderului '{folder.name}'")
    if not ID_PATTERN.match(folder.name):
        errors.append("numele folderului trebuie să conțină doar litere mici fără diacritice, cifre și cratime")
    for path in sorted(folder.rglob("*")) if folder.is_dir() else []:
        rel = path.relative_to(folder).as_posix()
        if path.is_symlink():
            errors.append(f"{rel}: legăturile simbolice nu sunt permise într-o poveste")
        elif path.is_file() and not STORY_FILE.match(rel):
            warnings.append(f"{rel}: fișier necunoscut, nu se publică (într-o poveste intră doar story.json, "
                            "images/ și audio/)")

    title = (data.get("title") or "").strip()
    if title and word_count(title) > 10:
        errors.append(f"titlul are {word_count(title)} cuvinte (maximum 10; recomandat 2–7)")
    if data.get("age", "3-7") not in AGES:
        errors.append(f"age trebuie să fie unul dintre {', '.join(sorted(AGES))}")

    categories = data.get("categories")
    if categories is not None and (not isinstance(categories, list) or not 1 <= len(categories) <= canon.MAX_CATEGORIES
                                   or len(set(categories)) != len(categories)
                                   or any(c not in canon.CATEGORIES for c in categories)):
        errors.append(f"categories: alege 1–{canon.MAX_CATEGORIES} categorii dintre {', '.join(canon.CATEGORIES)}")

    learning = data.get("learning")
    if learning is not None and (not isinstance(learning, list) or not 1 <= len(learning) <= 3
                                 or not all(isinstance(x, str) and x.strip() for x in learning)):
        errors.append("learning trebuie să fie o listă cu 1–3 lucruri de învățat")

    characters = data.get("characters") or []
    for character in characters:
        name = character.get("name") or "?"
        if not character.get("name"):
            errors.append("un personaj nu are nume")
        if len(character.get("description") or "") < MIN_DESCRIPTION_CHARS:
            errors.append(f"personajul {name}: descrierea vizuală lipsește sau e prea scurtă")
        if character.get("knownCharacter") and not character.get("source"):
            errors.append(f"personajul {name}: e marcat knownCharacter, dar lipsește source")
        errors.extend(validate_voice_profile(name, character.get("voice")))
    character_names = {c.get("name") for c in characters}

    texts = [title, data.get("summary", ""), data.get("moral", "")]
    cover = data.get("cover") or {}
    check_image(folder, cover.get("image"), "copertă", errors, warnings)
    check_animation(cover, "copertă", errors, warnings)
    check_image_variant(cover, "copertă", errors)
    if len(cover.get("imagePrompt") or "") < MIN_PROMPT_CHARS:
        errors.append("copertă: lipsește imagePrompt sau e prea scurt")

    pages = data.get("pages") or []
    if not MIN_PAGES <= len(pages) <= MAX_PAGES:
        errors.append(f"povestea are {len(pages)} pagini (trebuie {MIN_PAGES}–{MAX_PAGES})")
    for number, page in enumerate(pages, start=1):
        label = f"pagina {number}"
        text = (page.get("text") or "").strip()
        texts.append(text)
        words = word_count(text)
        if not MIN_WORDS <= words <= MAX_WORDS:
            errors.append(f"{label}: are {words} cuvinte (trebuie {MIN_WORDS}–{MAX_WORDS})")
        if re.search(r"\d", text):
            warnings.append(f"{label}: conține cifre; scrie numerele în litere pentru citirea cu voce")
        check_animation(page, label, errors, warnings)
        check_image_variant(page, label, errors)
        if not page.get("narration"):
            errors.append(f"{label}: lipsește regia de voce (narration) — vezi REGULI_POVESTI.md, secțiunea 7")
        errors.extend(f"{label}: {m}" for m in validate_narration(page, character_names))
        if isinstance(page.get("narration"), list) and not narration_in_text(page):
            errors.append(f"{label}: replicile din narration nu sunt copiate exact (cu aceeași punctuație) din text; "
                          "rulează `python3 scripts/stories.py prepare` (le copiază automat din text)")
        for sentence in re.split(r"(?<=[.!?…])\s+", text):
            if word_count(sentence) > LONG_SENTENCE_WORDS:
                warnings.append(f"{label}: o propoziție are {word_count(sentence)} cuvinte; împarte-o (ideal sub 15)")
        found = [w for w in SENSITIVE_WORDS if re.search(rf"\b{w}\b", text.lower())]
        if found:
            warnings.append(f"{label}: verifică dacă e potrivit pentru 3–7 ani: {', '.join(found)}")
        check_image(folder, page.get("image"), label, errors, warnings)
        prompt = page.get("imagePrompt") or ""
        if len(prompt) < MIN_PROMPT_CHARS:
            errors.append(f"{label}: lipsește imagePrompt sau e prea scurt (imaginea trebuie să descrie pagina)")
            continue
        for character in characters:
            name = plain(character.get("name") or "")
            if name and re.search(rf"\b{re.escape(name)}\b", plain(text)) and name not in plain(prompt):
                warnings.append(f"{label}: {character['name']} apare în text, dar nu și în imagePrompt")

    if data.get("summary") and not SUMMARY_WORDS[0] <= word_count(data["summary"]) <= SUMMARY_WORDS[1]:
        warnings.append(f"summary ar trebui să aibă {SUMMARY_WORDS[0]}–{SUMMARY_WORDS[1]} cuvinte")

    if pages:
        minutes = estimated_minutes(pages)
        if not MIN_MINUTES <= minutes <= MAX_MINUTES:
            errors.append(f"durata estimată e {minutes:.1f} minute (trebuie {MIN_MINUTES}–{MAX_MINUTES})")

    errors.extend(validate_questions(folder, data.get("questions"), errors, warnings))
    errors.extend(validate_personalized(data))
    for question in data.get("questions") or []:
        if isinstance(question, dict):
            texts += [str(question.get("text", "")), str(question.get("explanation", ""))]
            texts += [str(o.get("text", "")) for o in question.get("options") or [] if isinstance(o, dict)]

    if any(CEDILLA.search(t) for t in texts):
        errors.append("folosește ș/ț cu virgulă, nu ş/ţ cu sedilă")
    if canon.PLACEHOLDER in json.dumps(data, ensure_ascii=False):
        errors.append(f"șablonul nu e completat: mai există „{canon.PLACEHOLDER}”")
    errors.extend(validate_quality(data))
    return errors, warnings


def validate_quality(data):
    """Regulile de calitate care nu țin de structură: stil, personaje identice, Lio, voce, autoevaluare."""
    errors = []
    pages = data.get("pages") or []
    characters = data.get("characters") or []
    style = data.get("illustrationStyle") or ""

    missing = [m for m in canon.STYLE_MARKERS if m not in style.lower()]
    if style and missing:
        errors.append(f"illustrationStyle nu e stilul Iamlio (lipsește: {', '.join(missing)}) — copiază-l din sablon/story.json")
    prompts = [("copertă", (data.get("cover") or {}).get("imagePrompt") or "")]
    prompts += [(f"pagina {n}", p.get("imagePrompt") or "") for n, p in enumerate(pages, start=1)]
    for label, prompt in prompts:
        if not prompt:
            continue
        if style and style not in prompt:
            errors.append(f"{label}: imagePrompt trebuie să conțină illustrationStyle cuvânt cu cuvânt (același stil pe toate imaginile)")
        for character in characters:
            name, description = character.get("name") or "", character.get("description") or ""
            if name and description and re.search(rf"\b{re.escape(plain(name))}\b", plain(prompt)) and description not in prompt:
                errors.append(f"{label}: {name} apare în imagePrompt, dar fără descrierea completă din characters (personajele trebuie să arate identic)")

    for character in characters:
        name = character.get("name") or ""
        if name == "Lio":
            description = (character.get("description") or "").lower()
            if not all(m in description for m in canon.LIO_MARKERS):
                errors.append("Lio: folosește descrierea oficială a lui Lio (REGULI_POVESTI.md, secțiunea 4)")
            if character.get("voice") != canon.LIO_VOICE:
                errors.append(f"Lio: folosește profilul de voce oficial {json.dumps(canon.LIO_VOICE)}")
        if character.get("knownCharacter") and len(character.get("description") or "") < canon.MIN_KNOWN_CHARACTER_DESCRIPTION:
            errors.append(f"{name}: un personaj cunoscut are nevoie de o descriere vizuală foarte detaliată (fidelă originalului)")

    with_voice = {c.get("name") for c in characters if c.get("voice")}
    moods = set()
    for number, page in enumerate(pages, start=1):
        narration = page.get("narration") if isinstance(page.get("narration"), list) else []
        moods.update(item.get("mood", voce.NARRATOR_MOOD) for item in narration if isinstance(item, dict))
        speakers = {item.get("speaker") for item in narration if isinstance(item, dict) and item.get("speaker")}
        if "—" in (page.get("text") or "") and narration and not speakers:
            errors.append(f"pagina {number}: are dialog, dar nicio replică din narration nu are speaker")
        for speaker in sorted(speakers - with_voice):
            errors.append(f"pagina {number}: {speaker} vorbește, dar nu are profil de voce (voice) în characters")
    if pages and len(moods) < canon.MIN_DISTINCT_MOODS:
        errors.append(f"regia de voce folosește doar {len(moods)} tonuri; folosește cel puțin {canon.MIN_DISTINCT_MOODS} ca povestea să nu sune monoton")

    errors.extend(validate_review(data.get("review"), len(pages)))
    return errors


def validate_review(review, page_count):
    if review is None:
        return []
    if not isinstance(review, dict):
        return ["review trebuie să fie un obiect cu autoevaluarea poveștii"]
    errors = []
    for key, meaning in canon.REVIEW_FIELDS.items():
        value = review.get(key)
        if key == "umor":
            moments = value if isinstance(value, list) else []
            pages = [int(m.group(1)) for m in (re.match(r"\s*pagina (\d+)\s*:", str(x)) for x in moments) if m]
            if len(pages) < canon.MIN_HUMOR_MOMENTS or len(pages) != len(moments):
                errors.append(f"review.umor: cel puțin {canon.MIN_HUMOR_MOMENTS} momente amuzante, fiecare de forma „pagina N: …”")
            elif any(not 1 <= p <= page_count for p in pages):
                errors.append("review.umor: o pagină indicată nu există")
        elif not isinstance(value, str) or len(value.strip()) < canon.MIN_REVIEW_CHARS:
            errors.append(f"review.{key}: scrie {meaning}")
    return errors


def optimize_image(folder, rel_path):
    """Micșorează imaginea la MAX_IMAGE_SIZE și o salvează ca .webp. Întoarce noua cale relativă."""
    from PIL import Image

    path = pregatire.safe_image(folder, rel_path)
    if path is not None and not path.exists() and path.with_suffix(".webp").is_file():
        # aceeași imagine folosită de două ori (de ex. o pagină și o variantă a unei întrebări): a fost deja optimizată
        return str(Path(rel_path).with_suffix(".webp"))
    if path is None or path.suffix.lower() not in RASTER_EXTENSIONS or not path.is_file() or path.is_symlink():
        return rel_path  # căile nesigure nu se ating; validarea le respinge
    target = path.with_suffix(".webp")
    with Image.open(path) as img:
        too_big = img.width > MAX_IMAGE_SIZE[0] or img.height > MAX_IMAGE_SIZE[1]
        if path.suffix.lower() == ".webp" and not too_big and path.stat().st_size <= MAX_IMAGE_KB * 1024:
            return rel_path
        img = img.convert("RGBA" if img.mode in ("RGBA", "LA", "P") else "RGB")
        img.thumbnail(MAX_IMAGE_SIZE, Image.LANCZOS)
        for quality in WEBP_QUALITIES:
            img.save(target, "WEBP", quality=quality, method=6)
            if target.stat().st_size <= MAX_IMAGE_KB * 1024:
                break
    if target != path:
        path.unlink()
    print(f"    🖼  {folder.name}/{rel_path} → {target.name} ({target.stat().st_size // 1024} KB)")
    return str(Path(rel_path).with_suffix(".webp"))


def image_entries(data):
    """Toate locurile din story.json care au o imagine: coperta, paginile, variantele întrebărilor."""
    entries = [data.get("cover") or {}] + [p for p in data.get("pages") or [] if isinstance(p, dict)]
    for question in data.get("questions") or []:
        if isinstance(question, dict):
            entries += [o for o in question.get("options") or [] if isinstance(o, dict) and o.get("image")]
    return entries


def cmd_optimize():
    for folder, data in load_stories():
        if "_error" in data or structure_errors(data):
            continue  # structura greșită e raportată de validare
        changed = False
        entries = image_entries(data)
        for entry in entries:
            if entry.get("image"):
                new_path = optimize_image(folder, entry["image"])
                if new_path != entry["image"]:
                    entry["image"] = new_path
                    changed = True
        if changed:
            (folder / "story.json").write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return 0


def slugify(title):
    return pregatire.slugify(title)


def template_story(story_id="id-ul-povestii", title=f"{canon.PLACEHOLDER}: titlul poveștii"):
    todo = canon.PLACEHOLDER
    lio = {"name": "Lio", "description": canon.LIO_DESCRIPTION, "voice": canon.LIO_VOICE}
    page = {
        "text": f"{todo}: textul paginii (20–70 de cuvinte).",
        "narration": [{"text": f"{todo}: textul paginii (20–70 de cuvinte).", "mood": "calm"}],
        "image": "images/pagina-01.png",
        "imagePrompt": f"{canon.STYLE} Characters in this scene: Lio: {canon.LIO_DESCRIPTION}. "
                       f"Setting: {todo}. Action: {todo}. Emotions: {todo}. Important details: {todo}. Camera: {todo}.",
        "animation": {"camera": "zoom-in", "effect": "none"},
    }
    return {
        "id": story_id,
        "title": title,
        "summary": f"{todo}: una-două propoziții care îi fac pe copii curioși.",
        "age": "3-7",
        "moral": f"{todo}: morala, o singură propoziție pozitivă.",
        "learning": [f"{todo}: ce învață copilul"],
        "created": "2026-01-01",
        "tags": [],
        "illustrationStyle": canon.STYLE,
        "characters": [lio],
        "cover": {
            "image": "images/coperta.png",
            "imagePrompt": f"{canon.STYLE} Characters in this scene: Lio: {canon.LIO_DESCRIPTION}. Setting: {todo}. Action: {todo}.",
            "animation": {"camera": "zoom-in", "effect": "none"},
        },
        "pages": [page],
        "categories": [],
        "review": {key: f"{todo}: {meaning}" for key, meaning in canon.REVIEW_FIELDS.items()},
        # bariera: povestea apare în bibliotecă abia după ce imaginile au fost privite una câte una (secțiunea 10)
        "verified": False,
    }


def write_json(path, data):
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def cmd_template():
    TEMPLATE_FILE.parent.mkdir(exist_ok=True)
    write_json(TEMPLATE_FILE, template_story())
    print(f"Șablon actualizat: {TEMPLATE_FILE.relative_to(ROOT)}")
    return 0


def cmd_new(title, for_name=""):
    import secrets
    import string
    from datetime import date

    story_id = slugify(title)
    if for_name:  # link secret: un cod aleator la final
        alphabet = string.ascii_lowercase + string.digits
        story_id += "-" + "".join(secrets.choice(alphabet) for _ in range(canon.PERSONAL_SUFFIX_LENGTH))
    folder = STORIES_DIR / story_id
    if not story_id or folder.exists():
        print(f"Nu pot crea „{story_id}”: id gol sau povestea există deja.")
        return 1
    (folder / "images").mkdir(parents=True)
    data = template_story(story_id, title)
    data["created"] = date.today().isoformat()
    if for_name:
        data["personalized"] = {"for": for_name}
        data["approved"] = False
    write_json(folder / "story.json", data)
    print(f"Poveste nouă: public/stories/{story_id}/story.json — completează tot ce e marcat „{canon.PLACEHOLDER}”.")
    return 0


def cmd_prepare():
    """Repară, completează imaginile, optimizează și verifică; scrie câte un raport pentru fiecare poveste."""
    repairs = {}
    image_budget = imagini.Budget(REPORTS_DIR / "buget-imagini.json")
    for story_file in sorted(STORIES_DIR.glob("*/story.json")):
        folder = story_file.parent
        try:
            data = json.loads(story_file.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError):
            continue  # validarea raportează JSON-ul invalid
        if not isinstance(data, dict) or structure_errors(data):
            continue  # structura greșită se raportează; nu încercăm să reparăm ce nu înțelegem
        try:
            repairs[folder.name] = prepare_one(folder, data, image_budget)
        except Exception as exc:
            repairs[folder.name] = ([], [f"repararea automată a eșuat ({type(exc).__name__}: {exc})"], 0)
    image_budget.save()
    cmd_optimize()
    write_reports(repairs)
    return 0


def prepare_one(folder, data, image_budget):
    """Repară o poveste; întoarce (modificări, note, imagini generate). Scrie story.json dacă s-a schimbat ceva."""
    if True:
        original = json.dumps(data, ensure_ascii=False, sort_keys=True)
        changes, notes, made = [], [], 0
        new_folder = pregatire.rename_folder(folder, data)
        if new_folder != folder:
            changes.append(f"folderul „{folder.name}” a fost redenumit „{new_folder.name}”")
            folder = new_folder
        data, repaired = pregatire.prepare(folder, data)
        changes += repaired
        if imagini.missing(folder, data):
            if imagini.enabled():
                made_changes, errors, made = imagini.generate_missing(folder, data, budget=image_budget)
                changes += made_changes
                notes += errors
            else:
                notes.append("lipsesc imagini: generează-le și salvează-le în images/ cu numele din story.json "
                             "(sau proprietarul proiectului poate activa generarea automată: gratuit cu Cloudflare, secretele "
                             "CLOUDFLARE_ACCOUNT_ID și CLOUDFLARE_API_TOKEN, cu rezerva gratuită POLLINATIONS_API_KEY, "
                             "ori cu plată cu OPENAI_API_KEY)")
        if json.dumps(data, ensure_ascii=False, sort_keys=True) != original:
            write_json(folder / "story.json", data)
        return changes, notes, made


def write_reports(repairs):
    import os
    import tempfile
    from datetime import datetime, timezone

    REPORTS_DIR.mkdir(exist_ok=True)
    now = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    rows, summary = [], ["## Poveștile Iamlio", ""]
    seen = set()
    for folder, data in load_stories():
        errors, warnings = validate_story(folder, data)
        changes, notes, _ = repairs.get(folder.name, ([], [], 0))
        title = data.get("title") or folder.name
        published = not errors
        if errors and ID_PATTERN.match(folder.name):
            with tempfile.TemporaryDirectory() as workdir:
                found = previous_published(folder.name, workdir, data)
            if found:
                notes = notes + [f"pe site rămâne versiunea publicată anterior (commit {found[1][:7]}) până când "
                                 "corectezi problemele de mai sus"]
        seen.add(f"{folder.name}.md")
        write_if_changed(REPORTS_DIR / f"{folder.name}.md",
                         report_text(folder.name, str(title), published, changes, errors, notes, warnings, now,
                        personal=bool(personal_name(data)), approved=data.get("approved") is True,
                        verified=data.get("verified") is not False), now)
        status = ("⏳ în verificare" if data.get("verified") is False else "✅ publicată") if published else "❌ nepublicată"
        rows.append(f"| [{title}]({folder.name}.md) | {status} | {len(errors)} | {len(changes)} |")
        summary.append(f"- {status}: **{title}** — {len(errors)} de corectat, {len(changes)} reparate automat")
        print(f"[{'OK' if published else 'EROARE'}] {folder.name}: {len(changes)} reparate automat, {len(errors)} de corectat")
        for message in errors:
            print(f"    ✗ {message}")
    for old in REPORTS_DIR.glob("*.md"):
        if old.name not in seen and old.name not in ("README.md", "buget-imagini.md"):
            old.unlink()
    write_if_changed(REPORTS_DIR / "README.md",
        "# Rapoartele poveștilor\n\n"
        "Generate automat la fiecare publicare. Un AI care a adăugat sau a modificat o poveste citește raportul ei "
        "și corectează tot ce scrie la „De corectat”, până când raportul spune „publicată”.\n\n"
        f"Ultima verificare: {now}\n\n| Poveste | Stare | De corectat | Reparate automat |\n| --- | --- | --- | --- |\n"
        + "\n".join(rows) + "\n", now)
    summary_file = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary_file:
        with open(summary_file, "a", encoding="utf-8") as handle:
            handle.write("\n".join(summary) + "\n")
    return 0


def write_if_changed(path, text, stamp):
    """Scrie raportul doar dacă s-a schimbat altceva decât ora verificării (fără commit-uri inutile)."""
    if path.exists():
        old = path.read_text(encoding="utf-8")
        old_stamp = re.search(r"\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC", old)
        if old_stamp and old.replace(old_stamp.group(0), "") == text.replace(stamp, ""):
            return
    path.write_text(text, encoding="utf-8")


def report_text(story_id, title, published, changes, errors, notes, warnings, when, personal=False, approved=False,
                verified=True):
    import os

    state = ("✅ PUBLICATĂ" if verified else "⏳ ÎN VERIFICARE (gata tehnic, încă nu e în bibliotecă)") if published \
        else "❌ NEPUBLICATĂ"
    lines = [f"# {title}", "",
             f"**Stare: {state}** · verificată la {when}", "",
             f"Poveste: `public/stories/{story_id}/story.json`", ""]
    if errors:
        lines += ["## De corectat (de aceea nu este publicată)", ""] + [f"- {e}" for e in errors] + [""]
    if notes:
        lines += ["## Note de la publicare", ""] + [f"- {n}" for n in notes] + [""]
    if personal:
        site = (os.environ.get('SITE_URL') or 'https://iamlio.ro').rstrip('/')
        if approved:
            lines += ["## Poveste personalizată", "",
                      f"- Link secret (nu apare în bibliotecă și nici în motoarele de căutare): {site}/poveste.html?id={story_id}",
                      "- **Aprobată** — link-ul poate fi trimis părinților.", ""]
        else:
            lines += ["## Poveste personalizată", "",
                      "- **Așteaptă aprobarea.** Până atunci NU este publică: o poate deschide doar administratorul, "
                      f"intrat în panou ({site}/admin/): {site}/poveste.html?previzualizare={story_id}",
                      "- Dacă e în regulă, cere AI-ului „aprobă povestea " + story_id + "” (sau pune "
                      "`\"approved\": true` în story.json). După publicare, link-ul pentru părinți va fi "
                      f"{site}/poveste.html?id={story_id}", ""]
    if changes:
        lines += ["## Reparat automat", "",
                  "Aceste lucruri au fost corectate automat în `story.json` (preia versiunea din repository înainte "
                  "de a modifica din nou povestea):", ""] + [f"- {c}" for c in changes] + [""]
    if warnings:
        lines += ["## Avertismente (merită verificate, dar nu blochează publicarea)", ""] + [f"- {w}" for w in warnings] + [""]
    lines += ["## Ce faci mai departe", ""]
    if published and not verified:
        site = (os.environ.get('SITE_URL') or 'https://iamlio.ro').rstrip('/')
        lines += ["1. Privește coperta și fiecare pagină din `images/` și compar-o cu textul (REGULI_POVESTI.md, "
                  "secțiunea 10, „Autocorectarea imaginilor”); refă imaginile greșite.",
                  "2. Abia când fiecare imagine arată pagina ei, pune `\"verified\": true` în story.json și fă commit: "
                  "atunci povestea apare în bibliotecă.",
                  f"3. Până atunci se poate vedea doar din panoul de administrare: {site}/poveste.html?previzualizare={story_id}"]
    elif published:
        lines.append("Nimic: povestea este pe site, cu vocea generată automat.")
    else:
        lines += ["1. Corectează în `story.json` (și în `images/`) fiecare punct de la „De corectat”, respectând "
                  "`REGULI_POVESTI.md`.",
                  "2. Rulează `python3 scripts/stories.py validate` dacă poți; trebuie să afișeze `[OK]`.",
                  "3. Fă commit pe `master`. După câteva minute, citește din nou acest raport.",
                  "4. Repetă până când starea este „PUBLICATĂ”."]
    return "\n".join(lines) + "\n"


MAX_HISTORY = 40  # câte versiuni anterioare ale unei povești se caută în istoricul git


def is_personal(data):
    """Orice urmă a câmpului „personalized”, chiar și scris greșit: la îndoială, povestea se tratează ca a unui copil."""
    return isinstance(data, dict) and data.get("personalized") is not None


def previous_published(story_id, workdir, current=None, repo=ROOT):
    """Cea mai recentă versiune din istoricul git a poveștii care trece verificarea și are vocea completă.
    Întoarce (folder extras, commit) sau None. Așa o poveste deja publicată nu dispare de pe site
    doar pentru că ultima ei modificare e greșită. „current” = story.json de acum (cu „_error”, dacă nu se poate citi).

    O versiune retrasă nu se întoarce: a unei povești personalizate se pune înapoi doar dacă povestea de acum e și ea
    personalizată și aprobată (dintr-un story.json care nu se poate citi nu se poate ști, deci nu); iar căutarea nu trece
    de o versiune pusă în verificare („verified”: false), fiindcă ce e înaintea ei e tocmai ce trebuia ascuns."""
    current = current if isinstance(current, dict) else {}
    approved = is_personal(current) and current.get("approved") is True
    if is_personal(current) and not approved:
        return None
    import io
    import subprocess
    import tarfile

    rel = f"public/stories/{story_id}"
    log = subprocess.run(["git", "log", f"-n{MAX_HISTORY}", "--format=%H", "--", rel],
                         cwd=repo, capture_output=True, text=True)
    if log.returncode != 0:
        return None
    for sha in log.stdout.split():
        archive = subprocess.run(["git", "archive", "--format=tar", sha, rel], cwd=repo, capture_output=True)
        if archive.returncode != 0:
            continue
        target = Path(workdir) / sha
        with tarfile.open(fileobj=io.BytesIO(archive.stdout)) as tar:
            tar.extractall(target, filter="data")
        folder = target / rel
        try:
            data = json.loads((folder / "story.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if not isinstance(data, dict):
            continue
        if is_personal(data) and not (approved and data.get("approved") is True):
            return None
        if validate_story(folder, data)[0] or missing_audio(folder / "audio", [name for name, _ in narration_items(data)]):
            if data.get("verified") is False:
                return None
            continue
        return folder, sha
    return None


SMALL_IMAGE = (768, 512)  # pentru telefoane: destul pentru ecranul lor, de câteva ori mai ușoară decât 1536×1024


def version_story_assets(folder, data):
    """images/x.webp → images/x.webp?v=<amprentă>: după o modificare, browserul nu mai arată imaginea veche.
    Pentru fiecare imagine se face și o variantă mică (images/x-mic.webp, „imageSmall”), aleasă de telefoane."""
    from PIL import Image, ImageOps

    for entry in image_entries(data):
        path = pregatire.safe_image(folder, entry.get("image"))
        if path is None or not path.is_file():
            continue
        small = path.with_name(f"{path.stem}-mic.webp")
        try:
            with Image.open(path) as image:
                ImageOps.fit(image.convert("RGB"), SMALL_IMAGE, Image.LANCZOS).save(small, "WEBP", quality=78, method=6)
            rel = small.relative_to(folder).as_posix()
            entry["imageSmall"] = f"{rel}?v={hashlib.sha1(small.read_bytes()).hexdigest()[:10]}"
        except OSError:
            pass  # fără variantă mică, cititorul folosește imaginea mare
        entry["image"] = f"{entry['image']}?v={hashlib.sha1(path.read_bytes()).hexdigest()[:10]}"
    write_json(folder / "story.json", data)


# Dintr-un folder de poveste se publică doar aceste fișiere (nimic executabil, nicio legătură simbolică).
STORY_FILE = re.compile(r"^(story\.json|images/[a-z0-9][a-z0-9-]*\.(webp|png|jpe?g)|audio/manifest\.json"
                        r"|audio/feminin/[a-z0-9][a-z0-9-]*\.mp3)$")
STORY_DIRS = {"images", "audio", "audio/feminin"}


def story_ignore(directory, names, story_root):
    """Ce NU se copiază dintr-un folder de poveste: legături simbolice și orice fișier în afara listei permise."""
    skipped = []
    for name in names:
        path = directory / name
        rel = path.relative_to(story_root).as_posix()
        if path.is_symlink():
            skipped.append(name)
        elif path.is_dir():
            if rel not in STORY_DIRS:
                skipped.append(name)
        elif not STORY_FILE.match(rel):
            skipped.append(name)
    return skipped


def staging_ignore(directory, names):
    """La copierea site-ului: fără legături simbolice și fără vocile la care s-a renunțat; în poveștile din stories/
    doar fișierele permise."""
    directory = Path(directory)
    skipped = [n for n in names if (directory / n).is_symlink()]
    if directory == LIO_AUDIO_DIR or LIO_AUDIO_DIR in directory.parents:
        skipped += [n for n in names if n in voce.RETIRED_VOICES and n not in skipped]
    if directory == SERVER_DATA_DIR:
        # ce a scris un server pornit local (chei, baza de date, contoare) nu pleacă de pe calculator; în git e doar .htaccess
        skipped += [n for n in names if n != ".htaccess" and n not in skipped]
    if STORIES_DIR in directory.parents:
        story_root = STORIES_DIR / directory.relative_to(STORIES_DIR).parts[0]
        skipped += [n for n in story_ignore(directory, names, story_root) if n not in skipped]
    return skipped


def cmd_stage():
    """build/site = ce se publică: poveștile valide; pentru una invalidă, ultima ei versiune bună (dacă a existat)."""
    import tempfile

    current = {folder.name: data for folder, data in load_stories()}
    invalid = {folder.name for folder, data in load_stories() if validate_story(folder, data)[0]}
    if BUILD_DIR.exists():
        shutil.rmtree(BUILD_DIR)
    def ignore(directory, names):
        skipped = staging_ignore(directory, names)
        if Path(directory) == STORIES_DIR:
            # un folder fără story.json (poveste ștearsă pe jumătate) nu-și lasă imaginile și vocile pe site
            skipped += [n for n in names if n in invalid or (Path(directory, n).is_dir() and n not in current)]
        return skipped

    shutil.copytree(ROOT / "public", BUILD_DIR, ignore=ignore)
    # o poveste pusă în verificare („verified”: false) nu se întoarce pe site nici cu o versiune mai veche:
    # versiunea veche e tocmai cea care trebuia ascunsă (de ex. cu imagini greșite)
    checking = {name for name, data in current.items() if data.get("verified") is False}
    with tempfile.TemporaryDirectory() as workdir:
        for name in sorted(invalid):
            if name in checking:
                print(f"[în verificare] {name}: nu se publică nicio versiune până la verificarea imaginilor")
                continue
            found = previous_published(name, workdir, current[name]) if ID_PATTERN.match(name) else None
            if found:
                shutil.copytree(found[0], BUILD_DIR / "stories" / name,
                                ignore=lambda d, names, root=found[0]: story_ignore(Path(d), names, Path(root)))
                print(f"[versiunea anterioară] {name}: rămâne publicată versiunea din {found[1][:7]}")
            else:
                print(f"[nepublicată] {name}")
    entries, published, previews, personal, waiting = [], [], [], [], []
    for story_file in sorted((BUILD_DIR / "stories").glob("*/story.json")):
        data = json.loads(story_file.read_text(encoding="utf-8"))
        intro, outro = lio_texts(data)
        data["lio"] = {"intro": intro, "outro": outro}  # cititorul afișează ce spune Lio
        version_story_assets(story_file.parent, data)
        if personal_name(data):
            personal.append({"id": data["id"], "title": data.get("title", ""), "for": personal_name(data),
                             "approved": data.get("approved") is True})
        if data.get("verified") is False:
            # bariera: până când imaginile sunt verificate, doar previzualizare (din panoul de administrare)
            waiting.append({"id": data["id"], "title": data.get("title", "")})
            previews.append(story_file.parent)
            continue
        if personal_name(data) and data.get("approved") is not True:
            previews.append(story_file.parent)
            continue
        if personal_name(data):
            continue  # link secret: nu apare în bibliotecă sau în sitemap
        entries.append(index_entry(story_file.parent, data))
        published.append(data)
    by_id = {d["id"]: d for d in published}
    for entry in entries:
        entry["cover"] = f"stories/{entry['id']}/{by_id[entry['id']]['cover']['image']}"
    write_index(BUILD_DIR / "stories" / "index.json", entries)
    stage_previews(previews)
    lectii.write_views(BUILD_DIR / "assets")
    lectii.write_versions(BUILD_DIR / "assets")
    if interfata:
        interfata.prepare(BUILD_DIR, "oprit")  # paginile de cont se pun abia de cmd_abonament
    add_asset_versions(BUILD_DIR)
    library = json.loads((BUILD_DIR / "stories" / "index.json").read_text(encoding="utf-8"))
    seo.write_all(BUILD_DIR, library.get("stories") or [], published)
    # la final, ca să prindă și paginile făcute de seo.py (p/, categoriile) și manifestul aplicației
    add_image_versions(html_files(BUILD_DIR), image_versions(BUILD_DIR))
    write_admin_info(entries, personal, invalid, waiting)  # la final, ca mărimea site-ului să includă tot
    print(f"Pregătit pentru publicare: {BUILD_DIR} ({len(entries)} povești pe site)")
    return cmd_abonament(BUILD_DIR)


def cmd_abonament(site, secrets=False):
    """Pune conturile și abonamentul (variabila ABONAMENT: proba | pornit) pe un site gata pregătit; la „oprit” nu schimbă nimic."""
    site = Path(site)
    wanted = abonament.mode()
    if wanted == "oprit":
        print("[abonament] oprit: site-ul rămâne neschimbat")
        return 0
    if not interfata and os.environ.get("ABONAMENT_TEST") != "1":
        raise SystemExit("Abonamentul nu poate fi pus: lipsește interfața conturilor (scripts/interfata.py). Site-ul ar avea încuietori fără nicio "
                         "pagină în care să se deschidă.")
    free = abonament.prepare(site, wanted)
    if interfata:
        interfata.prepare(site, wanted)
    add_asset_versions(site)  # paginile și scripturile noi primesc și ele ?v=…
    if wanted == "pornit":
        seo.write_locked(site, set(free["povesti"]), site / "api" / "data" / "continut")
    add_image_versions(html_files(site), image_versions(site))
    if interfata:
        interfata.finish(site, wanted)
    if secrets:
        abonament.write_secrets(site)
    return 0


def html_files(site):
    return [*site.glob("*.html"), *site.glob("*/*.html"), *site.glob("metoda/*/*.html"), site / "manifest.webmanifest"]


def admin_password():
    """Parola administratorului: secretul ADMIN_PASSWORD (PREVIEW_PASSWORD, numele vechi, merge în continuare)."""
    import os

    return os.environ.get("ADMIN_PASSWORD") or os.environ.get("PREVIEW_PASSWORD") or ""


def stage_previews(folders):
    """Poveștile personalizate neaprobate NU rămân în partea publică (stories/): se mută în api/data/previzualizare/,
    pe care serverul nu îl servește direct, și se citesc doar prin api/previzualizare.php, după autentificarea
    administratorului. """
    password = admin_password()
    target = BUILD_DIR / "api" / "data" / "previzualizare"
    for folder in folders:
        if password:
            target.mkdir(parents=True, exist_ok=True)
            shutil.move(str(folder), str(target / folder.name))
            print(f"[previzualizare] {folder.name}: doar din panoul de administrare, până la aprobare")
        else:
            shutil.rmtree(folder)
            print(f"[nepublicată] {folder.name}: personalizată neaprobată; adaugă secretul ADMIN_PASSWORD "
                  "ca s-o poți previzualiza")
    write_admin_access(password)


ACTIVATION_MIN = 12  # semne, fără spații și liniuțe
PASSWORD_MIN = 14  # sub atâtea, publicarea merge, dar avertizează


def write_admin_access(password):
    """api/data/parola.json: ce îi trebuie serverului ca să lase administratorul să intre (api/paza.php). Ajung doar amprente cu sare ale
    parolei (ADMIN_PASSWORD) și codului de activare (ADMIN_ACTIVARE), plus adresa pentru avertizări (ADMIN_EMAIL). Fără amândouă
    secretele, panoul nu arată nimic: spune doar ce lipsește."""
    import os
    import secrets

    if not password:
        return
    if len(password) < PASSWORD_MIN:
        print(f"::warning::ADMIN_PASSWORD e scurtă: pune una de cel puțin {PASSWORD_MIN} semne, folosită doar la panou.")
    # PBKDF2 cu multe repetări: chiar dacă fișierul ar ajunge la cineva, parola nu se poate ghici ușor
    iterations = 200_000

    def digest(text, salt):
        return hashlib.pbkdf2_hmac("sha256", text.encode("utf-8"), salt.encode("utf-8"), iterations).hex()

    def fingerprint(text, purpose):
        salt = secrets.token_hex(16)
        # „id” rămâne același cât timp secretul e același: o publicare nu închide sesiunile, un secret nou da
        return {"alg": "pbkdf2-sha256", "iter": iterations, "salt": salt, "hash": digest(text, salt), "id": digest(text, purpose)[:16]}

    config = fingerprint(password, "iamlio-sesiuni")
    # se poate scrie cu spații, liniuțe sau litere mari; serverul îl compară la fel (activare_buna)
    activation = re.sub(r"[\s-]+", "", os.environ.get("ADMIN_ACTIVARE") or "").lower()
    if len(activation) >= ACTIVATION_MIN and activation != re.sub(r"[\s-]+", "", password).lower():
        config["activare"] = fingerprint(activation, "iamlio-activare")
    elif activation:
        print("::warning::ADMIN_ACTIVARE nu e bun: trebuie cel puțin 12 semne și să nu fie parola. Panoul de administrare rămâne închis.")
    email = (os.environ.get("ADMIN_EMAIL") or "").strip()
    if re.fullmatch(r"[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+", email):
        config["email"] = email
    target = BUILD_DIR / "api" / "data" / "parola.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(config) + "\n", encoding="utf-8")


def write_admin_info(entries, personal, invalid, waiting=()):
    """api/data/admin-info.json: ce știe panoul de administrare despre site (privat, ca toate datele din api/data):
    poveștile publicate, cele cu probleme, cele personalizate, versiunea publicată și costul imaginilor."""
    import os
    import subprocess
    from datetime import datetime, timezone

    try:
        commit = os.environ.get("GITHUB_SHA") or subprocess.run(
            ["git", "rev-parse", "HEAD"], cwd=ROOT, capture_output=True, text=True).stdout.strip()
    except OSError:
        commit = ""
    problems = []
    for folder, data in load_stories():
        if folder.name in invalid:
            errors = validate_story(folder, data)[0]
            title = data.get("title") if isinstance(data, dict) else ""
            problems.append({"id": folder.name, "title": title or folder.name, "errors": errors[:5], "count": len(errors)})
    try:
        budget = json.loads((REPORTS_DIR / "buget-imagini.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        budget = {}
    info = {
        "built": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "commit": commit,
        "categories": {key: {"label": label, "emoji": emoji} for key, (label, emoji) in canon.CATEGORIES.items()},
        "stories": [{k: e.get(k) for k in ("id", "title", "published", "minutes", "pages", "age", "categories")}
                    for e in entries],
        "problems": problems,
        "personal": personal,
        "verificare": list(waiting),
        "image_budget": budget,
        "gratuit": json.loads((ROOT / "planificare" / "conturi" / "gratuit.json").read_text(encoding="utf-8")),
        "disponibilitate": consum.availability(),
        "consum": consum.collect(REPORTS_DIR, BUILD_DIR, stories_dir=STORIES_DIR),
    }
    for r in info["consum"]["resurse"]:
        print(f"[consum] {r['nume']}: {r['folosit']} / {r['limita'] or '—'} {r['unitate']}"
              + (f" ({r['nota'][:120]})" if r["folosit"] is None else ""))
    target = BUILD_DIR / "api" / "data" / "admin-info.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(info, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


IMAGE_TYPES = (".webp", ".png", ".jpg", ".jpeg", ".svg", ".ico")
# o imagine a site-ului scrisă întreagă în HTML, CSS, JS sau manifest, cu sau fără un ?v= mai vechi
IMAGE_REF = re.compile(r"((?:assets|\.\.)/img/[\w./-]+?\.(?:webp|png|jpe?g|svg|ico)|favicon\.(?:png|ico))(\?v=\w+)?(?=[\"')\s])")


def image_versions(site):
    """Amprenta fiecărei imagini a site-ului (cale → ?v=). Iconițele 3D au o singură amprentă, a întregului folder:
    sunt sute, iar iconite.js le construiește adresa din codul emoji-ului."""
    files = [f for f in sorted((site / "assets" / "img").rglob("*")) if f.suffix in IMAGE_TYPES]
    versions = {f.relative_to(site).as_posix(): hashlib.sha1(f.read_bytes()).hexdigest()[:10] for f in files}
    icons = [path for path in versions if path.startswith("assets/img/iconite/")]
    if icons:
        folder = hashlib.sha1("".join(path + versions[path] for path in icons).encode()).hexdigest()[:10]
        versions.update({path: folder for path in icons}, **{"assets/img/iconite/": folder})
    for name in ("favicon.png", "favicon.ico"):
        if (site / name).is_file():
            versions[name] = hashlib.sha1((site / name).read_bytes()).hexdigest()[:10]
    return versions


def add_image_versions(files, versions):
    """lio.webp → lio.webp?v=<amprentă>. Serverul cere browserelor să țină imaginile 30 de zile: fără amprentă, cine a
    mai fost pe site ar vedea în continuare desenul vechi."""
    def tag(match):
        path = match[1].replace("../img/", "assets/img/", 1)
        return f"{match[1]}?v={versions[path]}" if path in versions else match[0]

    for file in files:
        text = file.read_text(encoding="utf-8")
        new = IMAGE_REF.sub(tag, text)
        if new != text:
            file.write_text(new, encoding="utf-8")


def puzzle_versions(site):
    """Imaginile de poveste din puzzle-uri: varianta lor mică (făcută de version_story_assets), cu aceeași adresă ca în povești."""
    names = {name for file in (site / "assets" / "jocuri").glob("*.json")
             for name in re.findall(r'"(stories/[a-z0-9-]+/images/[a-z0-9-]+)\.\w+"', file.read_text(encoding="utf-8"))}
    small = [site / f"{name}-mic.webp" for name in sorted(names)]
    return {f.relative_to(site).as_posix(): hashlib.sha1(f.read_bytes()).hexdigest()[:10] for f in small if f.is_file()}


def add_asset_versions(site):
    """style.css → style.css?v=<amprentă>: după o actualizare, browserele iau sigur fișierele noi, toate odată."""
    versions = image_versions(site)
    # întâi imaginile din CSS și JS (le schimbă conținutul, deci și amprenta), apoi CSS-ul și JS-ul din pagini
    common = site / "assets" / "js" / "iamlio.js"
    done = common.is_file() and "var IMAGE_VERSIONS = {};" not in common.read_text(encoding="utf-8")  # a doua oară (cmd_abonament)
    add_image_versions([f for f in (site / "assets").rglob("*") if f.suffix in (".css", ".js") and not (done and f == common)], versions)
    if common.is_file():  # pentru adresele compuse în JS: Iamlio.versioned("assets/img/lume/" + nume + ".webp")
        dynamic = {path: v for path, v in versions.items() if path.startswith("assets/img/lume/") or path.endswith("/")}
        dynamic.update(puzzle_versions(site))
        common.write_text(common.read_text(encoding="utf-8").replace(
            "var IMAGE_VERSIONS = {};", f"var IMAGE_VERSIONS = {json.dumps(dynamic, sort_keys=True)};", 1), encoding="utf-8")
    for page in [*site.glob("*.html"), *site.glob("*/index.html"), *site.glob("metoda/*/index.html")]:  # subpaginile au <base>
        html = page.read_text(encoding="utf-8")
        for asset in sorted((site / "assets").rglob("*")):
            if asset.suffix in (".css", ".js"):
                rel = asset.relative_to(site).as_posix()
                version = hashlib.sha1(asset.read_bytes()).hexdigest()[:10]
                html = html.replace(f'"{rel}"', f'"{rel}?v={version}"')
        page.write_text(html, encoding="utf-8")


def only_missing_images(errors):
    """Povestea e gata, doar așteaptă imaginile (cota gratuită a zilei): nu e o greșeală de corectat."""
    return bool(errors) and all(re.search(r"imaginea .* nu există", message) for message in errors)


def cmd_status():
    """Codul de ieșire e 1 (publicare „roșie”, cu e-mail de eșec) doar când o poveste are ceva de corectat; o poveste
    care așteaptă imaginile sau verificarea lor e o stare normală, nu un eșec."""
    invalid, waiting, checking = [], [], []
    for folder, data in load_stories():
        errors = validate_story(folder, data)[0]
        if only_missing_images(errors):
            waiting.append(folder.name)
        elif errors:
            invalid.append(folder.name)
        elif isinstance(data, dict) and data.get("verified") is False:
            checking.append(folder.name)
    if waiting:
        print("Așteaptă imaginile (se generează la o publicare următoare, când e cotă): " + ", ".join(waiting))
    if checking:
        print("În verificare (gata, dar încă nu în bibliotecă): " + ", ".join(checking))
    if invalid:
        print("Povești nepublicate, cu ceva de corectat (vezi rapoarte/): " + ", ".join(invalid))
        return 1
    print("Nicio poveste nu are ceva de corectat.")
    return 0


def cmd_validate():
    stories = load_stories()
    failed = False
    for folder, data in stories:
        errors, warnings = validate_story(folder, data)
        status = "EROARE" if errors else "OK"
        print(f"[{status}] {folder.name}")
        for message in errors:
            print(f"    ✗ {message}")
        for message in warnings:
            print(f"    ! {message}")
        if is_personal(data):
            print("    ! poveste personalizată: nu face commit cu ea cât timp repository-ul de pe GitHub e public "
                  "(oricine ar putea-o citi; publicarea se oprește)")
        failed = failed or bool(errors)
    print(f"{len(stories)} povești verificate.")
    return 1 if failed else 0


def cmd_personalizate():
    """Pentru publicare, când repository-ul e public: 1 dacă există vreo poveste personalizată. Jurnalul e și el public, deci
    se spune doar câte sunt, fără prenume și fără id (id-ul e link-ul secret)."""
    count = 0
    for folder in sorted(path for path in STORIES_DIR.iterdir() if path.is_dir()):
        try:
            text = (folder / "story.json").read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        try:
            count += is_personal(json.loads(text))
        except ValueError:
            count += '"personalized"' in text  # nu se poate citi, dar pomenește un copil
    if not count:
        print("Nicio poveste personalizată în repository.")
        return 0
    print(f"::error::Repository-ul e public și conține povești personalizate ({count}): oricine le poate citi. Nu se publică nimic. "
          "Șterge folderele lor din public/stories/ și rapoartele lor din rapoarte/ (din istoricul git se scot separat) sau fă "
          "repository-ul privat (GitHub: Settings, Change visibility).")
    return 1


def personal_name(data):
    personalized = data.get("personalized")
    return personalized.get("for", "").strip() if isinstance(personalized, dict) else ""


def lio_texts(data):
    """(salutul de la început, rămas-bunul de la final) ale lui Lio pentru această poveste."""
    name = personal_name(data)
    if name:
        return canon.LIO_PERSONAL_INTRO.format(name=name), canon.LIO_PERSONAL_OUTRO.format(name=name)
    first = (data.get("categories") or ["aventuri"])[0]
    pick = int(hashlib.sha1(str(data.get("id", "")).encode()).hexdigest(), 16)
    intros = canon.LIO_INTROS.get(first, canon.LIO_INTROS["aventuri"])
    outros = canon.LIO_OUTROS.get(first, canon.LIO_OUTROS["default"])
    return intros[pick % len(intros)], outros[pick % len(outros)]


def options_sentence(options):
    """„Lio, Ula sau Luna?” — variantele citite cu voce, pentru copiii care nu știu încă să citească."""
    texts = [str(o.get("text", "")).strip().rstrip(".!?") for o in options]
    return (", ".join(texts[:-1]) + " sau " + texts[-1] + "?") if len(texts) > 1 else (texts[0] + "?")


def narration_items(data):
    """Fișierele audio ale unei povești: (nume fișier, listă de bucăți cu intonație)."""
    Segment = voce.Segment
    intro, outro = lio_texts(data)
    bedtime = (data.get("categories") or [""])[0] == "de-culcare"
    items = [("coperta.mp3", [Segment(intro, "vesel", "Lio", 0.6),
                              Segment(f"{data['title']}.", "entuziasmat", "Lio")])]
    for number, page in enumerate(data["pages"], start=1):
        items.append((f"pagina-{number:02d}.mp3", voce.page_segments(page, data.get("characters") or [])))
    items.append(("final.mp3", [Segment("Sfârșit.", "calm", pause=0.6), Segment(data["moral"], "calm", pause=0.8),
                                Segment(outro, "somnoros" if bedtime else "vesel", "Lio")]))
    for number, question in enumerate(data.get("questions") or [], start=1):
        items.append((f"intrebare-{number}.mp3", [Segment(question["text"], "mirat", "Lio", 0.5),
                                                   Segment(options_sentence(question["options"]), "vesel", "Lio")]))
        if question.get("explanation"):
            items.append((f"raspuns-{number}.mp3", [Segment(question["explanation"], "vesel", "Lio")]))
    return items


AUDIO_CONCURRENCY = 6  # câte fișiere audio se generează deodată (edge-tts + ffmpeg)


def drop_retired_voices(audio_dir):
    """Fișierele unei voci la care s-a renunțat pot reapărea dintr-o publicare pornită înainte de schimbare."""
    for key in voce.RETIRED_VOICES:
        shutil.rmtree(audio_dir / key, ignore_errors=True)


async def generate_audio_set(audio_dir, items, characters, chirp=None, gemini=None, gemini_keys=(), style="",
                             gemini_digest=None):
    """Generează items pentru fiecare voce, doar ce s-a schimbat (după amprenta regiei), câte mai multe deodată.
    Motorul fiecărui fișier, de la cel mai expresiv: Gemini (povestitorul, cât permite cota zilnică, doar pentru
    vocile din gemini_keys), Chirp 3 HD, edge-tts. Un fișier făcut cu un motor de rezervă se reface cu cel mai bun
    la o publicare următoare (manifestul ține amprenta și motorul fiecărui fișier).
    gemini_digest: amprenta fișierelor făcute cu Gemini pe loturi (loturi.py), ca să fie recunoscute și păstrate."""
    manifest_file = audio_dir / "manifest.json"
    old = read_manifest(manifest_file)
    manifest = {}
    old_timing = old.get("timing") if isinstance(old.get("timing"), dict) else {}
    timing = {}
    motor = {}
    limit = asyncio.Semaphore(AUDIO_CONCURRENCY)

    def save(data):
        write_json_atomic(manifest_file, data)

    def digest_for(segments, key, engine):
        if engine == "gemini" and gemini_digest:
            return gemini_digest(segments, key)
        if engine == "gemini":
            text = "\n".join([voce.ENGINE_VERSION, "gemini", voce.GEMINI_PROMPT_VERSION, voce.gemini_voice(segments, key),
                              voce.gemini_prompt(segments, characters, style)])
        else:
            text = voce.fingerprint(segments, key, characters, engine)
        return hashlib.sha1(text.encode()).hexdigest()

    texts = dict(items)

    def current(previous, previous_timing, name, target, digest):
        return previous.get(name) == digest and target.exists() and name in previous_timing and \
            not voce.empty_lines(texts[name], previous_timing[name])  # cu o replică lipsă, fișierul se reface

    def fallback():
        return "chirp" if chirp and not chirp.broken else "edge"

    async def make(key, name, segments, target, previous, previous_timing):
        result, engine = None, None
        rel = target.relative_to(ROOT)
        if gemini and key in gemini_keys and gemini.available():
            try:
                # în afara limitei de fișiere simultane: cererile Gemini merg oricum una câte una
                result = await gemini.render(segments, key, characters, target, style)
                engine = "gemini"
                print(f"    🎭 {rel} (Gemini, povestitor)")
            except voce.GeminiUnavailable as exc:
                if gemini.budget.left() and not gemini.broken:
                    print(f"::warning::{rel}: {exc}; rămâne vocea de până acum")
        async with limit:
            if result is None and fallback() == "chirp":
                engine = "chirp"
                if current(previous, previous_timing, name, target, digest_for(segments, key, "chirp")):
                    result = previous_timing[name]
                else:
                    print(f"    🔊 {rel}")
                    try:
                        result = await voce.render(segments, key, characters, target, synth=chirp.synthesize,
                                                   engine="chirp", chirp=chirp)
                    except voce.ChirpUnavailable:
                        result = None  # motivul se afișează o singură dată, la final
            if result is None:
                engine = "edge"
                if current(previous, previous_timing, name, target, digest_for(segments, key, "edge")):
                    result = previous_timing[name]  # varianta edge-tts de dinainte e încă bună
                else:
                    print(f"    🔊 {rel} (edge-tts)")
                    result = await voce.render(segments, key, characters, target)
        timing[key][name] = result
        manifest[key][name] = digest_for(segments, key, engine)
        motor[key][name] = engine
        # scriem manifestul după fiecare fișier, ca o eroare să nu piardă munca făcută
        save({**old, **manifest, "timing": timing, "motor": motor})

    old_motor = old.get("motor") if isinstance(old.get("motor"), dict) else {}
    jobs = []
    for key in VOICES:
        (audio_dir / key).mkdir(parents=True, exist_ok=True)
        previous = old.get(key, {}) if isinstance(old.get(key), dict) else {}
        previous_timing = old_timing.get(key, {}) if isinstance(old_timing.get(key), dict) else {}
        previous_motor = old_motor.get(key, {}) if isinstance(old_motor.get(key), dict) else {}
        manifest[key], timing[key], motor[key] = {}, {}, {}
        for name, segments in items:
            target = audio_dir / key / name
            kept = None
            for engine in ("gemini", fallback()):
                digest = digest_for(segments, key, engine)
                if current(previous, previous_timing, name, target, digest):
                    kept = (engine, digest)
                    break
            wants_gemini = gemini and key in gemini_keys and gemini.available()
            if kept and (kept[0] == "gemini" or not wants_gemini):
                timing[key][name] = previous_timing[name]
                manifest[key][name] = kept[1]
                motor[key][name] = previous_motor.get(name, kept[0])
            else:
                jobs.append(make(key, name, segments, target, previous, previous_timing))
    results = await asyncio.gather(*jobs, return_exceptions=True)  # un fișier eșuat nu le oprește pe celelalte
    failed = [r for r in results if isinstance(r, BaseException)]
    if failed:
        raise RuntimeError(f"{len(failed)} fișiere audio nu s-au putut genera: {failed[0]}")

    order = [name for name, _ in items]
    for key in VOICES:
        manifest[key] = {name: manifest[key][name] for name in order}
        timing[key] = {name: timing[key][name] for name in order}
        for stale in (audio_dir / key).glob("*.mp3"):
            if stale.name not in manifest[key]:
                stale.unlink()
    for leftover in audio_dir.glob("*.mp3"):  # format vechi, fără folder pe voce
        leftover.unlink()
    drop_retired_voices(audio_dir)
    manifest["timing"] = timing
    manifest["motor"] = {key: {name: motor[key][name] for name in order if name in motor[key]} for key in VOICES}
    save(manifest)


# Grupurile de replici ale lui Lio din assets/lio-replici.json → fișierele lor audio și tonul lor.
LIO_GROUPS = {"replici": ("replica", "vesel"), "bravo": ("bravo", "entuziasmat"), "incearca": ("incearca", "calm")}


def lio_items():
    if not LIO_LINES_FILE.exists():
        return []
    groups = json.loads(LIO_LINES_FILE.read_text(encoding="utf-8"))
    items = []
    for key, (prefix, mood) in LIO_GROUPS.items():
        for n, text in enumerate(groups.get(key) or [], start=1):
            items.append((f"{prefix}-{n:02d}.mp3", [voce.Segment(text, mood, "Lio")]))
    return items


def games_items():
    """Ce spune Lio pe prima pagină și în jocuri: assets/jocuri-replici.json, grupat după ton → {id: text}."""
    if not GAMES_LINES_FILE.exists():
        return []
    moods = json.loads(GAMES_LINES_FILE.read_text(encoding="utf-8"))
    return [(f"{name}.mp3", [voce.Segment(text, mood, "Lio")]) for mood, lines in moods.items()
            for name, text in lines.items()]


def lesson_items():
    """Ce spune Lio în lecții (/invata/), cu aceleași nume ca în assets/js/invata.js: <lecție>-<n> (explicația; la engleză, `nota` cuvântului),
    <lecție>-<n>-q (întrebarea), <lecție>-<n>-d (ce se aude după răspuns), <lecție>-p<n> (ecranele „practica”) și <lecție>-p<n>-d (ce se aude după ele), <lecție>-final (provocarea) și cum-<cuvânt englezesc> (ce înseamnă, în română);
    apoi replicile lecțiilor și jocurilor cu tehnică (scripts/lectii.py)."""
    data = lectii.all_lessons()
    items = []
    meanings = set()

    def add(name, mood, *texts):
        items.append((f"{name}.mp3", [voce.Segment(text, mood, "Lio") for text in texts]))

    for lesson in data["lectii"]:
        for n, fact in enumerate(lesson.get("facts") or [], start=1):
            add(f"{lesson['id']}-{n}", "vesel", fact["teach"])
            # la 5–6 ani, variantele scrise (fără imagine) se și citesc, în ordine alfabetică, ca să nu dea răspunsul
            options = sorted(fact["options"])
            # (nu și la `citit`: acolo copilul le citește singur)
            words = lesson["age"] == "5-6" and not fact.get("citit") and all(len(o) > 1 and o[0].isalpha() for o in options)
            add(f"{lesson['id']}-{n}-q", "mirat", fact["ask"], *([options_sentence([{"text": o} for o in options])] if words else []))
            if fact.get("gata"):
                add(f"{lesson['id']}-{n}-d", "entuziasmat", fact["gata"])
        for n, word in enumerate(lesson.get("words") or [], start=1):
            if word.get("nota"):
                add(f"{lesson['id']}-{n}", "vesel", word["nota"])
            name = f"cum-{lectii.slug(word['en'])}"
            if name not in meanings:  # același cuvânt în două lecții = o singură înregistrare
                meanings.add(name)
                add(name, "vesel", data["cum"].replace("{ro}", word["ro"]))
        for n, screen in enumerate(lesson.get("practica") or [], start=1):
            add(f"{lesson['id']}-p{n}", "vesel", screen["say"])
            if screen.get("gata"):
                add(f"{lesson['id']}-p{n}-d", "entuziasmat", screen["gata"])
        final = lesson.get("sort") or lesson.get("order")
        if final:
            add(f"{lesson['id']}-final", "vesel", final["ask"])
    for mood, lines in data["replici"].items():
        for name, text in lines.items():
            add(name, mood, text)
    for name, (text, mood) in lectii.voice_lines().items():
        items.append((f"{name}.mp3", spaced_segments(text, mood)))
    return items


def spaced_segments(text, mood):
    """O replică în care silabele se spun rar („Bat din labe… ca… să.”): fiecare e o bucată cu pauză după ea, iar
    momentul fiecărei bucăți ajunge în manifest, ca laba lui Lio să bată odată cu vocea."""
    parts = lectii.parts_of(text)
    return [voce.Segment(part, mood, "Lio", voce.default_pause(part)) if len(parts) > 1 else voce.Segment(part, mood, "Lio")
            for part in parts]


def english_items():
    """Cuvintele englezești din lecții: (nume fișier, cuvânt)."""
    return list({f"en-{lectii.slug(word['en'])}.mp3": word["en"]
                 for lesson in lectii.all_lessons()["lectii"] for word in lesson.get("words") or []}.items())


async def generate_english():
    """Cuvintele englezești, cu voci englezești (edge-tts); doar cele noi sau schimbate și cele care nu au deja
    vocea lui Lio făcută cu Gemini (loturi.py)."""
    import edge_tts

    old = read_manifest(ENGLISH_AUDIO_DIR / "manifest.json")
    limit = asyncio.Semaphore(AUDIO_CONCURRENCY)

    async def synth(text, params, target):
        await edge_tts.Communicate(text, params, rate="-15%").save(str(target))

    async def make(key, name, text):
        digest = hashlib.sha1(f"{ENGLISH_VOICES[key]}|-15%|{text}".encode()).hexdigest()
        target = ENGLISH_AUDIO_DIR / key / name
        with_gemini = loturi.digest([voce.Segment(text)], key, "en-US")
        if (old.get(key) or {}).get(name) == with_gemini and target.exists():
            return key, name, with_gemini
        if (old.get(key) or {}).get(name) != digest or not target.exists():
            async with limit:
                print(f"    🔊 {target.relative_to(ROOT)}")
                await voce.render([voce.Segment(text)], key, [], target,
                                  synth=lambda words, _params, part: synth(words, ENGLISH_VOICES[key], part))
        return key, name, digest

    for key in VOICES:
        (ENGLISH_AUDIO_DIR / key).mkdir(parents=True, exist_ok=True)
    made = await asyncio.gather(*[make(key, name, text) for key in VOICES for name, text in english_items()])
    write_json_atomic(ENGLISH_AUDIO_DIR / "manifest.json",
                      {key: {name: digest for k, name, digest in made if k == key} for key in VOICES})
    drop_retired_voices(ENGLISH_AUDIO_DIR)


def shared_lines():
    """Replicile lui Lio din afara poveștilor care nu au încă vocea Gemini, pentru loturi (loturi.py): întâi laudele
    și încurajările, apoi restul jocurilor, lecțiile și, la urmă, cuvintele englezești."""
    lines = []

    def add(folder, group, items, rank, lang="ro-RO"):
        manifest = read_manifest(folder / "manifest.json")
        for key in VOICES:
            done = manifest.get(key) if isinstance(manifest.get(key), dict) else {}
            for name, segments in items:
                line = loturi.Line(group, folder, key, name, segments, rank(name), lang)
                if done.get(name) != line.digest or not line.target.exists():
                    lines.append(line)

    def by_name(name):
        return 0 if name.startswith(("bravo", "incearca", "bun-", "final-", "abtibild")) else 1

    add(LIO_AUDIO_DIR, "acasa", lio_items(), by_name)
    add(GAMES_AUDIO_DIR, "jocuri", games_items(), by_name)
    add(LESSONS_AUDIO_DIR, "invata", lesson_items(), lambda name: 2)
    add(ENGLISH_AUDIO_DIR, "engleza", [(name, [voce.Segment(word)]) for name, word in english_items()], lambda name: 3,
        "en-US")
    return lines


def adopt_line(line, mp3, timing):
    """Publică un fișier făcut pe loturi și verificat: întâi fișierul, apoi amprenta, motorul și momentele lui."""
    line.target.parent.mkdir(parents=True, exist_ok=True)
    shutil.move(str(mp3), str(line.target))
    manifest_file = line.folder / "manifest.json"
    manifest = read_manifest(manifest_file)
    manifest.setdefault(line.key, {})[line.name] = line.digest
    if "timing" in manifest:  # cuvintele englezești au doar amprente
        manifest["timing"].setdefault(line.key, {})[line.name] = timing
        manifest.setdefault("motor", {}).setdefault(line.key, {})[line.name] = "gemini"
    write_json_atomic(manifest_file, manifest)


def measure_onsets(folder=None):
    """debut.json: {fișier: [amprenta, [întârzierea sunetului în fiecare bucată]]}, măsurată o singură dată pe fișier."""
    from concurrent.futures import ThreadPoolExecutor

    folder = folder or LESSONS_AUDIO_DIR
    manifest, old = read_manifest(folder / "manifest.json"), read_manifest(folder / "debut.json")
    digests = manifest.get(lectii.VOICE) or {}

    def measure(name, times):
        known = old.get(name)
        if known and known[0] == digests[name][:10] and len(known[1]) == len(times):
            return known
        rate, pcm = voce.SAMPLE_RATE, voce.decode(folder / lectii.VOICE / name)
        return [digests[name][:10], [voce.onset(pcm[2 * int(a * rate):2 * int(b * rate)]) for a, b in times]]

    wanted = [(n, t) for n, t in ((manifest.get("timing") or {}).get(lectii.VOICE) or {}).items()
              if n in digests and lectii.on_clap(n, t)]
    with ThreadPoolExecutor(4) as pool:
        out = dict(zip([n for n, _ in wanted], pool.map(lambda x: measure(*x), wanted)))
    write_json_atomic(folder / "debut.json", out)


def shared_audio():
    """Vocile care nu țin de o poveste: (nume, folder, fișiere)."""
    return [group for group in (("replicile lui Lio", LIO_AUDIO_DIR, lio_items()),
                                ("jocurile lui Lio", GAMES_AUDIO_DIR, games_items()),
                                ("lecțiile lui Lio", LESSONS_AUDIO_DIR, lesson_items())) if group[2]]


def story_characters(data):
    characters = list(data.get("characters") or [])
    if not any(c.get("name") == "Lio" for c in characters):
        characters.append(LIO_PROFILE)
    return characters


def valid_stories():
    for folder, data in load_stories():
        errors, _ = validate_story(folder, data)
        if errors:
            print(f"[sărit] {folder.name} (nu trece validarea)")
            continue
        yield folder, data


def read_manifest(path):
    """Manifestul vocilor; unul lipsă sau stricat (o rulare întreruptă) înseamnă „totul de refăcut”, nu o eroare."""
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def write_json_atomic(path, data):
    """Scriere prin fișier temporar + redenumire: un fișier nu rămâne niciodată scris pe jumătate."""
    import os

    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def cmd_audio():
    """Vocile tuturor poveștilor; o poveste care eșuează (de ex. serviciul de voce nu răspunde) nu le oprește
    pe celelalte. La final, verify-audio spune exact ce lipsește.
    Gemini (povestitorul) are puține cereri gratuite pe zi: le primesc întâi replicile din jocuri și lecții (multe
    într-o cerere, loturi.py), apoi poveștile, cele mai noi întâi; restul fișierelor
    rămân cu Chirp până la zilele următoare."""
    failed = []
    published = read_json(REPORTS_DIR / "publicari.json")
    stories_found = sorted(valid_stories(), key=lambda item: published.get(item[0].name, "9999"), reverse=True)
    groups = [(folder.name, folder / "audio", narration_items(data), story_characters(data), bedtime_style(data))
              for folder, data in stories_found]
    chirp, gemini = make_chirp(), make_gemini()
    for label, audio_dir, items in shared_audio():
        print(f"[audio] {label}")
        try:
            asyncio.run(generate_audio_set(audio_dir, items, [LIO_PROFILE], chirp, gemini_digest=loturi.digest))
        except Exception as exc:  # noqa: BLE001
            failed.append(label)
            print(f"::warning::vocea pentru {label} nu s-a putut genera complet: {exc}")
    print("[audio] cuvintele englezești")
    try:
        asyncio.run(generate_english())
    except Exception as exc:  # noqa: BLE001
        failed.append("cuvintele englezești")
        print(f"::warning::cuvintele englezești nu s-au putut genera complet: {exc}")
    if gemini:  # jocurile și lecțiile primesc cota înaintea poveștilor: sunt puține cereri și se aud cel mai des
        try:
            asyncio.run(loturi.run(shared_lines(), gemini, loturi.Transcriber(gemini.key), LOTS_FILE, adopt_line))
        except Exception as exc:  # noqa: BLE001 — vocile de până acum rămân bune
            print(f"::warning::replicile nu s-au putut trece pe vocea Gemini: {exc}")
    gemini_keys = tuple(VOICES) if gemini else ()
    for label, audio_dir, group_items, characters, style in groups:
        print(f"[audio] {label}")
        try:
            asyncio.run(generate_audio_set(audio_dir, group_items, characters, chirp, gemini, gemini_keys, style))
        except Exception as exc:  # rețea, ffmpeg, limită de cereri
            failed.append(label)
            print(f"::warning::vocea pentru {label} nu s-a putut genera complet: {exc}")
    if chirp:
        chirp.budget.save()
        write_voice_report(chirp)
        if chirp.broken:
            print(f"::warning::vocile Google Chirp 3 HD nu au putut fi folosite ({chirp.broken}); "
                  "s-a folosit edge-tts, iar la o publicare următoare se încearcă din nou")
    if gemini:
        gemini.budget.save()
        print(f"[audio] Gemini: {gemini.made} fișiere refăcute azi cu povestitorul "
              f"({gemini.budget.used}/{gemini.budget.limit} cereri folosite)"
              + (f"; oprit: {gemini.broken}" if gemini.broken else ""))
    measure_onsets()
    lectii.write_views()  # fiecare pagină își ia doar partea ei din manifestul lecțiilor
    return 1 if failed else 0


def read_json(path):
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def bedtime_style(data):
    if (data.get("categories") or [""])[0] == "de-culcare":
        return "This is a bedtime story: soft, calm and cozy, getting a little sleepier towards the end."
    return ""


GEMINI_BUDGET_FILE = REPORTS_DIR / "buget-gemini-voce.json"
LOTS_FILE = REPORTS_DIR / "voce-loturi.json"


def make_gemini():
    """Povestitorul Gemini, dacă e configurată cheia GEMINI_API_KEY și a mai rămas cotă azi."""
    key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not key or os.environ.get("GEMINI_TTS_DAILY", "").strip() == "0":
        return None
    budget = voce.GeminiBudget(GEMINI_BUDGET_FILE)
    print(f"[audio] Gemini TTS: {budget.used}/{budget.limit} cereri folosite azi")
    return voce.Gemini(key, budget)


def voices_pending():
    """Câte fișiere audio (povești, jocuri, lecții) mai pot primi vocea Gemini (pentru reluarea zilnică)."""
    import contextlib
    import io

    pending = len(loturi.waiting(shared_lines(), loturi.read_log(LOTS_FILE)))
    with contextlib.redirect_stdout(io.StringIO()):  # rezultatul ajunge în GITHUB_OUTPUT: fără alte mesaje
        found = list(valid_stories())
    for folder, _ in found:
        manifest = read_manifest(folder / "audio" / "manifest.json")
        motor = manifest.get("motor") if isinstance(manifest.get("motor"), dict) else {}
        for key in VOICES:
            files = manifest.get(key) if isinstance(manifest.get(key), dict) else {}
            engines = motor.get(key) if isinstance(motor.get(key), dict) else {}
            pending += sum(1 for name in files if engines.get(name) != "gemini")
    return pending


VOICE_BUDGET_FILE = REPORTS_DIR / "buget-voce.json"


def make_chirp():
    """Clientul Chirp 3 HD, dacă e configurată cheia GOOGLE_TTS_API_KEY; altfel vocile se fac cu edge-tts."""
    key = os.environ.get("GOOGLE_TTS_API_KEY", "").strip()
    if not key:
        print("[audio] fără GOOGLE_TTS_API_KEY: vocile se generează cu edge-tts")
        return None
    budget = voce.ChirpBudget(VOICE_BUDGET_FILE)
    print(f"[audio] Google Chirp 3 HD: {budget.used} caractere folosite luna aceasta (limita {budget.limit})")
    return voce.Chirp(key, budget)


def write_voice_report(chirp):
    def number(value):
        return f"{value:,}".replace(",", ".")

    rows = "".join(f"| {month} | {number(used)} |\n" for month, used in sorted(chirp.budget.history.items()))
    status = (f"\n**Ultima publicare:** vocile Chirp nu au putut fi folosite ({chirp.broken}); s-a folosit edge-tts.\n"
              if chirp.broken else "")
    VOICE_BUDGET_FILE.with_suffix(".md").write_text(
        "# Caracterele trimise la Google Text-to-Speech (Chirp 3 HD)\n\n"
        f"Gratuit: 1.000.000 de caractere pe lună. Limita pusă aici: {number(chirp.budget.limit)} (variabila "
        "MAX_TTS_CHARS_MONTH); peste ea, vocile se fac cu edge-tts până luna următoare.\n"
        + status + "\n| Luna | Caractere |\n| --- | --- |\n" + rows, encoding="utf-8")


MIN_AUDIO_SECONDS = 0.5


def audio_problem(path):
    """Motivul pentru care un mp3 nu e bun, sau "" dacă se decodează complet și are durată rezonabilă."""
    import subprocess

    if not path.is_file() or path.stat().st_size < 1024:
        return "lipsește sau e gol"
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        return ""  # fără ffmpeg (ex. pe calculatorul cuiva) rămâne doar verificarea de mai sus
    decoded = subprocess.run([ffmpeg, "-v", "error", "-i", str(path), "-f", "s16le", "-ac", "1",
                              "-ar", str(voce.SAMPLE_RATE), "-"], capture_output=True)
    if decoded.returncode != 0 or decoded.stderr.strip():
        return "fișier audio corupt"
    if voce.tail_noise(decoded.stdout):
        return "zgomot la finalul fișierului"
    probe = subprocess.run([shutil.which("ffprobe") or "ffprobe", "-v", "error", "-show_entries", "format=duration",
                            "-of", "csv=p=0", str(path)], capture_output=True, text=True)
    try:
        duration = float(probe.stdout.strip())
    except ValueError:
        return "durata nu poate fi citită"
    return "" if duration >= MIN_AUDIO_SECONDS else f"prea scurt ({duration:.2f} s)"


def missing_audio(audio_dir, names):
    manifest = read_manifest(audio_dir / "manifest.json")
    from concurrent.futures import ThreadPoolExecutor

    files = [(key, name) for key in VOICES for name in names]

    def check(file):
        key, name = file
        return "nu e în manifest" if name not in manifest.get(key, {}) else audio_problem(audio_dir / key / name)

    with ThreadPoolExecutor(max_workers=4) as pool:
        problems = list(pool.map(check, files))
    return [f"{key}/{name}: {problem}" for (key, name), problem in zip(files, problems) if problem]


def cmd_verify_audio():
    failed = False
    groups = [(folder.name, folder / "audio", [n for n, _ in narration_items(data)]) for folder, data in valid_stories()]
    groups += [(label, audio_dir, [n for n, _ in items]) for label, audio_dir, items in shared_audio()]
    groups.append(("cuvintele englezești", ENGLISH_AUDIO_DIR, [n for n, _ in english_items()]))
    for label, audio_dir, names in groups:
        missing = missing_audio(audio_dir, names)
        print(f"[{'LIPSĂ' if missing else 'OK'}] audio {label}")
        for name in missing:
            print(f"    ✗ {name}")
        failed = failed or bool(missing)
    return 1 if failed else 0


def index_entry(folder, data):
    """Intrarea din bibliotecă a unei povești (durata vine din fișierele audio, dacă există)."""
    minutes = estimated_minutes(data["pages"])
    voice = folder / "audio" / "feminin"
    # doar coperta, paginile și finalul (întrebările lui Lio de după poveste nu intră în durată)
    names = ["coperta.mp3", "final.mp3"] + [f"pagina-{n:02d}.mp3" for n in range(1, len(data["pages"]) + 1)]
    mp3s = [voice / n for n in names if (voice / n).is_file()]
    if len(mp3s) == len(names):
        seconds = sum(f.stat().st_size for f in mp3s) / MP3_BYTES_PER_SECOND
        minutes = (seconds + len(data["pages"]) * SECONDS_PER_PAGE_TURN) / 60
    return {
        "id": data["id"],
        "title": data["title"],
        "summary": data["summary"],
        "age": data.get("age", "3-7"),
        "tags": data.get("tags", []),
        "categories": data.get("categories", []),
        "created": data["created"],
        "cover": f"stories/{data['id']}/{data['cover']['image']}",
        "pages": len(data["pages"]),
        "minutes": max(1, round(minutes)),
    }


def publication_dates(ids):
    """Data la care fiecare poveste a apărut prima oară pe site (rapoarte/publicari.json, scris de robot).
    Doar la o publicare reală (PUBLICARE=1 în GitHub Actions) se notează poveștile noi; altfel, o poveste
    nenotată încă primește data de azi doar în memorie (pentru previzualizare și teste)."""
    import os
    from datetime import date

    try:
        known = json.loads(PUBLICATIONS_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        known = {}
    if not isinstance(known, dict):
        known = {}
    today = date.today().isoformat()
    missing = [i for i in ids if not isinstance(known.get(i), str)]
    if missing and os.environ.get("PUBLICARE") == "1":
        known.update({i: today for i in missing})
        PUBLICATIONS_FILE.parent.mkdir(exist_ok=True)
        PUBLICATIONS_FILE.write_text(json.dumps(known, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return {i: known.get(i) if isinstance(known.get(i), str) else today for i in ids}


def write_index(path, entries):
    """index.json: poveștile, cele publicate cel mai recent primele (cu data publicării, pentru „Nou”)."""
    published = publication_dates([e["id"] for e in entries])
    for entry in entries:
        entry["published"] = published[entry["id"]]
    entries.sort(key=lambda e: (e["published"], e["created"], e["title"]), reverse=True)
    categories = [{"id": key, "label": label, "emoji": emoji} for key, (label, emoji) in canon.CATEGORIES.items()]
    path.write_text(json.dumps({"categories": categories, "stories": entries}, indent=2, ensure_ascii=False) + "\n",
                    encoding="utf-8")


def cmd_index():
    entries = []
    for folder, data in load_stories():
        if validate_story(folder, data)[0]:
            print(f"[exclus din bibliotecă] {folder.name}")
            continue
        if personal_name(data):
            continue  # poveștile personalizate au doar link secret, nu apar în bibliotecă
        if data.get("verified") is False:
            print(f"[în verificare] {folder.name}: apare în bibliotecă după verificarea imaginilor")
            continue
        entries.append(index_entry(folder, data))
    write_index(INDEX_FILE, entries)
    print(f"Bibliotecă actualizată: {len(entries)} povești.")
    return 0


def main():
    command = sys.argv[1] if len(sys.argv) > 1 else "validate"
    if command == "new" and len(sys.argv) > 2:
        args = sys.argv[2:]
        for_name = ""
        if "--pentru" in args:
            at = args.index("--pentru")
            for_name = " ".join(args[at + 1:])
            args = args[:at]
        return cmd_new(" ".join(args), for_name)
    if command == "template":
        return cmd_template()
    if command == "prepare":
        return cmd_prepare()
    if command == "stage":
        return cmd_stage()
    if command == "abonament" and len(sys.argv) > 2:
        return cmd_abonament(sys.argv[2], "--secrete" in sys.argv[3:])
    if command == "status":
        return cmd_status()
    if command == "optimize":
        return cmd_optimize()
    if command == "validate":
        return cmd_validate()
    if command == "personalizate":
        return cmd_personalizate()
    if command == "audio":
        return cmd_audio()
    if command == "verify-audio":
        return cmd_verify_audio()
    if command == "index":
        return cmd_index()
    if command == "all":
        cmd_optimize()
        result = cmd_validate()
        if result == 0:
            cmd_audio()
            result = cmd_verify_audio()
        cmd_index()
        return result
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main())
