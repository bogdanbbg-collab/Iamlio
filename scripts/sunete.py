#!/usr/bin/env python3
"""Sunetele adevărate din lecția „Ce se aude?” (ploaia, soneria, claxonul…), făcute de noi din zgomot filtrat și tonuri.

    python3 scripts/sunete.py [nume …]     scrie public/assets/audio/sunete/feminin/sunet-<nume>.mp3 și manifestul lor

Sunt fișiere, nu Web Audio pe loc, ca să se audă din același element audio ca vocea lui Lio: așa nu se pot suprapune cu ea,
iar pe iPhone se aud și cu telefonul pe silențios. Același script dă mereu același sunet. Are nevoie de ffmpeg.
Un sunet nou: o funcție cu numele lui, în SOUNDS; ce seamănă cu ce se scrie în ALIKE (nu stau în aceeași întrebare).
Testul „sunete:” din tests/e2e/jocuri.test.mjs ascultă fișierele: nu sunt mute, nici distorsionate, și diferă între ele.
"""

import hashlib
import json
import math
import random
import struct
import subprocess
import sys
from pathlib import Path

FOLDER = Path(__file__).resolve().parent.parent / "public" / "assets" / "audio" / "sunete"
KEY = "feminin"  # același folder ca al vocilor: joaca.js le găsește la fel
RATE = 44100
LEAD = 0.45      # joaca.js sare peste primele 0,4 secunde ale oricărui fișier
LOUD = 0.17      # cât de tare se aud momentele tari (media pătratică), cam cât vocea lui Lio
LOUDER = {"toba": 1.55, "usa": 1.5, "sonerie": 1.35, "ploaie": 1.1, "tren": 1.25, "sirena": 0.8}  # joasele și sunetele scurte se aud slab la telefon

# Sunete pe care un copil le-ar putea încurca: bătăi scurte, respectiv trâmbițe
ALIKE = [{"usa", "toba", "ceas"}, {"claxon", "sirena", "tren"}, {"ploaie", "tren"}]


# ---------- unelte ----------

def silence(seconds):
    return [0.0] * int(seconds * RATE)


def add(out, at, sound, volume=1.0):
    start = int(at * RATE)
    for i, x in enumerate(sound):
        if start + i < len(out):
            out[start + i] += x * volume


def biquad(sound, kind, frequency, q=0.7):
    """Filtru de ordinul doi (formulele RBJ, aceleași ca în Web Audio): lowpass, highpass, bandpass."""
    w = 2 * math.pi * frequency / RATE
    alpha, c = math.sin(w) / (2 * q), math.cos(w)
    b = {"lowpass": ((1 - c) / 2, 1 - c, (1 - c) / 2), "highpass": ((1 + c) / 2, -1 - c, (1 + c) / 2), "bandpass": (alpha, 0, -alpha)}[kind]
    b0, b1, b2 = (x / (1 + alpha) for x in b)
    a1, a2 = -2 * c / (1 + alpha), (1 - alpha) / (1 + alpha)
    x1 = x2 = y1 = y2 = 0.0
    out = []
    for x in sound:
        y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        x2, x1, y2, y1 = x1, x, y1, y
        out.append(y)
    return out


def noise(seconds, rng):
    return [rng.uniform(-1, 1) for _ in range(int(seconds * RATE))]


def shape(sound, attack, release):
    """Pornește și se stinge lin."""
    n, a, r = len(sound), max(1, int(attack * RATE)), max(1, int(release * RATE))
    return [x * min(1, i / a, (n - i) / r) for i, x in enumerate(sound)]


def struck(seconds, modes, attack=0.001):
    """Un lucru lovit: fiecare mod (frecvență, tărie, timp de stingere) sună și se stinge în ritmul lui."""
    return [min(1, i / RATE / attack) * sum(v * math.exp(-i / RATE / d) * math.sin(2 * math.pi * f * i / RATE) for f, v, d in modes)
            for i in range(int(seconds * RATE))]


