"""Replicile scurte (jocuri, lecții, prima pagină) citite de Gemini mai multe deodată: un „lot” pe cerere.

Cota gratuită Gemini TTS are ~10 cereri pe zi, iar replicile sunt sute: o cerere citește ~20 de replici cu pauze lungi
între ele, apoi sunetul se taie la pauze, în fișierele obișnuite. O tăietură greșită ar pune altă propoziție pe un
buton, așa că nimic nu se publică neverificat:
1. sunetul se taie doar în pauze, în exact atâtea bucăți câte replici, alese după lungimea pauzelor și după durata
   fiecărei replici în fișierul de până acum (și în interiorul unei replici, între propoziții, sunt pauze lungi);
2. fiecare bucată are o durată apropiată de fișierul de până acum și nu are zgomot la final;
3. fișierele gata făcute sunt ascultate de alt model (Gemini Transcribe, cu cota lui gratuită), iar textul auzit
   trebuie să fie cel al replicii.
O bucată respinsă își păstrează fișierul de până acum și se reia în altă zi, într-un lot mai mic, de cel mult
MAX_TRIES ori (evidența: rapoarte/voce-loturi.json; ștearsă, se reia totul ce a rămas).
"""

import array
import asyncio
import base64
import hashlib
import io
import json
import math
import re
import subprocess
import tempfile
import time
import wave
from dataclasses import dataclass
from difflib import SequenceMatcher
from pathlib import Path

import voce

LOT_VERSION = "1"  # schimb-o doar dacă vrei să se refacă toate fișierele făcute pe loturi
LOT_SIZES = (20, 8, 4)  # câte replici într-o cerere la prima, a doua și a treia încercare
MAX_TRIES = len(LOT_SIZES)
LOT_CHARS = 1500  # ~2 minute de sunet
MAX_FAILED_LOTS = 2  # loturi respinse într-o zi; apoi ceva e greșit în general și cota rămâne pentru povești
PAUSE_TAG = " <long pause> "

# Documentația Gemini 3.8 TTS: textul se citește cuvânt cu cuvânt, iar tonul se spune scurt, separat, în „style”.
STYLES = {
    "vesel": "warm, playful and smiling, clear and unhurried",
    "entuziasmat": "delighted, proud and cheering, with a big smile",
    "calm": "gentle, kind and encouraging",
    "mirat": "curious and playful, clear and unhurried",
}
ENGLISH_STYLE = "warm, friendly and clear, unhurried"


@dataclass
class Line:
    group: str  # „jocuri”, „invata”…: folderul, pentru mesaje
    folder: Path  # folderul cu manifest.json
    key: str  # vocea: folderul din audio/ (feminin)
    name: str  # numele fișierului mp3
    segments: list
    rank: int  # 0 = cele mai auzite
    lang: str = "ro-RO"

    @property
    def text(self):
        return " ".join(s.text.strip() for s in self.segments)

    @property
    def style(self):
        return style_for(self.segments, self.lang)

    @property
    def target(self):
        return self.folder / self.key / self.name

    @property
    def label(self):
        return f"{self.group}/{self.key}/{self.name}"

    @property
    def digest(self):
        return digest(self.segments, self.key, self.lang)


class LotRejected(RuntimeError):
    """Lotul nu a putut fi tăiat sigur: toate replicile lui rămân cu vocea de până acum."""


class TranscriberUnavailable(RuntimeError):
    """Verificarea textului nu merge acum: fără ea nu se publică nimic."""


def style_for(segments, lang="ro-RO"):
    return ENGLISH_STYLE if lang.startswith("en") else STYLES.get(segments[0].mood, STYLES["vesel"])


def digest(segments, key, lang="ro-RO"):
    """Amprenta din manifest a unui fișier făcut pe loturi (textul, vocea și tonul)."""
    parts = [voce.ENGINE_VERSION, "gemini-lot", LOT_VERSION, voce.CHIRP_LIO[key], style_for(segments, lang), lang]
    return hashlib.sha1("\n".join(parts + [s.text for s in segments]).encode()).hexdigest()


# Literele spuse singure („începe cu A”, „doi de i”), silabele și locurile goale („Ana … jucat”) rămân pe Chirp: un
# sunet greșit acolo nu poate fi prins de verificarea textului.
LETTERS = re.compile(r"(?<=\w )[A-ZĂÂÎȘȚ]\b|\bde i\b|…\s+\w|\b\w+-a\b")

# cuvântul rar („sil-”), cuvântul scurt („cuv-”) și silaba unui vagon („vagon-”): transcrierea nu poate judeca o silabă
ISOLATED = re.compile(r"(sil|cuv|vagon)-|silabe-\d+\.mp3$")


