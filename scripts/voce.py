"""Regia de voce pentru Iamlio: împarte textul în replici, le dă intonație și le lipește cu pauze.

Trei motoare, de la cel mai expresiv:
- Gemini TTS (GEMINI_API_KEY, cota gratuită: câteva cereri pe zi): „povestitorul” — citește toată pagina dintr-o
  dată, cu indicații de interpretare (emoții, râs, suspans, voci pentru personaje). Cota nu ajunge pentru tot
  dintr-o dată, așa că fișierele se înlocuiesc treptat, câteva pe zi; replicile scurte din jocuri și lecții se cer
  multe odată și se taie la pauze (loturi.py);
- Google Chirp 3 HD (GOOGLE_TTS_API_KEY): voci naturale, fiecare personaj cu vocea lui; fiecare bucată se
  generează separat, cu tonul ei (`mood`), apoi bucățile se lipesc cu ffmpeg;
- edge-tts (gratuit, fără cont): rezerva, când celelalte nu pot.
Formatul explicit (câmpul `narration` al unei pagini) e descris în REGULI_POVESTI.md, secțiunea 7.
"""

import array
import asyncio
import base64
import html
import json
import math
import os
import re
import shutil
import subprocess
import tempfile
import time
import wave
from dataclasses import dataclass, replace
from pathlib import Path

# Vocile în care se face fiecare fișier (folderul din audio/ → vocea edge-tts a povestitorului): Lio are una singură.
VOICES = {"feminin": "ro-RO-AlinaNeural"}
RETIRED_VOICES = ("masculin",)  # folderele unei voci la care s-a renunțat: nu se mai fac și se șterg dacă reapar
# Vocile personajelor din povești, după `voice.type` (un urs are voce groasă și când povestește o femeie).
CHARACTER_VOICES = {"feminin": "ro-RO-AlinaNeural", "masculin": "ro-RO-EmilNeural"}

# Chirp 3 HD: vocea povestitorului, a lui Lio și vocile din care primesc personajele (după tip și înălțime).
# Între paranteze, descrierea Google a vocii.
CHIRP_NARRATOR = {"feminin": "Sulafat"}  # caldă
CHIRP_LIO = {"feminin": "Leda"}  # tinerească
CHIRP_POOLS = {
    "feminin": {
        "inalt": ["Laomedeia", "Zephyr", "Autonoe", "Leda"],  # veselă, luminoasă, luminoasă, tinerească
        "grav": ["Gacrux", "Kore", "Pulcherrima"],  # matură, fermă, directă
        "normal": ["Achernar", "Vindemiatrix", "Aoede", "Despina", "Callirrhoe", "Erinome"],
    },
    "masculin": {
        "inalt": ["Fenrir", "Sadachbia", "Puck"],  # entuziasmată, vioaie, veselă
        "grav": ["Algenib", "Charon", "Rasalgethi", "Alnilam"],  # răgușită, gravă, sfătoasă, fermă
        "normal": ["Achird", "Iapetus", "Umbriel", "Schedar", "Zubenelgenubi", "Orus", "Sadaltager", "Enceladus"],
    },
}
CHIRP_VOICES = sorted({v for pools in CHIRP_POOLS.values() for pool in pools.values() for v in pool}
                      | set(CHIRP_NARRATOR.values()) | set(CHIRP_LIO.values())
                      | {"Algieba"})  # catifelată: doar la cerere, prin voice.chirp
CHIRP_HIGH, CHIRP_LOW = 10, -8  # de la ce înălțime (pitch) un personaj primește o voce „înaltă” sau „gravă”
CHIRP_RATE = 0.92  # puțin mai rar decât normal: ascultă copii mici
CHIRP_URL = "https://texttospeech.googleapis.com/v1/text:synthesize"
CHIRP_LANGUAGE = "ro-RO"
CHIRP_WAITS = (3, 6, 12, 24, 48)  # secunde între reîncercări (limita de cereri pe minut)
DEFAULT_CHIRP_MONTH_CHARS = 800_000  # din 1.000.000 gratuite pe lună; peste limită se trece pe edge-tts

# Versiunea regiei: schimb-o când modifici tonurile, ca să se regenereze toate fișierele audio.
ENGINE_VERSION = "4"  # 4: liniștea tăiată la capetele bucăților, 0,6 s la început (telefoane, Bluetooth)

# ton → (viteză %, înălțime Hz, volum %)
MOODS = {
    "calm": (-8, 0, 0),
    "vesel": (2, 8, 0),
    "entuziasmat": (8, 14, 5),
    "mirat": (-4, 12, 0),
    "trist": (-18, -8, -10),
    "șoptit": (-15, -2, -35),
    "misterios": (-16, -6, -15),
    "somnoros": (-22, -6, -20),
    "speriat": (6, 10, -5),
    "hotărât": (-2, -3, 5),
}
NARRATOR_MOOD = "calm"
DIALOGUE_MOOD = "vesel"
LIMITS = {"rate": (-40, 30), "pitch": (-30, 40), "volume": (-50, 20)}
CHARACTER_PITCH = (-30, 40)
CHARACTER_RATE = (-30, 30)

PAUSE_DEFAULT = 0.3
PAUSE_ELLIPSIS = 0.7
PAUSE_MAX = 3.0
LEAD_IN = 0.6  # telefoanele și căștile Bluetooth „se trezesc” greu: prima silabă nu se pierde
TAIL = 0.35
RETRIES = 3

SAMPLE_RATE = 24000
BITRATE = "64k"  # 48k lăsa un „gâjâit” la capetele frazelor (artefacte de compresie)


@dataclass
class Segment:
    text: str
    mood: str = NARRATOR_MOOD
    speaker: str = ""
    pause: float = PAUSE_DEFAULT