def tone(seconds, pitch, harmonics):
    """Un ton cu armonice; pitch(t) = frecvența la momentul t."""
    out, phase = [], 0.0
    for i in range(int(seconds * RATE)):
        phase += 2 * math.pi * pitch(i / RATE) / RATE
        out.append(sum(v * math.sin(k * phase) for k, v in enumerate(harmonics, 1)))
    return out


# ---------- sunetele ----------

def ploaie(rng):
    out = silence(3.4)
    hiss = biquad(biquad(noise(3.4, rng), "highpass", 900), "lowpass", 6500)
    add(out, 0, [x * (0.85 + 0.15 * math.sin(i / RATE * 2.3)) for i, x in enumerate(hiss)], 0.22)
    for _ in range(260):  # stropi mărunți
        f = rng.uniform(2200, 6000)
        add(out, rng.uniform(0, 3.3), struck(0.02, [(f, 1, 0.004)]), rng.uniform(0.05, 0.3))
    for _ in range(26):   # picături mari, care fac „pic”: tonul urcă, ca o bulă
        f, up = rng.uniform(700, 1500), rng.uniform(8, 16)
        drop = tone(0.07, lambda t: f * (1 + up * t), [1])
        add(out, rng.uniform(0, 3.2), [x * math.exp(-i / RATE / 0.016) for i, x in enumerate(shape(drop, 0.001, 0.01))], rng.uniform(0.35, 0.8))
    return shape(out, 0.25, 0.5)


def sonerie(rng):
    out = silence(3.6)
    for at, f in ((0, 659.3), (0.55, 523.3), (1.8, 659.3), (2.35, 523.3)):
        add(out, at, shape(struck(1.25, [(f, 1, 0.5), (2 * f, 0.35, 0.3), (2.76 * f, 0.3, 0.14), (5.4 * f, 0.14, 0.05)]), 0.001, 0.2))
    return out


def claxon(rng):
    out = silence(1.7)
    for at, length in ((0, 0.2), (0.34, 0.2), (0.85, 0.7)):
        for f in (415, 523):  # două trâmbițe deodată, ca la mașinile adevărate
            horn = tone(length, lambda t: f, [1, 0.8, 0.9, 0.7, 0.55, 0.4, 0.3, 0.2, 0.12])
            add(out, at, shape(horn, 0.012, 0.03), 0.3)
    return biquad(out, "lowpass", 4200)


def ceas(rng):
    out = silence(3.3)
    for n in range(6):
        f, v = ((3100, 1), (2150, 0.85))[n % 2]  # tic, apoi tac
        tick = struck(0.09, [(f, 1, 0.011), (f * 1.62, 0.4, 0.007), (f * 0.37, 0.7, 0.02)], 0.0004)
        add(out, 0.5 * n, tick, v)
        add(out, 0.5 * n + 0.028, tick, 0.28 * v)
    return out


def usa(rng):
    out = silence(2.5)
    for at, v in ((0, 0.9), (0.23, 0.95), (0.46, 1), (1.35, 0.9), (1.58, 0.95), (1.81, 1)):
        k = rng.uniform(0.97, 1.03)
        add(out, at, struck(0.2, [(185 * k, 0.6, 0.035), (330 * k, 0.8, 0.03), (560 * k, 1, 0.024), (890 * k, 0.8, 0.015), (1450 * k, 0.5, 0.008)]), v)
        add(out, at, [x * math.exp(-i / RATE / 0.005) for i, x in enumerate(biquad(noise(0.04, rng), "lowpass", 2600))], v)
    return out


def toba(rng):
    out = silence(3.3)
    for at, v in ((0, 1), (0.6, 1), (1.2, 0.8), (1.5, 0.8), (1.8, 1), (2.4, 1)):
        skin = tone(0.8, lambda t: 130 + 90 * math.exp(-t / 0.05), [0.8, 0.7, 0.45, 0.3, 0.2, 0.12])
        add(out, at, [x * math.exp(-i / RATE / 0.2) for i, x in enumerate(shape(skin, 0.002, 0.05))], v)
        add(out, at, struck(0.4, [(330, 0.5, 0.13), (520, 0.6, 0.11), (690, 0.5, 0.09), (905, 0.35, 0.06)]), v)
        add(out, at, [x * math.exp(-i / RATE / 0.018) for i, x in enumerate(biquad(noise(0.1, rng), "bandpass", 1500))], 1.5 * v)
    return out