def risky(name, text):
    return bool(LETTERS.search(text)) or bool(ISOLATED.match(name))


# ---------- ce se cere ----------

def read_log(path):
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        data = {}
    data = data if isinstance(data, dict) else {}
    return {"replici": data["replici"] if isinstance(data.get("replici"), dict) else {},
            "respinse": data["respinse"] if isinstance(data.get("respinse"), dict) else {}}


def waiting(lines, log):
    """Replicile care mai pot fi încercate cu Gemini."""
    return [line for line in lines if not risky(line.name, line.text)
            and log["replici"].get(line.digest, {}).get("incercari", 0) < MAX_TRIES]


def plan(lines, log, day):
    """Loturile de azi, în ordinea importanței: întâi laudele și încurajările.
    Într-un lot intră doar replici cu aceeași voce, limbă, același ton și același număr de încercări."""
    groups = {}
    for line in sorted(waiting(lines, log), key=lambda item: item.rank):
        record = log["replici"].get(line.digest, {})
        if record.get("zi") != day:  # respinsă azi: se reia în altă zi
            groups.setdefault((line.key, line.lang, line.style, record.get("incercari", 0)), []).append(line)
    lots = []
    for (_, _, _, tries), members in groups.items():
        size, parts = LOT_SIZES[tries], [[]]
        for line in members:
            if len(parts[-1]) == size or parts[-1] and sum(len(x.text) for x in parts[-1]) + len(line.text) > LOT_CHARS:
                parts.append([])
            parts[-1].append(line)
        if len(parts) > 1 and len(parts[-1]) <= size // 4:  # un rest mic nu merită o cerere întreagă
            rest = parts.pop()
            parts[-1] += rest
        lots += parts
    voices = list(voce.VOICES)
    return sorted(lots, key=lambda lot: (voices.index(lot[0].key), lot[0].rank))


def transcript(lot):
    return PAUSE_TAG.join(re.sub(r"\s+", " ", line.text.replace("<", " ").lstrip("—– ")).strip() for line in lot)


# ---------- tăierea la pauze ----------

BLOCK = 0.02  # secunde: sunetul se măsoară pe bucățele de 20 ms
QUIET = 10 ** (-30 / 20)  # sub nivelul vocii cu 30 dB = pauză (respirațiile dintre replici intră tot aici)
CLICK = 0.06  # un sunet mai scurt, singur între două liniști, nu e vorbire
MIN_PAUSE = 0.35  # sub atât, o tăcere nu poate fi pauza dintre două replici
PAUSE_WEIGHT = 0.5  # cât contează o secundă de pauză față de potrivirea duratelor
TEMPOS = (0.75, 0.85, 1, 1.15, 1.3)  # vocea nouă poate citi mai repede sau mai rar decât cea de până acum


