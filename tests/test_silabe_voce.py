"""Silabele spuse rar: cerute împreună, tăiate la pauze (scripts/voce.py)."""

import array
import asyncio
import math
import re
import shutil
import sys
import tempfile
import unittest
import wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import voce  # noqa: E402

RATE = voce.SAMPLE_RATE


def sound(*plan):
    """Mostre: („ton”, secunde) sau („liniște”, secunde)."""
    out = array.array("h")
    for kind, seconds in plan:
        for i in range(int(seconds * RATE)):
            out.append(int(9000 * math.sin(i * 440 * 2 * math.pi / RATE)) if kind == "ton" else 0)
    return out.tobytes()


class Cut(unittest.TestCase):
    def test_cuts_at_the_longest_pauses(self):
        pcm = sound(("liniște", .2), ("ton", .3), ("liniște", .2), ("ton", .3), ("liniște", 1), ("ton", .25), ("liniște", .9),
                    ("ton", .4), ("liniște", .3))
        pieces = voce.cut_at_pauses(pcm, 3)
        self.assertEqual(len(pieces), 3)
        lengths = [len(p) / 2 / RATE for p in pieces]
        self.assertAlmostEqual(lengths[0], .8 + .29, delta=.05)
        self.assertAlmostEqual(lengths[2], .4 + .29, delta=.05)

    def test_refuses_when_unsure(self):
        ton, short, long = ("ton", .3), ("liniște", .15), ("liniște", 1)
        self.assertIsNone(voce.cut_at_pauses(sound(ton, long, ton), 3), "o bucată lipsește")
        self.assertIsNone(voce.cut_at_pauses(sound(ton, short, ton), 2), "pauza e prea scurtă")
        self.assertIsNone(voce.cut_at_pauses(sound(ton, long, ton, long, ton), 2), "două pauze la fel de lungi")
        self.assertIsNone(voce.cut_at_pauses(sound(ton, long, ("ton", .04)), 2), "o bucată goală")
        self.assertIsNone(voce.cut_at_pauses(sound(("liniște", 1)), 2))
        self.assertIsNone(voce.cut_at_pauses(b"", 1))


    def test_a_silent_syllable_is_refused(self):
        click = array.array("h", [150 if i % 40 < 20 else -150 for i in range(int(.3 * RATE))]).tobytes()
        self.assertFalse(voce.sounds_right("ca…", .3, click))
        self.assertTrue(voce.sounds_right("ca…", .3, sound(("ton", .3))))

    def test_a_syllable_is_one_breath(self):
        self.assertTrue(voce.sounds_right("să.", .4, sound(("ton", .4))))
        self.assertFalse(voce.sounds_right("să.", .6, sound(("ton", .25), ("liniște", .12), ("ton", .25))), "să-ă")
        self.assertFalse(voce.sounds_right("să.", 1.2, sound(("ton", 1.2))), "prea lungă")


class Runs(unittest.TestCase):
    def seg(self, text, mood="calm", speaker="Lio"):
        return voce.Segment(text, mood, speaker)

    def test_only_short_neighbours_spoken_alike(self):
        s = [self.seg("O propoziție lungă, care se spune separat, ca orice altă propoziție."), self.seg("Ca…"), self.seg("să."),
             self.seg("Casă!", "vesel"), self.seg("Da!", "vesel", "Tina")]
        self.assertEqual(voce.together_runs(s), [(1, 3)])

    def test_ordinary_sentences_stay_separate(self):
        self.assertEqual(voce.together_runs([self.seg("Bună dimineața!"), self.seg("Hai la joacă!")]), [])


class FakeChirp:
    broken = ""

    def __init__(self, drop=0):
        self.asked, self.drop = [], drop

    async def synthesize(self, text, params, target, ssml=False):
        self.asked.append((text, ssml))
        words = re.sub("</?speak>", "", text).split(voce.BREAK)
        plan = []
        for word in words[:len(words) - 1 if len(self.asked) <= self.drop else None]:
            plan += [("ton", .3), ("liniște", .9)]
        with wave.open(str(target), "wb") as out:
            out.setnchannels(1), out.setsampwidth(2), out.setframerate(RATE)
            out.writeframes(sound(*plan))


@unittest.skipUnless(shutil.which("ffmpeg"), "ffmpeg lipsește")
class Render(unittest.TestCase):
    def render(self, chirp, *texts):
        segments = [voce.Segment(t, "calm", "Lio") for t in texts]
        with tempfile.TemporaryDirectory() as tmp:
            return asyncio.run(voce.render(segments, "feminin", [], Path(tmp) / "a.mp3", synth=chirp.synthesize,
                                           engine="chirp", chirp=chirp))

    def test_one_request_for_all_syllables(self):
        chirp = FakeChirp()
        timings = self.render(chirp, "Ca…", "să.", "Casă!")
        self.assertEqual(len(timings), 3)
        self.assertEqual(chirp.asked, [("<speak>" + voce.BREAK.join(["Ca", "să.", "Casă!"]) + "</speak>", True)])

    def test_asks_again_when_a_syllable_is_missing(self):
        chirp = FakeChirp(drop=1)
        self.assertEqual(len(self.render(chirp, "Ca…", "să.")), 2)
        self.assertEqual(len(chirp.asked), 2)

    def test_single_syllable_gets_a_carrier(self):
        chirp = FakeChirp()
        self.assertEqual(len(self.render(chirp, "nă!")), 1)
        self.assertEqual(chirp.asked, [("<speak>" + voce.CARRIER + voce.BREAK + "nă!</speak>", True)])


if __name__ == "__main__":
    unittest.main()