def sirena(rng):
    period = 1.05  # urcă și coboară: „uiu, uiu”
    wail = tone(3.3, lambda t: 620 * 2 ** (0.55 - 0.55 * math.cos(2 * math.pi * t / period)), [1, 0.5, 0.45, 0.2, 0.14])
    return shape(wail, 0.05, 0.25)


def tren(rng):
    out = silence(3.9)
    for at, length in ((0, 0.28), (0.4, 0.85)):  # fluierul: trei note deodată și abur
        for f in (466, 587, 740):
            add(out, at, shape(tone(length, lambda t: f * (1 - 0.05 * math.exp(-t / 0.04)), [1, 0.3, 0.12]), 0.04, 0.09), 0.26)
        add(out, at, shape(biquad(noise(length, rng), "bandpass", 2400), 0.03, 0.1), 0.18)
    for n in range(10):  # ciuf, ciuf, ciuf, ciuf
        puff = [x * math.exp(-i / RATE / 0.06) for i, x in enumerate(shape(biquad(noise(0.24, rng), "bandpass", 850, 0.6), 0.012, 0.05))]
        add(out, 1.45 + 0.235 * n, puff, 1.5 if n % 4 == 0 else 1)
    return out


def pasare(rng):
    out = silence(3.2)

    def chirp(at, start, end, length, v=1.0):
        song = tone(length, lambda t: start * (end / start) ** (t / length), [1, 0.12])
        add(out, at, [x * math.sin(math.pi * i / len(song)) ** 0.7 for i, x in enumerate(song)], v)

    for at in (0, 1.05, 2.1):
        chirp(at, 3300, 4600, 0.08)
        chirp(at + 0.14, 3300, 4600, 0.08)
        for n in range(6):  # trilul
            chirp(at + 0.32 + 0.065 * n, 4700 - 110 * n, 3300 - 60 * n, 0.05, 0.9)
        chirp(at + 0.76, 2700, 3900, 0.13)
    return out


SOUNDS = {f.__name__: f for f in (ploaie, sonerie, claxon, ceas, usa, toba, sirena, tren, pasare)}


# ---------- fișierele ----------

def level(sound):
    """Media pătratică a momentelor tari: un tic-tac are multă tăcere între bătăi, dar tot trebuie auzit."""
    step = RATE // 50
    windows = sorted(math.sqrt(sum(x * x for x in sound[i:i + step]) / step) for i in range(0, len(sound) - step, step))
    return windows[int(len(windows) * 0.95)]


def render(name):
    sound = SOUNDS[name](random.Random(name))
    gain = min(LOUD * LOUDER.get(name, 1) / level(sound), 0.8 / max(abs(x) for x in sound))
    return silence(LEAD) + [x * gain for x in sound] + silence(0.15)


def main():
    folder = FOLDER / KEY
    folder.mkdir(parents=True, exist_ok=True)
    for name in sys.argv[1:] or SOUNDS:
        data = struct.pack("<%dh" % len(sound := render(name)), *(round(x * 32767) for x in sound))
        target = folder / f"sunet-{name}.mp3"
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "s16le", "-ar", str(RATE), "-ac", "1", "-i", "-", "-c:a", "libmp3lame",
                        "-b:a", "64k", "-map_metadata", "-1", "-fflags", "+bitexact", str(target)], input=data, check=True)
        print(f"{target.name}: {len(sound) / RATE:.1f} s, vârf {max(abs(x) for x in sound):.2f}, momentele tari {level(sound):.3f}")
    files = {p.name: hashlib.sha1(p.read_bytes()).hexdigest() for p in sorted(folder.glob("*.mp3"))}
    (FOLDER / "manifest.json").write_text(json.dumps({KEY: files}, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