def samples(pcm):
    return array.array("h", pcm[:len(pcm) // 2 * 2])


def block_levels(pcm, rate):
    data, block = samples(pcm), int(BLOCK * rate)
    return [math.sqrt(sum(v * v for v in data[i:i + block]) / block) for i in range(0, len(data) - block + 1, block)]


def voice_level(levels):
    """Cât de tare e vocea: nivelul pe care îl depășesc doar 10% dintre bucățelele cu sunet."""
    loud = sorted(v for v in levels if v > 60)
    return loud[int(0.9 * (len(loud) - 1))] if loud else 0


def best_cuts(runs, references):
    """(costul, ultima porțiune a fiecărei replici): împărțirea porțiunilor cu sunet, în ordine, între replici, cu
    durate cât mai apropiate de cele așteptate și cu tăieturile în pauzele cele mai lungi."""
    best = {0: (0, [])}  # câte porțiuni au fost deja date → (cost, sfârșiturile replicilor)
    for number, reference in enumerate(references):
        left = len(references) - number - 1
        found = {}
        for start, (cost, ends) in best.items():
            stops = range(start + 1, len(runs) - left + 1) if left else [len(runs)]
            for stop in stops:
                speech = (runs[stop - 1][1] - runs[start][0]) * BLOCK
                total = cost + math.log((speech + 0.2) / (reference + 0.2)) ** 2
                if left:
                    total -= PAUSE_WEIGHT * (runs[stop][0] - runs[stop - 1][1]) * BLOCK
                if stop not in found or total < found[stop][0]:
                    found[stop] = (total, ends + [stop - 1])
        best = found
    return best[len(runs)]


def split(pcm, rate, references):
    """Taie sunetul la pauze, câte o bucată pentru fiecare replică (references = durata așteptată a fiecăreia, în
    secunde); LotRejected dacă nu sunt destule pauze."""
    count = len(references)
    levels = block_levels(pcm, rate)
    level = voice_level(levels)
    if not level:
        raise LotRejected("nu se aude nimic")
    runs = []  # [început, sfârșit) în bucățele, pentru fiecare porțiune cu sunet
    for i, value in enumerate(levels):
        if value > level * QUIET:
            if runs and runs[-1][1] == i:
                runs[-1][1] = i + 1
            else:
                runs.append([i, i + 1])
    runs = [run for run in runs if (run[1] - run[0]) * BLOCK > CLICK]
    joined = []  # porțiunile despărțite doar de tăceri scurte sunt sigur din aceeași replică
    for run in runs:
        if joined and (run[0] - joined[-1][1]) * BLOCK < MIN_PAUSE:
            joined[-1][1] = run[1]
        else:
            joined.append(run)
    runs = joined
    if len(runs) < count:
        raise LotRejected(f"{len(runs)} bucăți pentru {count} replici")
    ends = min((best_cuts(runs, [r * tempo for r in references]) for tempo in TEMPOS), key=lambda found: found[0])[1]
    pieces, first = [], 0
    for last in ends:
        start, end = runs[first][0] - round(0.1 / BLOCK), runs[last][1] + round(0.24 / BLOCK)
        # niciodată dincolo de mijlocul pauzei
        start = max(start, (runs[first - 1][1] + runs[first][0]) // 2 if first else 0)
        end = min(end, (runs[last][1] + runs[last + 1][0]) // 2 if last + 1 < len(runs) else len(levels))
        block = int(BLOCK * rate) * 2
        pieces.append(pcm[start * block:end * block])
        first = last + 1
    return pieces


def louder(pcm, gain):
    """Aduce vocea la nivelul fișierelor de până acum, fără să distorsioneze (cel mult 8 dB în sus sau în jos)."""
    data = samples(pcm)
    peak = max(max(data, default=0), -min(data, default=0)) or 1
    gain = min(max(gain, 10 ** (-8 / 20)), 10 ** (8 / 20), 0.95 * 32767 / peak)
    return array.array("h", (int(v * gain) for v in data)).tobytes()


def plausible(speech, reference):
    """Durata vorbirii (secunde) față de cea așteptată: prea scurtă = lipsesc cuvinte, prea lungă = e altceva acolo."""
    return max(voce.EMPTY_PART, 0.45 * reference - 0.1) <= speech <= 1.8 * reference + 0.8


# ---------- verificarea textului ----------

UNITS = "zero unu doi trei patru cinci sase sapte opt noua zece unsprezece doisprezece treisprezece paisprezece " \
        "cincisprezece saisprezece saptesprezece optsprezece nouasprezece".split()
TENS = {2: "douazeci", 3: "treizeci", 4: "patruzeci", 5: "cincizeci", 6: "saizeci", 7: "saptezeci", 8: "optzeci",
        9: "nouazeci"}
SAME = {"una": "unu", "doua": "doi", "douasprezece": "doisprezece"}
SIGNS = {"+": " plus ", "×": " ori ", "=": " egal "}
NUMBERS = set(UNITS) | set(TENS.values()) | {"suta", "un", "o"}


def number_words(match):
    number = int(match.group())
    if number < 20:
        return f" {UNITS[number]} "
    if number < 100:
        return f" {TENS[number // 10]} " + (f"si {UNITS[number % 10]} " if number % 10 else "")
    return f" {number} "


def spoken_words(text):
    """Cuvintele, fără diacritice, cu numerele în litere și literele lungite scurtate („muuu” = „mu”): ce contează
    la comparație, oricum ar scrie transcrierea."""
    text = voce.plain(text)
    for sign, word in SIGNS.items():
        text = text.replace(sign, word)
    text = re.sub(r"\d+", number_words, text)
    return [re.sub(r"(.)\1+", r"\1", SAME.get(word, word)) for word in re.findall(r"\w+", text)]


def same_text(expected, heard):
    """Replicile scurte trebuie auzite întocmai. La cele lungi se iartă cel mult un cuvânt din opt scris puțin altfel
    de transcriere, dar niciodată un număr, un cuvânt lipsă sau unul în plus."""
    want, got = spoken_words(expected), spoken_words(heard)
    if "".join(want) == "".join(got):
        return bool(want)
    if len(want) <= 4:
        return False
    numbers = {re.sub(r"(.)\1+", r"\1", word) for word in NUMBERS}
    changed = 0
    for kind, a, b, c, d in SequenceMatcher(None, want, got, autojunk=False).get_opcodes():
        if kind == "equal":
            continue
        close = SequenceMatcher(None, "".join(want[a:b]), "".join(got[c:d]), autojunk=False).ratio() >= 0.75
        if kind != "replace" or not close or numbers & set(want[a:b] + got[c:d]):
            return False
        changed += max(b - a, d - c)
    return changed <= max(1, len(want) // 8)


class Transcriber:
    """Gemini Transcribe: ascultă și spune ce cuvinte aude și când (cota gratuită: 300 de cereri pe zi)."""

    MODEL = "gemini-transcribe-1"
    WAITS = (5, 20)

    def __init__(self, key):
        self.key = key

    def words(self, pcm, lang):
        """[(cuvânt, început, sfârșit)] pentru mostrele s16le, mono, voce.SAMPLE_RATE."""
        import urllib.error
        import urllib.request

        file = io.BytesIO()
        write_wav(file, pcm, voce.SAMPLE_RATE)
        body = {"contents": [{"parts": [{"inlineData": {"mimeType": "audio/wav",
                                                        "data": base64.b64encode(file.getvalue()).decode()}}]}],
                "generationConfig": {"audioTranscriptionConfig": {"languageCodes": [lang], "wordTimestamp": True}}}
        request = urllib.request.Request(f"{voce.GEMINI_TTS_API}/models/{self.MODEL}:generateContent",
                                         data=json.dumps(body).encode(),
                                         headers={"Content-Type": "application/json", "X-Goog-Api-Key": self.key})
        for wait in (*self.WAITS, None):
            try:
                with urllib.request.urlopen(request, timeout=180) as response:
                    return self.parse(json.load(response))
            except urllib.error.HTTPError as exc:
                detail = exc.read().decode(errors="replace")[:300]
                if exc.code not in (429, 500, 503) or wait is None:
                    raise TranscriberUnavailable(f"HTTP {exc.code}: {detail}") from None
            except (OSError, ValueError, AttributeError, TypeError) as exc:
                if wait is None:
                    raise TranscriberUnavailable(f"răspuns nefolosibil: {exc}") from None
            time.sleep(wait)

    @staticmethod
    def parse(data):
        found = []
        for candidate in data.get("candidates") or []:
            for part in (candidate.get("content") or {}).get("parts") or []:
                for word in (part.get("audioTranscription") or {}).get("words") or []:
                    # „0.400s”; un moment lipsă înseamnă 0 (JSON-ul Google omite valorile zero)
                    start, end = (float(str(word.get(k) or "0s").rstrip("s")) for k in ("startOffset", "endOffset"))
                    found.append((str(word.get("word") or ""), start, end))
        return found


def write_wav(target, pcm, rate):
    with wave.open(target if hasattr(target, "write") else str(target), "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(rate)
        out.writeframes(pcm)


def heard_texts(files, lang, transcriber):
    """Ce se aude în fiecare fișier (mostrele lor), dintr-o singură cerere: lipite, cu o secundă de liniște între ele;
    momentul fiecărui cuvânt spune din ce fișier e."""
    second = 2 * voce.SAMPLE_RATE
    borders, joined, moment = [], [], 0.0
    for pcm in files:
        joined += [pcm, bytes(second)]
        moment += len(pcm) / second + 1
        borders.append(moment - 0.5)
    texts = [[] for _ in files]
    for word, start, end in transcriber.words(b"".join(joined), lang):
        texts[next((n for n, border in enumerate(borders) if (start + end) / 2 < border), len(files) - 1)].append(word)
    return [" ".join(words) for words in texts]


# ---------- un lot, de la cerere la fișiere ----------

def speech_reference(line):
    """Durata așteptată a vorbirii: din fișierul de până acum sau, dacă lipsește, din numărul de cuvinte."""
    if line.target.exists():
        return max(0.3, voce.duration(line.target) - voce.LEAD_IN - voce.TAIL)
    return max(0.5, voce.word_count(line.text) / 2.2)


def cut_and_check(pcm, rate, lot, tmp, transcriber):
    """Fișierele gata de publicat ale unui lot: ([(replică, mp3, durata vorbirii)], [(replică, motivul respingerii)])."""
    known = [level for level in (voice_level(block_levels(voce.decode(line.target), voce.SAMPLE_RATE))
                                 for line in lot if line.target.exists()) if level]
    level = voice_level(block_levels(pcm, rate))
    gain = sorted(known)[len(known) // 2] / level if known and level else 1
    good, bad = [], []
    references = [speech_reference(line) for line in lot]
    for number, (line, reference, piece) in enumerate(zip(lot, references, split(pcm, rate, references))):
        raw, trimmed, out = (Path(tmp) / f"{number:02d}{end}" for end in ("-brut.wav", "-taiat.wav", ".mp3"))
        write_wav(raw, louder(piece, gain), rate)
        voce.trim_silence(raw, trimmed)
        speech = voce.duration(trimmed)
        if not plausible(speech, reference):
            bad.append((line, f"durată nepotrivită ({speech:.1f} s față de ~{reference:.1f} s)"))
            continue
        voce.assemble([trimmed], [voce.TAIL], out, voce.LEAD_IN)
        sound = voce.decode(out)
        if voce.tail_noise(piece, rate) or voce.tail_noise(sound):
            bad.append((line, "zgomot la final"))
            continue
        good.append((line, out, speech, sound))
    # se ascultă chiar fișierele care ar ajunge pe site
    texts = heard_texts([sound for *_, sound in good], lot[0].lang, transcriber) if good else []
    accepted = []
    for (line, out, speech, _), heard in zip(good, texts):
        if same_text(line.text, heard):
            accepted.append((line, out, speech))
        else:
            bad.append((line, f"se aude „{heard}”"))
    return accepted, bad


def transcriber_works(lots, transcriber):
    """Înainte să consumăm cota de voce: verificarea recunoaște câteva fișiere care sunt deja bune pe site?"""
    sample = [line for line in lots[0] if line.target.exists()][:5]
    if not sample:
        return True
    texts = heard_texts([voce.decode(line.target) for line in sample], sample[0].lang, transcriber)
    return any(same_text(line.text, heard) for line, heard in zip(sample, texts))


async def run(lines, gemini, transcriber, log_file, adopt, day=None):
    """Face loturile de azi, cât ține cota. adopt(replică, mp3, momente) publică un fișier verificat și îi notează
    amprenta. Întoarce câte fișiere au primit vocea nouă."""
    day = day or voce.gemini_day()
    log = read_log(log_file)
    lots = plan(lines, log, day)
    if not lots or not gemini.available():
        return 0
    made, asked = 0, 0

    def save():
        known = {line.digest for line in lines}
        log["replici"] = {k: v for k, v in log["replici"].items() if k in known}
        log["respinse"] = {day: log["respinse"].get(day, 0)}
        Path(log_file).parent.mkdir(parents=True, exist_ok=True)
        Path(log_file).write_text(json.dumps(log, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    def reject(line, reason):
        record = log["replici"].setdefault(line.digest, {"fisier": line.label, "incercari": 0})
        record.update(incercari=record["incercari"] + 1, zi=day, motiv=reason)
        print(f"    ✗ {line.label} „{line.text}”: {reason}; rămâne vocea de până acum")

    try:
        if not await asyncio.to_thread(transcriber_works, lots, transcriber):
            raise TranscriberUnavailable("nu recunoaște replicile care sunt deja pe site")
        for lot in lots:
            if not gemini.available() or log["respinse"].get(day, 0) >= MAX_FAILED_LOTS:
                break
            asked += 1
            try:
                pcm, rate = await gemini.speak(transcript(lot), voce.CHIRP_LIO[lot[0].key], lot[0].style)
            except voce.GeminiUnavailable as exc:  # serviciul, nu replicile: nu se numără ca încercare
                print(f"::warning::lotul de {len(lot)} replici nu s-a putut cere: {exc}")
                break
            with tempfile.TemporaryDirectory() as tmp:
                try:
                    accepted, bad = await asyncio.to_thread(cut_and_check, pcm, rate, lot, tmp, transcriber)
                except (LotRejected, subprocess.CalledProcessError) as exc:
                    accepted, bad = [], [(line, f"lot respins: {exc}") for line in lot]
                for line, out, speech in accepted:
                    adopt(line, out, voce.proportional_timings(line.segments, voce.LEAD_IN, speech))
                    log["replici"].pop(line.digest, None)
                for line, reason in bad:
                    reject(line, reason)
            if len(accepted) * 2 < len(lot):
                log["respinse"][day] = log["respinse"].get(day, 0) + 1
            made += len(accepted)
            print(f"    🎭 lot {lot[0].key}, {lot[0].style}: {len(accepted)} din {len(lot)} replici verificate și înlocuite")
            save()
    except TranscriberUnavailable as exc:
        print(f"::warning::verificarea replicilor (Gemini Transcribe) nu merge: {exc}; vocile rămân cele de până acum")
    save()
    print(f"[audio] loturi Gemini: {made} replici înlocuite din {asked} cereri; "
          f"mai așteaptă {len(waiting(lines, log)) - made}")
    return made
