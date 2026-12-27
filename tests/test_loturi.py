"""Vocea Gemini pe loturi (scripts/loturi.py): tăierea la pauze, verificările și evidența, cu sunet sintetic."""

import asyncio
import io
import json
import math
import random
import shutil
import sys
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

import loturi  # noqa: E402
import stories  # noqa: E402
import voce  # noqa: E402

RATE = voce.SAMPLE_RATE
FFMPEG = unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "ffmpeg lipsește")


def tone(seconds, frequency=300, level=8000):
    return b"".join(int(level * math.sin(2 * math.pi * frequency * i / RATE)).to_bytes(2, "little", signed=True)
                    for i in range(int(seconds * RATE)))


def silence(seconds):
    return bytes(2 * int(seconds * RATE))


def noise(seconds, level=8000):
    rng = random.Random(1)
    return b"".join(rng.randint(-level, level * 2).to_bytes(2, "little", signed=True) for _ in range(int(seconds * RATE)))


def seconds_of(pcm):
    return len(pcm) / 2 / RATE


def frequency(pcm):
    """Ce ton se aude (Hz), din trecerile prin zero ale porțiunii cu sunet: spune care replică e în bucată."""
    data = [v for v in loturi.samples(pcm)]
    first = next(i for i, v in enumerate(data) if abs(v) > 1500)
    part = data[first:first + RATE // 5]
    return sum((a < 0) != (b < 0) for a, b in zip(part, part[1:])) / 2 / (len(part) / RATE)


class SplitTests(unittest.TestCase):
    def test_pieces_come_in_order_with_their_whole_sound(self):
        pcm = silence(0.4) + tone(0.6, 200) + silence(1) + tone(1.2, 400) + silence(0.9) + tone(0.4, 600) + silence(0.3)
        pieces = loturi.split(pcm, RATE, [0.7, 1, 0.5])
        for piece, wanted, length in zip(pieces, (200, 400, 600), (0.6, 1.2, 0.4)):
            self.assertAlmostEqual(frequency(piece), wanted, delta=20)
            self.assertGreaterEqual(seconds_of(piece), length)
            self.assertLess(seconds_of(piece), length + 0.5)

    def test_pause_between_sentences_of_a_line_is_not_a_cut(self):
        # „Bravo! … Ai ascultat!” are în interior o pauză chiar mai lungă decât cea dintre replici: contează durata
        for inside in (0.4, 0.9, 1.2):
            pcm = tone(0.6, 200) + silence(inside) + tone(0.8, 200) + silence(1) + tone(0.5, 500) + silence(1) + tone(2, 700)
            pieces = loturi.split(pcm, RATE, [2.2, 0.5, 1.9])
            self.assertGreater(seconds_of(pieces[0]), 1.4 + inside)
            self.assertEqual([round(frequency(p), -2) for p in pieces], [200, 500, 700])

    def test_slower_or_faster_reading_is_cut_the_same(self):
        for tempo in (0.75, 1.3):
            pcm = silence(1).join(tone(length * tempo, pitch) for length, pitch in ((0.5, 200), (2, 400), (1, 600)))
            pieces = loturi.split(pcm, RATE, [0.5, 2, 1])
            self.assertEqual([round(frequency(p), -2) for p in pieces], [200, 400, 600])

    def test_too_few_pieces_silence_or_no_pause_are_rejected(self):
        with self.assertRaisesRegex(loturi.LotRejected, "2 bucăți pentru 3"):
            loturi.split(tone(0.5) + silence(1) + tone(0.5), RATE, [0.5] * 3)
        with self.assertRaisesRegex(loturi.LotRejected, "1 bucăți pentru 2"):  # tăcerile scurte nu sunt pauze
            loturi.split(tone(1) + silence(0.2) + tone(1), RATE, [1, 1])
        for pcm in (b"", silence(3), tone(3)):
            with self.assertRaises(loturi.LotRejected):
                loturi.split(pcm, RATE, [1, 1])

    def test_breath_and_click_in_a_pause_do_not_count(self):
        breath, click = tone(0.3, 900, 120), tone(0.03)
        pcm = tone(0.5, 200) + silence(0.5) + breath + silence(0.5) + tone(0.5, 400) + silence(0.6) + click + \
            silence(0.6) + tone(0.5, 600)
        pieces = loturi.split(pcm, RATE, [0.5] * 3)
        self.assertEqual([round(frequency(p), -2) for p in pieces], [200, 400, 600])
        self.assertTrue(all(seconds_of(p) < 0.95 for p in pieces))

    def test_volume_follows_the_other_files_without_clipping(self):
        self.assertEqual(max(loturi.samples(loturi.louder(tone(0.1, level=4000), 1.5))), 6000)
        self.assertLessEqual(max(loturi.samples(loturi.louder(tone(0.1, level=30000), 2))), 0.96 * 32767)

    def test_length_must_fit(self):
        self.assertTrue(loturi.plausible(2.2, 2))
        self.assertTrue(loturi.plausible(0.35, 0.5))
        self.assertFalse(loturi.plausible(0.7, 2))
        self.assertFalse(loturi.plausible(5, 2))


class TextTests(unittest.TestCase):
    def test_transcription_writing_does_not_matter(self):
        for expected, heard in (("Șase!", "6"), ("Doi plus trei fac cinci.", "2+3 fac 5"), ("Da! Vaca face muuu!", "Da, vaca face mu."),
                                ("Aveam trei baloane, au rămas două.", "aveam 3 baloane au rămas 2"),
                                ("O zi are douăzeci și patru de ore.", "O zi are 24 de ore."), ("good night", "Goodnight.")):
            self.assertTrue(loturi.same_text(expected, heard), (expected, heard))

    def test_other_words_are_refused(self):
        for expected, heard in (("Cine este mare?", "Cine este mic?"), ("Șase!", "Șapte!"), ("Cerc!", ""), ("Roșu!", "Roșu, galben"),
                                ("Doi plus trei fac cinci.", "Doi plus trei fac șase."),
                                ("O săptămână are șapte zile la rând.", "O săptămână are șase zile la rând."),
                                ("Pune fiecare formă la locul ei.", "Pune fiecare minge la locul ei."),
                                ("Întoarce cartonașele și găsește perechile!", "Întoarce cartonașele și găsește"),
                                ("Hai să scriem cuvântul urs acum!", "Vesel, hai să scriem cuvântul urs acum!")):
            self.assertFalse(loturi.same_text(expected, heard), (expected, heard))

    def test_long_line_forgives_one_slightly_different_word(self):
        self.assertTrue(loturi.same_text("Albina duce polen de la o floare la alta.", "Albina duce polenul de la o floare la alta."))

    def test_letters_syllables_and_gaps_stay_on_the_old_voice(self):
        for name, text in (("a.mp3", "Da! Avion începe cu A!"), ("a.mp3", "Și Î este o vocală."), ("silabe-2.mp3", "Ca, să."),
                           ("a.mp3", "Ana … jucat în parc?"), ("a.mp3", "cu doi de i, și"), ("a.mp3", "Scriem s-a, cu cratimă.")):
            self.assertTrue(loturi.risky(name, text), text)
        for text in ("Alege un joc! O pară.", "Bravo! Ai ascultat cu mare atenție!", "Unde mergi…", "Hai la Ana acasă."):
            self.assertFalse(loturi.risky("silabe-2-q.mp3", text), text)


class PlanTests(unittest.TestCase):
    def line(self, n, key="feminin", mood="vesel", rank=1, lang="ro-RO"):
        return loturi.Line("jocuri", Path("x"), key, f"r{n}.mp3", [voce.Segment(f"Replica numărul {n}.", mood, "Lio")], rank, lang)

    def test_most_heard_first_and_one_voice_style_and_language_per_lot(self):
        # site-ul are o singură voce; dacă se adaugă alta („alta”), nu se amestecă în același lot și vine la urmă
        with mock.patch.dict(voce.VOICES, alta="x"), mock.patch.dict(voce.CHIRP_LIO, alta="Puck"):
            lines = [self.line(1, "alta", rank=0), self.line(2, rank=2), self.line(3, mood="calm", rank=0),
                     self.line(4, lang="en-US", rank=3), self.line(5, rank=2)]
            lots = loturi.plan(lines, loturi.read_log("nu-exista"), "azi")
        self.assertEqual([[x.name for x in lot] for lot in lots], [["r3.mp3"], ["r2.mp3", "r5.mp3"], ["r4.mp3"], ["r1.mp3"]])

    def test_sizes_shrink_after_each_failed_day_then_stop(self):
        lines = [self.line(n) for n in range(40)]
        for tries, size in enumerate(loturi.LOT_SIZES):
            log = {"replici": {x.digest: {"incercari": tries, "zi": "ieri"} for x in lines}, "respinse": {}}
            self.assertEqual(max(len(lot) for lot in loturi.plan(lines, log, "azi")), size)
            self.assertEqual(loturi.plan(lines, log, "ieri") if tries else [], [])  # nu de două ori în aceeași zi
        log = {"replici": {x.digest: {"incercari": loturi.MAX_TRIES, "zi": "ieri"} for x in lines}, "respinse": {}}
        self.assertEqual((loturi.plan(lines, log, "azi"), loturi.waiting(lines, log)), ([], []))

    def test_a_small_rest_joins_the_previous_lot(self):
        lots = loturi.plan([self.line(n) for n in range(43)], loturi.read_log("nu-exista"), "azi")
        self.assertEqual([len(lot) for lot in lots], [20, 23])

    def test_every_site_line_fits_in_a_lot(self):
        lines = stories.shared_lines()
        lots = loturi.plan(lines, loturi.read_log("nu-exista"), "azi")
        self.assertEqual(sum(map(len, lots)), len(loturi.waiting(lines, loturi.read_log("nu-exista"))))
        for lot in lots:
            self.assertEqual(loturi.transcript(lot).count("<long pause>"), len(lot) - 1)
            self.assertEqual(loturi.transcript(lot).count("<"), len(lot) - 1)


class FakeGemini:
    """Citește replicile unui lot: fiecare text are tonul și durata lui; `spoil` strică sunetul."""

    def __init__(self, texts, spoil=None, limit=10):
        self.texts, self.spoil, self.asked = texts, spoil or (lambda parts: parts), []
        self.budget = mock.Mock(left=lambda: limit - len(self.asked))
        self.broken = ""

    def available(self):
        return not self.broken and self.budget.left() > 0

    async def speak(self, text, voice, style):
        self.asked.append(text.split(loturi.PAUSE_TAG))
        parts = self.spoil([tone(0.8, self.texts[t]) for t in self.asked[-1]])
        return silence(1.2).join(parts), RATE


class FakeTranscriber:
    """Recunoaște replicile după tonul lor, cu momentele cuvintelor, ca serviciul adevărat."""

    def __init__(self, texts, mishear=None):
        self.by_tone, self.mishear, self.calls = {f: t for t, f in texts.items()}, mishear or {}, 0

    def words(self, pcm, lang):
        self.calls += 1
        found, step = [], int(0.02 * RATE) * 2
        levels = loturi.block_levels(pcm, RATE)
        start = None
        for i, value in enumerate(levels + [0]):
            if value > 1000 and start is None:
                start = i
            elif value <= 1000 and start is not None:
                heard = frequency(pcm[start * step:i * step])
                text = self.by_tone[min(self.by_tone, key=lambda f: abs(f - heard))]
                words = self.mishear.get(text, text).split()
                length = (i - start) * 0.02 / max(1, len(words))
                found += [(w, start * 0.02 + n * length, start * 0.02 + (n + 1) * length) for n, w in enumerate(words)]
                start = None
        return found


@FFMPEG
class RunTests(unittest.TestCase):
    TEXTS = {"Bravo!": 200, "Mai încearcă!": 320, "Vreau un măr.": 440, "Câte sunt?": 560}

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        self.folder, self.log = self.tmp / "jocuri", self.tmp / "rapoarte" / "voce-loturi.json"
        self.items = [(f"r{n}.mp3", [voce.Segment(t, "vesel", "Lio")]) for n, t in enumerate(self.TEXTS)]
        for key in voce.VOICES:
            (self.folder / key).mkdir(parents=True)
            for (name, _), pitch in zip(self.items, self.TEXTS.values()):  # „Chirp”: aceleași tonuri, mai încet
                raw = self.tmp / "x.wav"
                loturi.write_wav(raw, tone(0.7, pitch, 5000), RATE)
                voce.assemble([raw], [voce.TAIL], self.folder / key / name)
        self.manifest = {**{key: {name: "chirp" for name, _ in self.items} for key in voce.VOICES},
                         "timing": {key: {name: [[0.6, 1.3]] for name, _ in self.items} for key in voce.VOICES},
                         "motor": {key: {name: "chirp" for name, _ in self.items} for key in voce.VOICES}}
        stories.write_json_atomic(self.folder / "manifest.json", self.manifest)

    def lines(self, keys=("feminin",)):
        manifest = stories.read_manifest(self.folder / "manifest.json")
        found = [loturi.Line("jocuri", self.folder, key, name, segments, 0) for key in keys for name, segments in self.items]
        return [line for line in found if manifest[line.key][line.name] != line.digest]

    def go(self, gemini, transcriber=None, day="2026-01-01", keys=("feminin",)):
        with mock.patch("builtins.print"):
            return asyncio.run(loturi.run(self.lines(keys), gemini, transcriber or FakeTranscriber(self.TEXTS), self.log,
                                          stories.adopt_line, day))

    def files(self, key="feminin"):
        return {name: (self.folder / key / name).read_bytes() for name, _ in self.items}

    def motors(self, key="feminin"):
        return list(stories.read_manifest(self.folder / "manifest.json")["motor"][key].values())

    def test_good_lot_replaces_every_file_in_one_request(self):
        gemini = FakeGemini(self.TEXTS)
        self.assertEqual(self.go(gemini), 4)
        self.assertEqual(len(gemini.asked), 1)
        self.assertEqual(self.motors(), ["gemini"] * 4)
        for (name, _), pitch in zip(self.items, self.TEXTS.values()):
            target = self.folder / "feminin" / name
            self.assertEqual(stories.audio_problem(target), "")
            sound = voce.decode(target)
            self.assertAlmostEqual(frequency(sound), pitch, delta=15)
            self.assertGreater(next(i for i, v in enumerate(loturi.samples(sound)) if abs(v) > 500) / RATE, 0.5)
            self.assertAlmostEqual(loturi.voice_level(loturi.block_levels(sound, RATE)), 5000 / 2 ** 0.5, delta=700)
        self.assertEqual(self.go(gemini), 0)  # nimic de refăcut
        self.assertEqual(len(gemini.asked), 1)

    def test_accepted_files_are_not_made_again_with_chirp(self):
        self.go(FakeGemini(self.TEXTS))
        before = self.files()
        with mock.patch.object(voce, "render", side_effect=AssertionError("nu trebuie refăcut nimic")):
            asyncio.run(stories.generate_audio_set(self.folder, self.items, [], gemini_digest=loturi.digest))
        self.assertEqual(self.files(), before)
        self.assertEqual(self.motors(), ["gemini"] * 4)
        # un text schimbat nu mai are amprenta bună: se reface cu vocea obișnuită, apoi intră iar într-un lot
        changed = [(self.items[0][0], [voce.Segment("Super!", "vesel", "Lio")])] + self.items[1:]
        made = []

        async def render(segments, key, characters, target, **_):
            made.append((key, target.name))
            return [[0.6, 1.2]]

        with mock.patch.object(voce, "render", render), mock.patch.object(stories, "ROOT", self.tmp), mock.patch("builtins.print"):
            asyncio.run(stories.generate_audio_set(self.folder, changed, [], gemini_digest=loturi.digest))
        self.assertEqual(sorted(made), [("feminin", "r0.mp3")])

    def test_swapped_or_wrong_sentence_keeps_the_old_files(self):
        before = self.files()
        self.go(FakeGemini(self.TEXTS, lambda parts: [parts[1], parts[0], *parts[2:]]))
        after = self.files()
        self.assertEqual([before[n] == after[n] for n in before], [True, True, False, False])
        self.assertEqual(self.motors(), ["chirp", "chirp", "gemini", "gemini"])
        log = json.loads(self.log.read_text())
        self.assertEqual({r["fisier"] for r in log["replici"].values()}, {"jocuri/feminin/r0.mp3", "jocuri/feminin/r1.mp3"})
        # nu se reiau în aceeași zi, ci a doua zi, doar ele
        gemini = FakeGemini(self.TEXTS)
        self.assertEqual(self.go(gemini), 0)
        self.assertEqual(gemini.asked, [])
        self.assertEqual(self.go(gemini, day="2026-01-02"), 2)
        self.assertEqual(gemini.asked, [["Bravo!", "Mai încearcă!"]])
        self.assertEqual(json.loads(self.log.read_text())["replici"], {})

    def test_missing_line_extra_length_and_noise_are_refused(self):
        for spoil, accepted in ((lambda parts: parts[:-1], 0),
                                (lambda parts: [*parts, parts[0]], 3),  # o replică în plus: ultima bucată e greșită
                                (lambda parts: [parts[0] * 4, *parts[1:]], 3),
                                (lambda parts: [*parts[:-1], parts[-1] + noise(0.15, 10000)], 3)):
            before = self.files()
            self.assertEqual(self.go(FakeGemini(self.TEXTS, spoil)), accepted)
            after = self.files()
            self.assertEqual(sum(before[n] == after[n] for n in before), 4 - accepted)
            self.log.unlink()
            stories.write_json_atomic(self.folder / "manifest.json", self.manifest)

    def test_no_voice_request_when_the_check_does_not_work(self):
        class Deaf:
            def words(self, pcm, lang):
                raise loturi.TranscriberUnavailable("HTTP 404")

        for transcriber in (Deaf(), FakeTranscriber(self.TEXTS, {t: "altceva" for t in self.TEXTS})):
            gemini, before = FakeGemini(self.TEXTS), self.files()
            self.assertEqual(self.go(gemini, transcriber), 0)
            self.assertEqual((gemini.asked, self.files()), ([], before))
            self.assertEqual(json.loads(self.log.read_text())["replici"], {})  # nu e vina replicilor

    def test_check_failing_after_the_voice_request_publishes_nothing(self):
        class Tired(FakeTranscriber):
            def words(self, pcm, lang):
                if self.calls:
                    raise loturi.TranscriberUnavailable("HTTP 429")
                return super().words(pcm, lang)

        before = self.files()
        self.assertEqual(self.go(FakeGemini(self.TEXTS), Tired(self.TEXTS)), 0)
        self.assertEqual((self.files(), self.motors()), (before, ["chirp"] * 4))

    def test_two_refused_lots_stop_the_day(self):
        with mock.patch.object(loturi, "LOT_SIZES", (1, 1, 1)):
            gemini = FakeGemini(self.TEXTS, lambda parts: [silence(1)])
            self.go(gemini)
            self.assertEqual(len(gemini.asked), loturi.MAX_FAILED_LOTS)
            self.go(gemini)  # altă publicare în aceeași zi
            self.assertEqual(len(gemini.asked), loturi.MAX_FAILED_LOTS)
            self.go(gemini, day="2026-01-02")
            self.assertEqual(len(gemini.asked), 2 * loturi.MAX_FAILED_LOTS)

    def test_quota_is_respected(self):
        with mock.patch.object(loturi, "LOT_SIZES", (1, 1, 1)):
            self.assertEqual(self.go(FakeGemini(self.TEXTS, limit=3)), 3)
        self.assertEqual(self.motors(), ["gemini"] * 3 + ["chirp"])


class OrderTests(unittest.TestCase):
    def test_games_get_the_quota_before_stories_and_a_failure_does_not_stop_them(self):
        steps = []

        async def audio_set(audio_dir, items, characters, chirp=None, gemini=None, keys=(), style="", gemini_digest=None):
            steps.append(f"poveste {keys[0]}" if gemini else "chirp")

        async def lots(lines, gemini, transcriber, log_file, adopt):
            steps.append("loturi")
            raise OSError("disc plin")

        async def english():
            steps.append("engleza")

        gemini = mock.Mock(key="cheie", broken="", made=0)
        story = Path("poveste"), {"categories": []}
        with mock.patch.multiple(stories, valid_stories=lambda: [story], narration_items=lambda data: [], make_chirp=lambda: None,
                                 make_gemini=lambda: gemini, generate_audio_set=audio_set, generate_english=english), \
                mock.patch.object(loturi, "run", lots), mock.patch("builtins.print"):
            self.assertEqual(stories.cmd_audio(), 0)
        self.assertEqual(steps, ["chirp"] * 3 + ["engleza", "loturi", "poveste feminin"])


class ServiceTests(unittest.TestCase):
    def test_transcriber_request_and_answer(self):
        answer = {"candidates": [{"content": {"parts": [{"audioTranscription": {"text": "Bună Lio", "words": [
            {"word": "Bună", "endOffset": "0.400s"}, {"word": "Lio", "startOffset": "0.500s", "endOffset": "0.800s"}]}}]}}]}
        sent = []

        def urlopen(request, timeout):
            sent.append(request)
            return io.BytesIO(json.dumps(answer).encode())

        with mock.patch("urllib.request.urlopen", urlopen):
            words = loturi.Transcriber("cheie-secreta").words(silence(0.1), "ro-RO")
        self.assertEqual(words, [("Bună", 0, 0.4), ("Lio", 0.5, 0.8)])
        self.assertIn("gemini-transcribe-1:generateContent", sent[0].full_url)
        self.assertNotIn("cheie-secreta", sent[0].full_url)
        body = json.loads(sent[0].data)
        self.assertEqual(body["generationConfig"]["audioTranscriptionConfig"], {"languageCodes": ["ro-RO"], "wordTimestamp": True})

    def test_transcriber_error_is_readable(self):
        error = urllib.error.HTTPError("url", 404, "", {}, io.BytesIO(b"model not found"))
        with mock.patch("urllib.request.urlopen", side_effect=error), \
                self.assertRaisesRegex(loturi.TranscriberUnavailable, "HTTP 404: model not found"):
            loturi.Transcriber("cheie").words(silence(0.1), "ro-RO")

    def test_style_travels_outside_the_text_and_a_bad_request_does_not_stop_the_stories(self):
        sent = []

        def urlopen(request, timeout):
            sent.append(json.loads(request.data))
            raise urllib.error.HTTPError("url", 400, "", {}, io.BytesIO(b"bad"))

        gemini = voce.Gemini("cheie", voce.GeminiBudget())
        with mock.patch("urllib.request.urlopen", urlopen):
            with self.assertRaises(voce.GeminiUnavailable):
                asyncio.run(gemini.speak("Bravo!", "Leda", "calm"))
            self.assertEqual(sent[0]["contents"][0]["parts"], [{"text": "Bravo!", "speech_metadata": {"style": "calm"}}])
            self.assertEqual(gemini.broken, "")

    @FFMPEG
    def test_english_words_made_with_gemini_are_kept(self):
        with tempfile.TemporaryDirectory() as tmp:
            made = []

            async def render(segments, key, characters, target, synth=None):
                made.append((key, target.name))
                target.write_bytes(b"x")

            with mock.patch.object(stories, "ENGLISH_AUDIO_DIR", Path(tmp)), mock.patch.object(stories, "ROOT", Path(tmp)), \
                    mock.patch.object(stories, "english_items", lambda: [("en-cat.mp3", "cat")]), \
                    mock.patch.object(voce, "render", render), mock.patch("builtins.print"), \
                    mock.patch.dict(sys.modules, {"edge_tts": mock.Mock()}):
                asyncio.run(stories.generate_english())
                self.assertEqual(made, [("feminin", "en-cat.mp3")])
                line = loturi.Line("engleza", Path(tmp), "feminin", "en-cat.mp3", [voce.Segment("cat")], 3, "en-US")
                new = Path(tmp) / "nou.mp3"
                new.write_bytes(b"gemini")
                stories.adopt_line(line, new, [[0.6, 1]])
                asyncio.run(stories.generate_english())
                self.assertEqual(made, [("feminin", "en-cat.mp3")])
                self.assertEqual(line.target.read_bytes(), b"gemini")
                self.assertEqual(stories.read_manifest(Path(tmp) / "manifest.json")["feminin"]["en-cat.mp3"], line.digest)


if __name__ == "__main__":
    unittest.main()
