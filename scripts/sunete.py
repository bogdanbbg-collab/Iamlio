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
LOUD = -18.0     # cât de tare se aude fiecare (LUFS, ITU-R BS.1770): aproape cât vocea lui Lio
PEAK = 0.85      # niciun vârf mai sus: bătăile scurte se rotunjesc, ca să se poată auzi la fel de tare ca restul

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
    out = silence(4.4)
    hiss = biquad(biquad(noise(4.4, rng), "highpass", 500), "lowpass", 2600)
    add(out, 0, [x * (0.85 + 0.15 * math.sin(i / RATE * 2.3)) for i, x in enumerate(hiss)], 0.13)  # fondul moale, de departe
    for _ in range(110):  # stropi mărunți, printre ele
        f = rng.uniform(1500, 3600)
        add(out, rng.uniform(0, 4.2), struck(0.04, [(f, 1, 0.008)]), rng.uniform(0.08, 0.3))
    at = 0.12
    while at < 4.1:  # picături rare, care se aud una câte una: „pic” (tonul urcă, ca o bulă), pe pervaz
        f, up, v = rng.uniform(750, 1700), rng.uniform(7, 13), rng.uniform(0.55, 1)
        drop = tone(0.11, lambda t: f * (1 + up * t), [1, 0.18])
        add(out, at, [x * math.exp(-i / RATE / 0.028) for i, x in enumerate(shape(drop, 0.001, 0.01))], v)
        add(out, at, struck(0.03, [(f * 3.1, 1, 0.004)]), 0.35 * v)
        at += rng.choice((0.09, 0.14, 0.19, 0.27))
    thunder = biquad(biquad(noise(2.6, rng), "lowpass", 420), "highpass", 90)  # un tunet, de departe
    add(out, 1.3, [x * (0.6 + 0.4 * math.sin(i / RATE * 17 + 2 * math.sin(i / RATE * 5))) for i, x in enumerate(shape(thunder, 0.5, 1.9))], 1.5)
    return shape(out, 0.05, 0.4)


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
        f, v = ((2300, 1), (1650, 0.9))[n % 2]  # tic, apoi tac: carcasa de lemn răsună puțin
        add(out, 0.5 * n, struck(0.14, [(f, 1, 0.022), (f * 1.62, 0.45, 0.012), (f * 0.42, 0.7, 0.03)], 0.0004), v)
        add(out, 0.5 * n + 0.03, struck(0.1, [(f * 1.1, 1, 0.014)], 0.0004), 0.3 * v)
    return out


def usa(rng):
    out = silence(2.7)
    for at, v in ((0, 0.95), (0.19, 1), (0.38, 1), (1.4, 0.95), (1.59, 1), (1.78, 1)):  # cioc-cioc-cioc … cioc-cioc-cioc
        k = rng.uniform(0.98, 1.02)
        # lemn: sec, scurt, fără ton care să rămână; miezul lui e la 500–1500 Hz
        add(out, at, struck(0.12, [(240 * k, 0.5, 0.02), (530 * k, 1, 0.017), (790 * k, 1, 0.014), (1180 * k, 0.8, 0.01), (1730 * k, 0.5, 0.006)], 0.0005), v)
        add(out, at, [x * math.exp(-i / RATE / 0.003) for i, x in enumerate(biquad(noise(0.03, rng), "lowpass", 3200))], 0.9 * v)
    return out