@dataclass
class Params:
    voice: str
    rate: int
    pitch: int
    volume: int
    engine: str = "edge"

    def key(self):
        base = f"{self.voice}|{self.rate}|{self.pitch}|{self.volume}"
        return base if self.engine == "edge" else f"{self.engine}|{base}"


def clamp(value, bounds):
    return max(bounds[0], min(bounds[1], value))


def default_pause(text):
    return PAUSE_ELLIPSIS if text.rstrip().endswith(("…", "...")) else PAUSE_DEFAULT


# „— Nu mai știu drumul, a suspinat ea.” → replica „— Nu mai știu drumul,” + tag-ul „a suspinat ea.”
DIALOGUE_TAG = re.compile(
    r"^(—.*?[,!?…])\s+((?:a|au|i-a|le-a|îi|i|spuse|zise|întrebă|strigă|răspunse|șopti)\s.*)$")
PRONOUN_TAG = re.compile(r"\b(el|ea|ei|ele)\b")


def plain(text):
    import unicodedata
    return "".join(c for c in unicodedata.normalize("NFD", text) if unicodedata.category(c) != "Mn").lower()


def mention_positions(text, names):
    """(poziție, nume) pentru fiecare apariție a unui personaj în text."""
    found = []
    for name in names:
        for match in re.finditer(rf"\b{re.escape(plain(name))}\w*", plain(text)):
            found.append((match.start(), name))
    return sorted(found)


# Verbul din tag-ul de dialog („a suspinat ea”) și cuvintele din narațiune spun emoția.
TAG_MOODS = [
    (r"suspin|plâns|plânge|scânc|smiorc|oftat", "trist"),
    (r"șopt|soptit|murmur", "șoptit"),
    (r"strig|chiu|exclam|țip|tipat|bucur|râs|ras|chicot", "entuziasmat"),
    (r"întreb|intreb|mir", "mirat"),
    (r"tremur|speri|bâlbâ", "speriat"),
    (r"căsc|casc|mormă|morma|adorm", "somnoros"),
    (r"hotăr|hotar|ferm", "hotărât"),
]
NARRATION_MOODS = [
    (r"\b(plâng|plang|trist|lacrim|supărat|suparat|singur)", "trist"),
    (r"\b(adorm|somn|căsc|casc|noapte bună|noapte buna)", "somnoros"),
    (r"\b(deodată|deodata|dintr-odată|misterios|ciudat|întuneric)", "misterios"),
    (r"\b(șopt|sopt)", "șoptit"),
]


def mood_from(patterns, text):
    lowered = text.lower()
    for pattern, mood in patterns:
        if re.search(pattern, lowered):
            return mood
    return ""


def guess_mood(text, dialogue, tag=""):
    from_tag = mood_from(TAG_MOODS, tag) if tag else ""
    if from_tag:
        return from_tag
    if not dialogue:
        from_words = mood_from(NARRATION_MOODS, text)
        if from_words:
            return from_words
    end = text.rstrip()[-1:] if text.strip() else ""
    if end == "?":
        return "mirat"
    if end == "!":
        return "entuziasmat" if dialogue else "vesel"
    if end == "…" or text.rstrip().endswith("..."):
        return "misterios"
    return DIALOGUE_MOOD if dialogue else NARRATOR_MOOD


def auto_segments(text, characters=()):
    """Regie de voce automată: replicile de dialog primesc vorbitor și ton, tag-urile rămân la povestitor."""
    names = [c.get("name") for c in characters if c.get("name")]
    segments = []
    position = 0
    last_speaker = ""
    stripped = text.strip()
    # se taie doar înaintea unei majuscule sau a unei linii de dialog, ca „— Cine e? a întrebat Lio.” să rămână întreg
    # și după „…” (pauză de suspans), dacă nu urmează un tag de dialog
    for sentence in re.split(r"(?<=[.!?…])\s+(?=[A-ZĂÂÎȘȚ—„])|(?<=…)\s+(?!(?:a|au|i-a|le-a|îi|i|spuse|zise)\s)", stripped):
        if not sentence:
            continue
        start = stripped.find(sentence, position)
        position = start + len(sentence)
        if not sentence.startswith("—"):
            # „— Nu-ți fie teamă, a zis Lio. Te ajut eu!” — replica scurtă de după tag e tot a lui Lio
            continues = last_speaker and word_count(sentence) <= 6 and sentence.rstrip()[-1:] in "!?"
            speaker = last_speaker if continues else ""
            segments.append(Segment(sentence, guess_mood(sentence, bool(continues)), speaker, default_pause(sentence)))
            last_speaker = ""
            continue
        match = DIALOGUE_TAG.match(sentence)
        speech, tag = (match.group(1), match.group(2)) if match else (sentence, "")
        speaker = ""
        in_tag = mention_positions(tag, names)
        if in_tag:
            speaker = in_tag[0][1]
        elif names:
            before = mention_positions(stripped[:start], names)
            if before:
                speaker = before[-1][1]
            elif "Lio" in names:
                speaker = "Lio"
        segments.append(Segment(speech, guess_mood(speech, True, tag), speaker, default_pause(speech)))
        if tag:
            segments.append(Segment(tag, NARRATOR_MOOD, pause=default_pause(tag)))
        last_speaker = speaker if tag else ""
    return segments


def word_count(text):
    return len(re.findall(r"\w+", text))


def page_segments(page, characters=()):
    narration = page.get("narration")
    if not narration:
        return auto_segments(page.get("text") or "", characters)
    segments = []
    for item in narration:
        text = item["text"].strip()
        pause = item.get("pause", default_pause(text))
        segments.append(Segment(text, item.get("mood", NARRATOR_MOOD), item.get("speaker", ""), float(pause)))
    return segments