def toba(rng):
    out = silence(3.6)

    def hit(at, v):  # toba mică din fanfară: pielea are ton, iar corzile de dedesubt zbârnâie după fiecare bătaie
        skin = tone(0.5, lambda t: 235 + 60 * math.exp(-t / 0.03), [0.9, 0.8, 0.6, 0.35, 0.2])
        add(out, at, [x * math.exp(-i / RATE / 0.13) for i, x in enumerate(shape(skin, 0.001, 0.05))], 0.7 * v)
        rattle = biquad(biquad(noise(0.34, rng), "highpass", 900), "lowpass", 6000)
        add(out, at, [x * math.exp(-i / RATE / 0.075) for i, x in enumerate(shape(rattle, 0.001, 0.05))], 0.95 * v)

    for bar in (0, 1.6):  # bum, bum, ra-ta-ta-ta bum
        for at, v in ((0, 1), (0.4, 1), (0.8, 0.7), (0.9, 0.7), (1.0, 0.75), (1.1, 0.8), (1.2, 1)):
            hit(bar + at, v)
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
        puff = [x * math.exp(-i / RATE / 0.06) for i, x in enumerate(shape(biquad(noise(0.24, rng), "bandpass", 900, 0.6), 0.012, 0.05))]
        add(out, 1.45 + 0.235 * n, puff, 3.4 if n % 4 == 0 else 2.4)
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

def loudness(sound):
    """Tăria în LUFS (ITU-R BS.1770): filtrul „K”, ferestre de 0,4 s, fără tăcerile dintre bătăi."""
    w = 2 * math.pi * 1500 / RATE  # raftul de sus al filtrului: +4 dB peste 1500 Hz
    gain, alpha, c = 10 ** (4 / 40), math.sin(w) / math.sqrt(2), math.cos(w)
    root = 2 * math.sqrt(gain) * alpha
    b0, b1, b2 = gain * (gain + 1 + (gain - 1) * c + root), -2 * gain * (gain - 1 + (gain + 1) * c), gain * (gain + 1 + (gain - 1) * c - root)
    a0, a1, a2 = gain + 1 - (gain - 1) * c + root, 2 * (gain - 1 - (gain + 1) * c), gain + 1 - (gain - 1) * c - root
    x1 = x2 = y1 = y2 = 0.0
    heard = []
    for x in biquad(sound, "highpass", 38, 0.5):
        y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0
        x2, x1, y2, y1 = x1, x, y1, y
        heard.append(y)
    size = int(0.4 * RATE)
    blocks = [sum(x * x for x in heard[i:i + size]) / size for i in range(0, len(heard) - size, size // 4)]

    def lufs(values):
        return -0.691 + 10 * math.log10(max(1e-12, sum(values) / max(1, len(values))))
    loud = [p for p in blocks if lufs([p]) > -70]
    return lufs([p for p in loud if lufs([p]) > lufs(loud) - 10])


def soften(x):
    """Sub 0,5 nimic nu se schimbă; peste, vârfurile se rotunjesc spre PEAK."""
    return x if abs(x) <= 0.5 else math.copysign(0.5 + (PEAK - 0.5) * math.tanh((abs(x) - 0.5) / (PEAK - 0.5)), x)


def render(name):
    sound = SOUNDS[name](random.Random(name))
    gain = 0.5 / max(abs(x) for x in sound)
    for _ in range(5):  # rotunjirea mai ia din tărie: se reia de câteva ori
        out = [soften(x * gain) for x in sound]
        gain *= 10 ** (min(6, LOUD - loudness(out)) / 20)
    return silence(LEAD) + out + silence(0.15)


def main():
    folder = FOLDER / KEY
    folder.mkdir(parents=True, exist_ok=True)
    for name in sys.argv[1:] or SOUNDS:
        data = struct.pack("<%dh" % len(sound := render(name)), *(round(x * 32767) for x in sound))
        target = folder / f"sunet-{name}.mp3"
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "s16le", "-ar", str(RATE), "-ac", "1", "-i", "-", "-c:a", "libmp3lame",
                        "-b:a", "64k", "-map_metadata", "-1", "-fflags", "+bitexact", str(target)], input=data, check=True)
        print(f"{target.name}: {len(sound) / RATE:.1f} s, vârf {max(abs(x) for x in sound):.2f}, {loudness(sound):.1f} LUFS")
    files = {p.name: hashlib.sha1(p.read_bytes()).hexdigest() for p in sorted(folder.glob("*.mp3"))}
    (FOLDER / "manifest.json").write_text(json.dumps({KEY: files}, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