def chirp_cast(voice_key, characters):
    """Vocea Chirp a fiecărui personaj, în ordinea din characters: Lio are vocea lui, ceilalți primesc pe rând
    prima voce liberă potrivită tipului și înălțimii lor (sau vocea scrisă explicit în voice.chirp)."""
    used = {CHIRP_NARRATOR[voice_key], CHIRP_LIO[voice_key]}
    cast = {"Lio": CHIRP_LIO[voice_key]}
    for character in characters:
        name = character.get("name")
        if not name or name == "Lio":
            continue
        profile = character.get("voice") or {}
        if profile.get("chirp") in CHIRP_VOICES:
            cast[name] = profile["chirp"]
            used.add(profile["chirp"])
            continue
        gender = profile.get("type") if profile.get("type") in CHARACTER_VOICES else voice_key
        pitch = int(profile.get("pitch", 0) or 0)
        height = "inalt" if pitch >= CHIRP_HIGH else "grav" if pitch <= CHIRP_LOW else "normal"
        pools = CHIRP_POOLS[gender]
        candidates = pools[height] + [v for h in ("normal", "inalt", "grav") if h != height for v in pools[h]]
        choice = next((v for v in candidates if v not in used), candidates[0])
        cast[name] = choice
        used.add(choice)
    return cast


def segment_params(segment, voice_key, characters, engine="edge"):
    """Vocea finală a unei bucăți: vocea povestitorului + tonul + profilul personajului care vorbește."""
    rate, pitch, volume = MOODS.get(segment.mood, MOODS[NARRATOR_MOOD])
    profile = next((c.get("voice") or {} for c in characters if c.get("name") == segment.speaker), {})
    if engine == "chirp":
        # vocile Chirp au deja intonație naturală și voce proprie pentru fiecare personaj: tonul schimbă doar
        # puțin viteza (jumătate din cât la edge-tts) și volumul (șoptit, somnoros)
        voice = chirp_cast(voice_key, characters).get(segment.speaker) if segment.speaker else None
        rate = (rate + int(profile.get("rate", 0))) // 2
        return Params(voice or CHIRP_NARRATOR[voice_key], clamp(rate, LIMITS["rate"]), 0,
                      clamp(volume, LIMITS["volume"]), "chirp")
    voice = VOICES[voice_key]
    if profile.get("type") in CHARACTER_VOICES:
        voice = CHARACTER_VOICES[profile["type"]]
    rate += int(profile.get("rate", 0))
    pitch += int(profile.get("pitch", 0))
    return Params(voice, clamp(rate, LIMITS["rate"]), clamp(pitch, LIMITS["pitch"]), clamp(volume, LIMITS["volume"]))


def fingerprint(segments, voice_key, characters, engine="edge"):
    parts = [ENGINE_VERSION, voice_key]
    for s in segments:
        parts.append(f"{s.text}|{s.pause}|{segment_params(s, voice_key, characters, engine).key()}")
    return "\n".join(parts)


class ChirpUnavailable(RuntimeError):
    """Chirp nu poate genera acum (fără cheie, limita lunară, cheie greșită, serviciul nu răspunde): se trece pe edge-tts."""


class ChirpBudget:
    """Caracterele trimise la Google în fiecare lună (în rapoarte/buget-voce.json), ca să nu se treacă de partea gratuită."""

    def __init__(self, path=None):
        from datetime import date

        self.path = Path(path) if path else None
        self.month = date.today().strftime("%Y-%m")
        try:
            data = json.loads(self.path.read_text(encoding="utf-8")) if self.path else {}
        except (OSError, ValueError):
            data = {}
        self.history = {m: int(v) for m, v in data.items() if isinstance(v, int)} if isinstance(data, dict) else {}
        self.used = self.history.get(self.month, 0)
        try:
            self.limit = int(os.environ.get("MAX_TTS_CHARS_MONTH") or DEFAULT_CHIRP_MONTH_CHARS)
        except ValueError:
            self.limit = DEFAULT_CHIRP_MONTH_CHARS

    def take(self, characters):
        if self.used + characters > self.limit:
            raise ChirpUnavailable(f"limita lunară de {self.limit} caractere (MAX_TTS_CHARS_MONTH) a fost atinsă")
        self.used += characters

    def save(self):
        if not self.path or self.used == self.history.get(self.month, 0):
            return
        self.history[self.month] = self.used
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(self.history, indent=2, sort_keys=True) + "\n", encoding="utf-8")


class Chirp:
    """Clientul Google Cloud Text-to-Speech (Chirp 3 HD), cu limita lunară și oprire la prima eroare definitivă."""

    def __init__(self, key, budget):
        self.key = key
        self.budget = budget
        self.broken = ""  # după o eroare definitivă (cheie greșită, limită), restul fișierelor trec direct pe edge-tts

    def _call(self, body):
        import urllib.error
        import urllib.request

        request = urllib.request.Request(CHIRP_URL, data=json.dumps(body).encode(),
                                         headers={"Content-Type": "application/json", "X-Goog-Api-Key": self.key})
        for attempt, wait in enumerate((*CHIRP_WAITS, None), start=1):
            try:
                with urllib.request.urlopen(request, timeout=60) as response:
                    return json.load(response)
            except urllib.error.HTTPError as exc:
                detail = exc.read().decode(errors="replace")[:300]
                if exc.code != 429 and exc.code < 500 or wait is None:
                    raise ChirpUnavailable(f"Google TTS HTTP {exc.code} (încercarea {attempt}): {detail}") from None
            except (urllib.error.URLError, TimeoutError, OSError) as exc:
                if wait is None:
                    raise ChirpUnavailable(f"Google TTS nu răspunde: {exc}") from None
            time.sleep(wait)  # prea multe cereri pe minut sau o eroare temporară la Google
        raise ChirpUnavailable("Google TTS nu răspunde")

    async def synthesize(self, text, params, target, ssml=False):
        if self.broken:
            raise ChirpUnavailable(self.broken)
        spoken = text.lstrip("—– ").strip() or text
        try:
            self.budget.take(len(spoken))
            body = {
                "input": {"ssml" if ssml else "text": spoken},
                "voice": {"languageCode": CHIRP_LANGUAGE, "name": f"{CHIRP_LANGUAGE}-Chirp3-HD-{params.voice}"},
                # sunet necomprimat (WAV): comprimat o singură dată, la final; MP3 decodat și recomprimat
                # se auzea ca un „gâjâit” de stație radio la capătul frazelor
                "audioConfig": {"audioEncoding": "LINEAR16", "sampleRateHertz": SAMPLE_RATE,
                                "speakingRate": round(CHIRP_RATE * (1 + params.rate / 100), 3)},
            }
            data = await asyncio.to_thread(self._call, body)
        except ChirpUnavailable as exc:
            if not (ssml and "HTTP 400" in str(exc)):  # un text cu pauze refuzat nu înseamnă că vocea nu merge
                self.broken = str(exc)
            raise
        audio = base64.b64decode(data.get("audioContent") or "")
        if not audio:
            raise ChirpUnavailable("Google TTS a trimis un fișier audio gol")
        target.write_bytes(audio)
        if params.volume:
            gain = 20 * math.log10(max(0.05, 1 + params.volume / 100))
            louder = target.with_name(target.stem + "-vol.wav")
            await asyncio.to_thread(subprocess.run, [ffmpeg_binary(), "-y", "-loglevel", "error", "-i", str(target),
                                                     "-af", f"volume={gain:.1f}dB", str(louder)], check=True)
            os.replace(louder, target)


async def synthesize(text, params, target):
    """Generează o bucată cu edge-tts, cu reîncercări la erori temporare de rețea."""
    import edge_tts

    for attempt in range(1, RETRIES + 1):
        try:
            await edge_tts.Communicate(
                text, params.voice,
                rate=f"{params.rate:+d}%", pitch=f"{params.pitch:+d}Hz", volume=f"{params.volume:+d}%",
            ).save(str(target))
            if target.stat().st_size > 0:
                return
            raise RuntimeError("fișier audio gol")
        except Exception as exc:  # rețea, limită de cereri, răspuns gol
            if attempt == RETRIES:
                raise RuntimeError(f"edge-tts a eșuat de {RETRIES} ori pentru „{text[:40]}…”: {exc}") from exc
            await asyncio.sleep(2 ** attempt)


def ffmpeg_binary():
    binary = shutil.which("ffmpeg")
    if not binary:
        raise RuntimeError("ffmpeg nu este instalat")
    return binary


def trim_silence(source, target):
    """Taie liniștea de la începutul și sfârșitul unei bucăți (serviciile de voce lasă ~0,3 s la fiecare capăt),
    ca pauzele dintre replici să fie exact cele din regie. Păstrează puțin aer, ca să nu taie sfârșitul cuvintelor,
    și stinge ușor capetele (0,01 s la început, 0,08 s la sfârșit): fără ele, tăietura și lipirea de liniștea
    curată se aud ca un pocnet sau un fâșâit la finalul frazei."""
    edge = "silenceremove=start_periods=1:start_duration=0:start_threshold=-50dB:start_silence={}"
    graph = (f"{edge.format(0.04)},areverse,{edge.format(0.12)},afade=t=in:d=0.08,areverse,"
             "afade=t=in:d=0.01")
    subprocess.run([ffmpeg_binary(), "-y", "-loglevel", "error", "-i", str(source), "-af", graph,
                    "-ac", "1", "-ar", str(SAMPLE_RATE), str(target)], check=True)


def assemble(parts, pauses, target, lead_in=None):
    """Lipește fișierele audio cu pauzele date (secunde) într-un singur mp3 mono 48 kbit/s."""
    inputs, filters, labels = [], [], []
    plan = [("silence", LEAD_IN if lead_in is None else lead_in)]
    for part, pause in zip(parts, pauses):
        plan.append(("file", part))
        plan.append(("silence", pause))
    plan[-1] = ("silence", TAIL)
    for index, (kind, value) in enumerate(plan):
        if kind == "file":
            inputs += ["-i", str(value)]
        else:
            inputs += ["-f", "lavfi", "-t", f"{value:.2f}", "-i", f"anullsrc=r={SAMPLE_RATE}:cl=mono"]
        filters.append(f"[{index}:a]aformat=sample_rates={SAMPLE_RATE}:channel_layouts=mono[a{index}]")
        labels.append(f"[a{index}]")
    graph = ";".join(filters) + f";{''.join(labels)}concat=n={len(plan)}:v=0:a=1[out]"
    subprocess.run(
        [ffmpeg_binary(), "-y", "-loglevel", "error", *inputs, "-filter_complex", graph, "-map", "[out]",
         "-ac", "1", "-ar", str(SAMPLE_RATE), "-b:a", BITRATE, str(target)],
        check=True,
    )


def decode(path):
    """Mostrele fișierului audio (s16le, mono, SAMPLE_RATE); CalledProcessError dacă fișierul e stricat."""
    return subprocess.run([ffmpeg_binary(), "-v", "error", "-xerror", "-i", str(path), "-f", "s16le", "-ac", "1",
                           "-ar", str(SAMPLE_RATE), "-"], capture_output=True, check=True).stdout


def duration(path):
    """Durata unui mp3 în secunde (ffprobe; dacă lipsește, din mărime: mono 48 kbit/s)."""
    probe = shutil.which("ffprobe")
    if probe:
        result = subprocess.run([probe, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                                capture_output=True, text=True)
        try:
            return float(result.stdout.strip())
        except ValueError:
            pass
    return Path(path).stat().st_size / 6000


SILENT_DB = -32
EMPTY_PART = 0.1  # sub atâtea secunde, o replică a ieșit goală (se întâmplă la cele de un cuvânt: „Patru!”)


def empty_lines(segments, timings):
    """Replicile care nu se aud deloc: au text, dar în fișier nu ocupă nici o zecime de secundă."""
    return [s.text for s, (start, end) in zip(segments, timings or [])
            if word_count(s.text) and end - start < EMPTY_PART]


def tail_noise(pcm, rate=SAMPLE_RATE):
    """True dacă ultimele 0,6 s au o rafală de zgomot (mostre s16le, mono): două blocuri de 20 ms foarte tari, cu
    spectru de zgomot alb și componentă continuă. Pragurile sunt măsurate pe toate vocile site-ului: la zgomot,
    componenta continuă era peste 0,21; la voce, lângă 0."""
    samples = array.array("h", pcm[:len(pcm) // 2 * 2])
    block, hits = rate // 50, 0
    for start in range(max(0, len(samples) - int(0.6 * rate)), len(samples) - block + 1, block // 4):
        part = samples[start:start + block]
        loud = math.sqrt(sum(v * v for v in part) / block) / 32768 > 0.178
        if loud and abs(sum(part)) / block / 32768 > 0.03 and \
                sum((a < 0) != (b < 0) for a, b in zip(part, part[1:])) / block > 0.2:
            hits += 1
    return hits >= 2


# O silabă cerută singură („nă!”) iese des goală la Chirp, iar rezerva ar fi altă voce, în mijlocul cuvântului. De aceea
# silabele se cer împreună, într-o singură cerere cu pauze lungi, și se taie la pauze: aceeași voce, același ton.
TOGETHER_LETTERS = 40  # o bucată mai lungă se spune separat, ca de obicei
ISOLATED_LETTERS = 6  # o bucată atât de scurtă nu se cere singură
MIN_CUT = 0.3  # secunde: o pauză între două bucăți
CARRIER = "Ascultă!"
BREAK = '<break time="900ms"/>'
TOGETHER_RATES = (0, -8, 6, -14, 3, -4, -20)  # procente din viteză


def letters(text):
    return len(re.sub(r"[^\w]", "", text))


def together_runs(segments):
    """[(primul, după ultimul), …]: bucățile vecine, spuse la fel, în care există silabe izolate."""
    runs, start = [], 0
    while start < len(segments):
        end = start
        while end < len(segments) and letters(segments[end].text) <= TOGETHER_LETTERS and \
                (segments[end].mood, segments[end].speaker) == (segments[start].mood, segments[start].speaker):
            end += 1
        if end - start > 1 and any(letters(s.text) <= ISOLATED_LETTERS for s in segments[start:end]):
            runs.append((start, end))
        start = max(end, start + 1)
    return runs


def voiced_blocks(samples, rate):
    """Sutimile de secundă în care se aude ceva."""
    block = rate // 100
    levels = [math.sqrt(sum(v * v for v in samples[i:i + block]) / block) for i in range(0, len(samples) - block + 1, block)]
    floor = max(60.0, max(levels, default=0) * 0.02)
    return [i for i, level in enumerate(levels) if level > floor]


def longest_gap(pcm, rate=SAMPLE_RATE):
    voiced = voiced_blocks(array.array("h", pcm), rate)
    return max((b - a - 1 for a, b in zip(voiced, voiced[1:])), default=0) / 100


def cut_at_pauses(pcm, count, rate=SAMPLE_RATE):
    """Taie sunetul (s16le, mono) în exact count bucăți, la cele mai lungi pauze; None dacă nu e sigur unde."""
    samples = array.array("h", pcm[:len(pcm) // 2 * 2])
    block = rate // 100
    voiced = voiced_blocks(samples, rate)
    if not voiced:
        return None
    gaps = sorted(((b - a - 1, a, b) for a, b in zip(voiced, voiced[1:]) if b - a > 5), reverse=True)
    chosen, others = gaps[:count - 1], gaps[count - 1:]
    if len(chosen) < count - 1 or (chosen and chosen[-1][0] < MIN_CUT * 100):
        return None
    if chosen and others and chosen[-1][0] < 1.25 * others[0][0]:
        return None  # două pauze la fel de lungi: nu se știe care desparte bucățile
    edges = [voiced[0]]
    for _, a, b in sorted(chosen, key=lambda gap: gap[1]):
        edges += [a, b]
    edges.append(voiced[-1])
    pieces = []
    for a, b in zip(edges[::2], edges[1::2]):
        if (b - a + 1) / 100 < EMPTY_PART:
            return None
        pieces.append(samples[max(0, a * block - rate // 8):min(len(samples), (b + 1) * block + rate // 6)].tobytes())
    return pieces


def loudest(pcm, rate=SAMPLE_RATE):
    """Nivelul celor mai tari 20 ms, în dB: o silabă rostită e peste -26, una rămasă mută (doar un pocnet) sub -39."""
    samples, block = array.array("h", pcm), rate // 50
    levels = [sum(v * v for v in samples[i:i + block]) / block for i in range(0, len(samples) - block + 1, block)]
    return 10 * math.log10(max(max(levels, default=0), 1)) - 90.3


def onset(pcm, rate=SAMPLE_RATE):
    """După câte secunde se aude cu adevărat o bucată: atunci bate Lio din labe, nu la „s”-ul abia șoptit de dinainte."""
    samples, block = array.array("h", pcm), rate // 100
    levels = [math.sqrt(sum(v * v for v in samples[i:i + block]) / block) for i in range(0, len(samples) - block + 1, block)]
    top = max(levels, default=0)
    return min(0.3, next((i for i, level in enumerate(levels) if level > top / 4), 0) / 100)


def sounds_right(text, length, pcm):
    """O bucată se aude, are lungimea textului ei, iar o silabă e dintr-o suflare („să”, nu „să-ă”)."""
    if loudest(pcm) < SILENT_DB:
        return False
    if letters(text) > ISOLATED_LETTERS:
        return EMPTY_PART <= length <= 0.8 + 0.12 * letters(text) + 0.4 * len(re.findall(r"[,.!?:;](?=\s)", text))
    return EMPTY_PART <= length <= 0.53 + 0.11 * letters(text) and longest_gap(pcm) < 0.09


async def speak_together(segments, voice_key, characters, chirp, part, trim=True):
    """Bucățile unei replici spuse rar, dintr-o singură cerere Chirp; None dacă nu se pot tăia sigur."""
    params = segment_params(segments[0], voice_key, characters, "chirp")
    texts = [s.text.lstrip("—– ").replace("…", "").strip() for s in segments]
    # etichetele [pause] nu merg în română, dar <break> din SSML da; viteza puțin schimbată = altă încercare
    spoken = "<speak>" + BREAK.join(html.escape(text, quote=False) for text in texts) + "</speak>"
    for number, change in enumerate(TOGETHER_RATES):
        source = part.with_name(f"{part.stem}-impreuna-{number}.wav")
        try:
            await chirp.synthesize(spoken, replace(params, rate=params.rate + change), source, ssml=True)
        except ChirpUnavailable as exc:
            if chirp.broken:
                raise
            print(f"    pauzele nu au fost acceptate: {exc}")
            return None
        pieces = await asyncio.to_thread(lambda: cut_at_pauses(decode(source), len(segments)))
        if not pieces:
            continue
        files = []
        for index, pcm in enumerate(pieces):
            piece = part.with_name(f"{part.stem}-impreuna-{number}-{index}.wav")
            with wave.open(str(piece), "wb") as out:
                out.setnchannels(1)
                out.setsampwidth(2)
                out.setframerate(SAMPLE_RATE)
                out.writeframes(pcm)
            trimmed = piece.with_name(piece.stem + "-t.wav")
            await asyncio.to_thread(trim_silence, piece, trimmed)
            files.append(trimmed)
        lengths = [await asyncio.to_thread(duration, f) for f in files]
        if all(sounds_right(s.text, length, pcm) for s, length, pcm in zip(segments, lengths, pieces)):
            return files
    print(f"    bucățile „{' | '.join(texts)}” nu s-au putut tăia sigur")
    return None


async def speak(segment, voice_key, characters, engine, synth, part, trim, chirp=None):
    """O replică: fișierul ei, fără liniștea de la capete. O silabă singură se cere după un cuvânt de sprijin, care se
    taie. Dacă iese goală, se cere din nou cu punct în loc de semnul exclamării, apoi cu edge-tts: mai bine altă voce
    pentru un cuvânt decât un cuvânt lipsă."""
    if chirp and 0 < letters(segment.text) <= ISOLATED_LETTERS:
        carrier = Segment(CARRIER, segment.mood, segment.speaker)
        files = await speak_together([carrier, segment], voice_key, characters, chirp, part)
        if files:
            return files[1]
    calm = segment.text.replace("!", ".").replace("…", ".")
    attempts = [(synth, segment.text, engine), (synth, calm, engine)] + ([(synthesize, segment.text, "edge")] if engine != "edge" else [])
    for number, (method, text, name) in enumerate(attempts):
        source = part.with_name(f"{part.stem}-{number}.mp3")
        await method(text, segment_params(segment, voice_key, characters, name), source)
        if not trim:
            return source
        trimmed = source.with_suffix(".wav")
        await asyncio.to_thread(trim_silence, source, trimmed)
        if not word_count(segment.text) or await asyncio.to_thread(duration, trimmed) >= EMPTY_PART:
            return trimmed
        print(f"    replica „{segment.text}” a ieșit goală ({name})")
    return trimmed


async def render(segments, voice_key, characters, target, synth=synthesize, engine="edge", trim=True, lead_in=None,
                 chirp=None):
    """Generează un fișier audio complet din bucăți (synth poate fi înlocuit în teste).
    Întoarce momentele [început, sfârșit] (secunde) ale fiecărei replici, pentru evidențierea textului.
    chirp: clientul Chirp, pentru silabele izolate (cerute împreună și tăiate la pauze)."""
    lead_in = LEAD_IN if lead_in is None else lead_in
    with tempfile.TemporaryDirectory() as tmp:
        parts, ready = [], {}
        for start, end in together_runs(segments) if chirp else []:
            files = await speak_together(segments[start:end], voice_key, characters, chirp,
                                         Path(tmp) / f"bucata-{start:03d}.mp3")
            ready.update(zip(range(start, end), files or []))
        for number, segment in enumerate(segments):
            part = Path(tmp) / f"bucata-{number:03d}.mp3"
            parts.append(ready.get(number) or
                         await speak(segment, voice_key, characters, engine, synth, part, trim, chirp))
        # ffmpeg și ffprobe rulează în alt fir, ca celelalte fișiere să se genereze între timp
        await asyncio.to_thread(assemble, parts, [s.pause for s in segments], target, lead_in)
        lengths = await asyncio.to_thread(lambda: [duration(part) for part in parts])
        timings, moment = [], lead_in
        for number, (length, segment) in enumerate(zip(lengths, segments)):
            timings.append([round(moment, 2), round(moment + length, 2)])
            moment += length + (TAIL if number == len(segments) - 1 else segment.pause)
        return timings


# ---------- Gemini TTS: povestitorul ----------

GEMINI_TTS_API = "https://generativelanguage.googleapis.com/v1beta"
GEMINI_TTS_MODEL = "gemini-3.8-flash-tts"  # sau variabila GEMINI_TTS_MODEL
GEMINI_PROMPT_VERSION = "1"  # schimb-o când schimbi indicațiile, ca fișierele să se refacă (treptat)
DEFAULT_GEMINI_DAILY = 10  # cererile gratuite pe zi (ziua Google începe la miezul nopții în California)
GEMINI_INTERVAL = 21  # secunde între cereri: cota gratuită are și o limită pe minut
GEMINI_WAITS = (30, 60)  # reîncercări doar la erorile temporare ale serviciului (500, 503)
LIO_EN = "Lio, a cheerful, sweet little lion cub, the friendly host of the stories"


class GeminiUnavailable(RuntimeError):
    """Gemini nu poate genera acum (cota zilnică, cheie greșită, serviciul nu răspunde, rezultat respins)."""


def gemini_day(now=None):
    """Ziua cotei Gemini: Google o reînnoiește la miezul nopții în California (~08:00 UTC)."""
    from datetime import datetime, timedelta, timezone

    return ((now or datetime.now(timezone.utc)) - timedelta(hours=8)).date().isoformat()


class GeminiBudget:
    """Cererile Gemini din fiecare zi (rapoarte/buget-gemini-voce.json), ca să nu trecem de cota gratuită."""

    def __init__(self, path=None):
        self.path = Path(path) if path else None
        self.day = gemini_day()
        try:
            data = json.loads(self.path.read_text(encoding="utf-8")) if self.path else {}
        except (OSError, ValueError):
            data = {}
        self.history = {d: int(v) for d, v in data.items() if isinstance(v, int)} if isinstance(data, dict) else {}
        self.used = self.history.get(self.day, 0)
        try:
            self.limit = int(os.environ.get("GEMINI_TTS_DAILY") or DEFAULT_GEMINI_DAILY)
        except ValueError:
            self.limit = DEFAULT_GEMINI_DAILY

    def left(self):
        return max(0, self.limit - self.used)

    def take(self):
        if not self.left():
            raise GeminiUnavailable("cota zilnică de cereri Gemini a fost folosită")
        self.used += 1

    def save(self):
        if not self.path or self.used == self.history.get(self.day, 0):
            return
        self.history[self.day] = self.used
        self.history = {d: self.history[d] for d in sorted(self.history)[-31:]}
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(self.history, indent=2, sort_keys=True) + "\n", encoding="utf-8")


def gemini_voice(segments, voice_key):
    """Vocea fișierului: a lui Lio dacă vorbește doar el (salutul, întrebările), altfel a povestitorului."""
    if segments and all(s.speaker == "Lio" for s in segments):
        return CHIRP_LIO[voice_key]
    return CHIRP_NARRATOR[voice_key]


def gemini_prompt(segments, characters, style=""):
    transcript = " ".join(s.text.strip() for s in segments)
    if all(s.speaker == "Lio" for s in segments):
        return ("# AUDIO PROFILE: " + LIO_EN + "\n"
                "## THE SCENE: talking directly to a four-year-old child, in Romanian, before or after a story\n"
                "### DIRECTOR'S NOTES\n"
                "Warm, playful and full of joy, like a beloved cartoon character; natural, lively intonation. "
                + style + " Read only the transcript, word for word.\n#### TRANSCRIPT\n" + transcript)
    cast = "; ".join(f"{c['name']}: {(c.get('description') or '').split(',')[0]}" if c.get("name") != "Lio"
                     else f"Lio: {LIO_EN}" for c in characters if c.get("name"))
    return ("# AUDIO PROFILE: a warm, wonderfully expressive children's storyteller\n"
            "## THE SCENE: reading a picture book aloud, in Romanian, to a four-year-old child\n"
            "### DIRECTOR'S NOTES\n"
            "Lively, natural intonation and real emotions: joy, surprise, suspense, tenderness. A smile in the "
            "voice on happy moments, small pauses before surprises, laughter where the characters laugh. A slightly "
            f"different voice for each character ({cast}). {style} Read only the transcript, word for word.\n"
            "#### TRANSCRIPT\n" + transcript)


def proportional_timings(segments, start, length):
    """Momentul fiecărei replici când pagina e citită dintr-o dată: împărțit după lungimea textului (aproximativ)."""
    total = sum(max(1, len(s.text)) for s in segments) or 1
    timings, moment = [], start
    for s in segments:
        share = length * max(1, len(s.text)) / total
        timings.append([round(moment, 2), round(moment + share, 2)])
        moment += share
    return timings


def pcm_from(data):
    """Doar mostrele de sunet și frecvența lor: Gemini 3.8 trimite un fișier WAV întreg (antet și metadate la coadă),
    modelele mai vechi PCM brut. Citite ca sunet, metadatele se auzeau ca un zgomot puternic la finalul fișierului."""
    if data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        return data, None
    position, rate = 12, None
    while position + 8 <= len(data):
        name, size = data[position:position + 4], int.from_bytes(data[position + 4:position + 8], "little")
        if name == b"fmt ":
            rate = int.from_bytes(data[position + 12:position + 16], "little")
        if name == b"data":
            return data[position + 8:position + 8 + size], rate
        position += 8 + size + size % 2
    raise GeminiUnavailable("fișier WAV fără sunet")


def mime_rate(mime):
    found = re.search(r"rate=(\d+)", mime or "")
    return int(found.group(1)) if found else SAMPLE_RATE


class Gemini:
    """Clientul Gemini TTS (Google AI Studio), câte o cerere pe fișier, una după alta (cota pe minut)."""

    def __init__(self, key, budget, model=None):
        self.key = key
        self.budget = budget
        self.model = model or os.environ.get("GEMINI_TTS_MODEL") or GEMINI_TTS_MODEL
        self.broken = ""
        self.made = 0
        self._lock, self._lock_loop = None, None
        self._last = 0.0

    def available(self):
        return not self.broken and self.budget.left() > 0

    def _call(self, prompt, voice, style=""):
        import urllib.error
        import urllib.request

        part = {"text": prompt, **({"speech_metadata": {"style": style}} if style else {})}
        body = {"contents": [{"parts": [part]}],
                "generationConfig": {"responseModalities": ["AUDIO"], "speechConfig": {
                    "voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}}}}
        request = urllib.request.Request(f"{GEMINI_TTS_API}/models/{self.model}:generateContent",
                                         data=json.dumps(body).encode(),
                                         headers={"Content-Type": "application/json", "X-Goog-Api-Key": self.key})
        for wait in (*GEMINI_WAITS, None):
            try:
                with urllib.request.urlopen(request, timeout=240) as response:
                    data = json.load(response)
                part = data["candidates"][0]["content"]["parts"][0]["inlineData"]
                return base64.b64decode(part["data"]), part.get("mimeType", "")
            except urllib.error.HTTPError as exc:
                detail = exc.read().decode(errors="replace")[:300]
                if exc.code not in (500, 503) or wait is None:
                    raise GeminiUnavailable(f"Gemini TTS HTTP {exc.code}: {detail}") from None
            except (urllib.error.URLError, TimeoutError, OSError, KeyError, IndexError, ValueError) as exc:
                if wait is None:
                    raise GeminiUnavailable(f"Gemini TTS nu a răspuns cum trebuie: {exc}") from None
            time.sleep(wait)
        raise GeminiUnavailable("Gemini TTS nu răspunde")

    async def _ask(self, prompt, voice, style="", fatal=("HTTP 429", "HTTP 403", "HTTP 400")):
        """O cerere din cota zilei, la rând după celelalte; după o eroare din `fatal`, restul rămâne pe Chirp."""
        # fiecare poveste rulează în propriul asyncio.run (altă buclă): lacătul se face din nou pentru bucla curentă
        loop = asyncio.get_running_loop()
        if self._lock is None or self._lock_loop is not loop:
            self._lock, self._lock_loop = asyncio.Lock(), loop
        async with self._lock:
            if self.broken:
                raise GeminiUnavailable(self.broken)
            self.budget.take()
            wait = GEMINI_INTERVAL - (time.monotonic() - self._last)
            if wait > 0:
                await asyncio.sleep(wait)
            try:
                return await asyncio.to_thread(self._call, prompt, voice, style)
            except GeminiUnavailable as exc:
                if any(code in str(exc) for code in fatal):
                    self.broken = str(exc)  # cota s-a terminat sau cheia nu e bună
                raise
            finally:
                self._last = time.monotonic()

    async def speak(self, text, voice, style):
        """Textul citit cuvânt cu cuvânt, cu tonul în `style` (vezi loturi.py): (mostre s16le mono, frecvența)."""
        # o cerere greșită (400) oprește doar loturile, nu și poveștile
        pcm, mime = await self._ask(text, voice, style, fatal=("HTTP 429", "HTTP 403"))
        pcm, wav_rate = pcm_from(pcm)
        return pcm, wav_rate or mime_rate(mime)

    async def render(self, segments, voice_key, characters, target, style=""):
        """Generează fișierul dintr-o singură cerere; întoarce momentele (aproximative) ale replicilor.
        Fișierul existent (Chirp) rămâne neatins dacă Gemini nu reușește sau rezultatul e respins."""
        pcm, mime = await self._ask(gemini_prompt(segments, characters, style), gemini_voice(segments, voice_key))
        try:
            return await self._finish(pcm, mime, segments, target)
        except subprocess.CalledProcessError as exc:  # sunet primit stricat
            raise GeminiUnavailable(f"sunetul primit nu a putut fi prelucrat: {exc}") from None

    async def _finish(self, pcm, mime, segments, target):
        pcm, wav_rate = pcm_from(pcm)
        rate = str(wav_rate or mime_rate(mime))
        with tempfile.TemporaryDirectory() as tmp:
            raw, trimmed, out = Path(tmp) / "brut.wav", Path(tmp) / "taiat.wav", Path(tmp) / "gata.mp3"
            await asyncio.to_thread(subprocess.run, [ffmpeg_binary(), "-y", "-loglevel", "error", "-f", "s16le",
                                                     "-ar", rate, "-ac", "1", "-i", "pipe:0", str(raw)],
                                    input=pcm, check=True)
            await asyncio.to_thread(trim_silence, raw, trimmed)
            speech = await asyncio.to_thread(duration, trimmed)
            # citește și indicațiile? atunci e mult mai lung decât varianta Chirp sau decât ar cere textul
            words = sum(word_count(s.text) for s in segments)
            reference = await asyncio.to_thread(duration, target) if target.exists() else words / 2.2 + LEAD_IN + TAIL
            if speech > 1.45 * reference + 1.5:
                raise GeminiUnavailable(f"rezultat respins ({speech:.0f} s față de ~{reference:.0f} s: a citit probabil "
                                        "și indicațiile)")
            await asyncio.to_thread(assemble, [trimmed], [TAIL], out, LEAD_IN)
            if tail_noise(await asyncio.to_thread(decode, out)):
                raise GeminiUnavailable("rezultat respins: zgomot la final")
            shutil.move(str(out), str(target))  # dosarul temporar poate fi pe alt disc
        self.made += 1
        return proportional_timings(segments, LEAD_IN, speech)
