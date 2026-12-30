"""Conținutul lecțiilor și jocurilor pe fișiere mici (scripts/lectii.py): la zi cu sursa, complet și cu vocea lui."""

import hashlib
import json
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import lectii  # noqa: E402
import loturi  # noqa: E402
import stories  # noqa: E402

AGES = ("3-4", "5-6", "7-8")
INDEX = lectii.read(lectii.LESSONS_DIR / "index.json")
FILES = [lectii.read(path) for path in lectii.subject_files()]
GAMES = lectii.read(lectii.GAMES_DIR / "silabe.json")
SOURCE = json.loads(lectii.PILOT.read_text(encoding="utf-8"))
LESSONS = {lesson["id"]: lesson for data in FILES for lesson in data["lectii"]}
SCREENS = [screen for lesson in LESSONS.values() for screen in lesson.get("ecrane", [])]
ROUNDS = [r for game in GAMES["jocuri"] for level in game["niveluri"] for r in level["runde"]]


class Files(unittest.TestCase):
    def test_generated_files_match_the_source(self):
        result = subprocess.run([sys.executable, str(ROOT / "scripts" / "lectii.py"), "--verifica"], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, "rulează: python3 scripts/lectii.py\n" + result.stdout + result.stderr)

    def test_index_and_files_have_the_same_lessons_once(self):
        listed = [lesson["id"] for lesson in INDEX["lectii"]]
        self.assertEqual(len(listed), len(set(listed)))
        self.assertEqual(sorted(listed), sorted(LESSONS))
        units = {unit["id"]: unit for unit in INDEX["unitati"]}
        self.assertEqual(len(units), len(INDEX["unitati"]))
        for lesson in INDEX["lectii"]:
            unit = units[lesson["unit"]]
            self.assertEqual((unit["subject"], unit["age"]), (lesson["subject"], lesson["age"]), lesson["id"])

    def test_every_age_and_subject_has_a_finished_path(self):
        for age in AGES:
            for subject in INDEX["materii"]:
                units = [u for u in INDEX["unitati"] if u["age"] == age and u["subject"] == subject["id"]]
                self.assertTrue(units, f"{subject['id']} {age}")
                for unit in units:
                    self.assertTrue([x for x in INDEX["lectii"] if x["unit"] == unit["id"]], unit["id"])
                    self.assertTrue(unit["rec"] and len(unit["sticker"]) == 2, unit["id"])

    def test_every_sticker_is_unique(self):
        script = (ROOT / "public" / "assets" / "js" / "iamlio.js").read_text(encoding="utf-8")
        all_of_them = [u["sticker"][0] for u in INDEX["unitati"]] + re.findall(r'\[\d+, "([^"]+)"', script)
        self.assertEqual([x for x in set(all_of_them) if all_of_them.count(x) > 1], [])

    def test_only_syllable_titles_are_said_slowly(self):
        self.assertEqual(lectii.title_line({"id": "x", "title": "s-a sau sa?"}), {"id": "x", "title": "s-a sau sa?"})
        self.assertEqual(lectii.title_line({"id": "x", "title": "Două bătăi: ca-să", "ecrane": []})["tts"], "Două bătăi… ca… să")

    def test_ordinary_lessons_follow_the_rules(self):
        import verifica_lectii
        self.assertEqual(verifica_lectii.problems(), [])

    def test_the_index_stays_small(self):
        size = (lectii.LESSONS_DIR / "index.json").stat().st_size
        self.assertLess(size / len(INDEX["lectii"]), 400, "în index stau doar numele, nu conținutul")


class Pilot(unittest.TestCase):
    def test_nothing_from_the_source_is_lost(self):
        def count(node, key):
            if isinstance(node, dict):
                return (key in node) + sum(count(v, key) for v in node.values())
            return sum(count(v, key) for v in node) if isinstance(node, list) else 0

        lessons = [x for x in LESSONS.values() if x.get("sursa")]
        self.assertEqual(sum(len(x["ecrane"]) for x in lessons), sum(len(x["ecrane"]) for x in SOURCE["lectii"]))
        self.assertEqual([x["id"] for x in SOURCE["lectii"] if x["id"] not in LESSONS], [])
        self.assertEqual(len(GAMES["jocuri"]), len(SOURCE["jocuri"]))
        self.assertEqual(sum(count(x, "mecanica") for x in SOURCE["lectii"]), len(SCREENS))

    def test_screens_have_text_words_and_a_right_answer(self):
        lines = {**GAMES["replici"]}
        words = {**GAMES["cuvinte"]}
        for data in FILES:
            lines.update(data.get("replici", {}))
            words.update(data.get("cuvinte", {}))
        for screen in SCREENS + ROUNDS:
            name = screen.get("id") or screen["linie"]
            self.assertIn(screen["linie"], lines, name)
            if screen["faza"] != "eu":
                self.assertIn(screen["greseala"], lines, name)
            if screen["mec"] == "bate" and screen["cuvant"]:
                heard = len(words[screen["cuvant"]]["silabe"]) - len(screen.get("ascunde") or [])
                self.assertEqual(screen["corect"], heard, name)
            if screen["mec"] == "punte":
                syllables = words[screen["cuvant"]]["silabe"]
                ends = [sum(map(len, syllables[:i])) for i in range(1, len(syllables))]
                self.assertTrue(set(screen["corect"]) <= set(ends), name)
            if screen["mec"] == "tren":
                self.assertEqual(screen["corect"], words[screen["cuvant"]]["silabe"], name)
                for syllable in screen["corect"] + (screen.get("inPlus") or []):
                    self.assertIn(syllable, GAMES["vagoane"], name)

    def test_single_word_gets_its_own_moment(self):
        voice = lectii.set_apart("Norul e moale și scurt: nor! Bate o dată.", "nor")
        self.assertEqual(lectii.parts_of(voice), ["Norul e moale și scurt…", "nor!", "Bate o dată."])
        self.assertEqual(lectii.single_beat(voice, "nor"), [["nor", [[1, 0]]]])
        self.assertEqual(lectii.set_apart("Urs! Are o bătaie.", "urs"), "Urs! Are o bătaie.")

    def test_last_syllable_stands_alone(self):
        self.assertEqual(lectii.parts_of("Suflă rar… pa… apoi… nă. Puntea stă aici."),
                         ["Suflă rar…", "pa…", "apoi…", "nă.", "Puntea stă aici."])

    def test_beats_point_inside_the_line(self):
        for data in [*FILES, GAMES, lectii.read(lectii.LESSONS_DIR / "comune.json")]:
            for name, line in data.get("replici", {}).items():
                parts = lectii.parts_of(line.get("tts") or line["text"])
                for word, beats in line.get("batai") or []:
                    self.assertTrue(beats, f"{name}: {word}")
                    self.assertEqual(beats, sorted(beats), name)
                    for part, fraction in beats:
                        self.assertLess(part, len(parts), name)
                        self.assertTrue(0 <= fraction < 1, name)

    def test_parent_cards_are_complete(self):
        cards = {unit: card for data in FILES for unit, card in data.get("parinti", {}).items()}
        self.assertEqual(sorted(cards), ["bat-din-labe", "silabe-5-6", "silabe-7-8"])
        for card in cards.values():
            self.assertTrue(all(card[k] for k in ("titlu", "silabe", "acasa", "dacaGreseste", "pregatit", "deStiut", "cuvinte")))


class Closing(unittest.TestCase):
    """Încheierea unui ecran („dupa”): clipul lui, bătăile lui și ce se ascunde."""

    def test_every_closing_line_has_a_clip_and_beats(self):
        wanted = [s["id"] for x in SOURCE["lectii"] for s in x["ecrane"] if s.get("dupa")]
        self.assertTrue(wanted)
        by_id = {s.get("id"): s for s in SCREENS}
        lines = {name: line for data in FILES for name, line in data.get("replici", {}).items()}
        voices = lectii.voice_lines()
        for name in wanted:
            clip = by_id[name]["incheiere"]
            self.assertEqual(clip, name + "-d")
            self.assertIn(clip, voices)
            self.assertTrue(lines[clip]["batai"], name)

    def test_beats_of_what_is_left(self):
        self.assertEqual(lectii.closing_beats("Ascund… ma… și rămâne… și… nă. Șină!", ["ma", "și", "nă"]), (1, [["șină", [[3, 0], [4, 0]]]]))
        self.assertEqual(lectii.closing_beats("Ascund… pan… și rămâne… da. Panda spune da!", ["pan", "da"]), (1, [["da", [[3, 0]]]]))
        self.assertEqual(lectii.closing_beats("La prima bătaie se aude… sa. Ca la salam!", ["sa", "la", "tă"]), (0, [["sa", [[1, 0]]]]))
        self.assertEqual(lectii.closing_beats("Bravo!", ["ma", "și", "nă"]), (0, []))

    def test_praise_knows_where_it_fits(self):
        common = lectii.read(lectii.LESSONS_DIR / "comune.json")
        for mechanic in lectii.MECHANICS.values():
            self.assertTrue([x for x in common["laude"] if mechanic in common["laudePentru"].get(x, [mechanic])], mechanic)


class Practice(unittest.TestCase):
    """Ecranele cu mecanică („practica”) ale lecțiilor obișnuite."""

    LESSONS = {name: lesson for name, lesson in LESSONS.items() if lesson.get("practica")}

    def test_each_line_gets_a_voice_and_a_place_in_the_manifest(self):
        self.assertGreaterEqual(len(self.LESSONS), 11)
        items = dict(stories.lesson_items())
        for name, lesson in self.LESSONS.items():
            view = lectii.views()[f"{lesson['subject']}-{lesson['age']}"][0]
            for n, screen in enumerate(lesson["practica"], 1):
                self.assertEqual([s.text for s in items[f"{name}-p{n}.mp3"]], [screen["say"]])
                self.assertIn(f"{name}-p{n}", view)
                if screen.get("gata"):
                    self.assertEqual([s.text for s in items[f"{name}-p{n}-d.mp3"]], [screen["gata"]])
                    self.assertIn(f"{name}-p{n}-d", view)

    def test_words_the_child_reads_alone_are_not_spoken_first(self):
        items = dict(stories.lesson_items())
        alone = [(name, n, f) for name, lesson in LESSONS.items() for n, f in enumerate(lesson.get("facts") or [], 1) if f.get("citit")]
        self.assertGreater(len(alone), 10)
        for name, n, fact in alone:
            self.assertEqual([s.text for s in items[f"{name}-{n}-q.mp3"]], [fact["ask"]])
            self.assertEqual([s.text for s in items[f"{name}-{n}-d.mp3"]], [fact["gata"]])
            self.assertIn(f"{name}-{n}-d", lectii.views()[f"{LESSONS[name]['subject']}-{LESSONS[name]['age']}"][0])

    def test_mistakes_are_found_in_reading(self):
        import verifica_lectii
        read = {"mec": "citeste", "vagoane": ["N", "A", "S"], "variante": ["👃 nas", "☁️ nor"], "say": "Citește!", "gata": "Nas! Bravo."}
        repeat = {"mec": "citeste", "variante": ["🐮🌿 vaca paște", "🐴🌿 calul paște"], "say": "Vaca paște!", "gata": "Vaca paște."}
        written = {**read, "variante": ["pe față", "pe picior"]}
        for good, bad in ((read, [{"vagoane": ["N"]}, {"vagoane": ["N", "asta"]}, {"say": "Citește nas!"}, {"gata": "Bravo!"}, {"gata": ""},
                                  {"variante": ["👃 nas"]}, {"variante": ["👃 nas", "nor"]}, {"variante": ["👃", "☁️ nor"]}]),
                          (repeat, [{"variante": []}, {"gata": "fără punct"}]), (written, [{"variante": ["pe față", "x" * 29]}])):
            self.assertEqual(list(verifica_lectii.check_read(good)), [], good)
            for change in bad:
                self.assertTrue(list(verifica_lectii.check_read({**good, **change})), change)

    def test_every_mechanic_of_the_page_is_checked(self):
        import verifica_lectii
        script = (lectii.ASSETS / "js" / "mecanici.js").read_text(encoding="utf-8")
        self.assertEqual(set(re.findall(r'^  add\("(\w+)"', script, re.M)), set(verifica_lectii.PRACTICE))

    def test_letters_and_digits_of_the_curriculum_can_be_traced(self):
        import verifica_lectii
        self.assertEqual(verifica_lectii.signs(), set("AMINEUROLTSCPDĂÎVȘFBbd0123456789"))
        traced = [sign for x in self.LESSONS.values() for s in x["practica"] if s["mec"] == "urma" for sign in s.get("semn", "")]
        self.assertEqual(sorted(traced), sorted(verifica_lectii.signs()), "fiecare se scrie o singură dată")

    def test_mistakes_are_found(self):
        import verifica_lectii

        def wrong(*screens, **lesson):
            return list(verifica_lectii.check_practice({"practica": list(screens), **lesson}))

        good = {"mec": "urma", "semn": "A", "say": "Scrie litera A!"}
        clock = {"mec": "ceas", "ora": "3:30", "start": "3:00", "pas": 15, "say": "Pune ceasul!"}
        read = {"mec": "ceas", "ora": "3:30", "variante": ["3 și jumătate", "ora 6"], "say": "Ce oră e?"}
        self.assertEqual(wrong(good, clock, read), [])
        for bad in ({**good, "semn": "Q"}, {**good, "semn": "ABC"}, {**good, "say": "fără punct"}, {**good, "mec": "dans"},
                    {**clock, "ora": "13:00"}, {**clock, "ora": "3:25"}, {**clock, "start": "3:30"}, {**clock, "start": "4:00"}, {**clock, "start": "2:45"},
                    {**clock, "pas": 10}, {**clock, "en": "half past three"}, {**read, "variante": ["ora 3", "ora 3"]}):
            self.assertTrue(wrong(good, bad), bad)
        self.assertTrue(wrong(good), "un singur ecran e prea puțin")

    def test_mistakes_in_scenes_and_mazes_are_found(self):
        import verifica_lectii

        def wrong(screen):
            return list(verifica_lectii.check_practice({"practica": [scene, screen]}))

        scene = {"mec": "scena", "scena": "camera", "loc": "sub-pat", "say": "Atinge locul!"}
        maze = {"mec": "labirint", "cum": "intoarceri", "harta": ["1.T", "#.#", "#S#"], "semne": {"T": "🏠", "1": "🌳"}, "say": "Du-l pe Lio acasă!"}
        line = {**maze, "cum": "comenzi", "locuri": 5}  # drumul are 4 comenzi
        for good in (scene, maze, line, {**line, "locuri": 4}, {**maze, "semne": {"T": "🏠", "1": "🏠"}, "say": "Lio o ia la dreapta."}):
            self.assertEqual(wrong(good), [], good)
        for bad in ({**scene, "loc": "pe-luna"}, {**scene, "scena": "luna"}, {**maze, "harta": ["1.T", "###", "#S#"]},
                    {**maze, "harta": ["1.T", "#.#"]}, {**maze, "harta": ["1.T", "#.", "#S#"]}, {**maze, "harta": ["1.T", "#S#", "#S#"]},
                    {**maze, "semne": {"T": "🏠"}}, {**maze, "cum": "zbor"}, {**maze, "spre": "nord"}, {**line, "locuri": 3},
                    {**line, "locuri": 9}, {**maze, "semne": {"T": "🏠", "1": "🏠"}}, {**maze, "harta": ["S1T", "###", "###"]}):
            self.assertTrue(wrong(bad), bad)

    def test_drawings_of_the_scenes_exist(self):
        script = (lectii.ASSETS / "js" / "mecanici.js").read_text(encoding="utf-8")
        for name in re.findall(r'(?:img|front): "([\w-]+)"', script) + ["liosus", "masinasus"]:
            self.assertTrue((lectii.ASSETS / "img" / "lume" / f"{name}.webp").exists(), name)

    def test_mistakes_are_found_in_rhythm_breath_fingers_market_and_cake(self):
        import verifica_lectii
        rhythm = {"mec": "ritm", "ritm": "T-tT"}
        turns = {"mec": "ritm", "ritm": "..T", "prieten": "@mia", "numar": True}
        market = {"mec": "piata", "marfa": [["🍎", 3], ["🍞", 4]], "bani": [1, 5]}
        cake = {"mec": "taie", "forma": "turta", "parti": 4, "prieteni": ["lio", "mia"]}
        fingers = {"mec": "degete", "tinta": 7, "start": 10}
        for good, bad in ((rhythm, [{"ritm": "T-"}, {"ritm": "T--T"}, {"ritm": ""}, {"ritm": "T" * 11}, {"ritm": "xT"}, {"numar": True}, {"prieten": "@mia"}]),
                          (turns, [{"ritm": "T.."}, {"prieten": "@ion"}, {"prieten": None}]),
                          ({"mec": "sufla", "forma": "nor"}, [{"forma": "lumânare"}]),
                          (fingers, [{"tinta": 11}, {"tinta": 10}, {"start": None}]),
                          (market, [{"bani": [1, 2]}, {"bani": [5, 1]}, {"bani": [5, 10]}, {"marfa": [["🍎", 2.5]]}, {"marfa": []}, {"marfa": [["🍎", 14]]},
                                    {"platit": 5}, {"platit": 30}]),
                          ({**market, "platit": 10}, [{"platit": 7}]),
                          (cake, [{"parti": 3}, {"prieteni": ["lio"]}, {"prieteni": ["lio", "lio"]}, {"prieteni": ["lio", "mia", "pufi"]}, {"forma": "tort"}])):
            check = verifica_lectii.PRACTICE[good["mec"]]
            self.assertEqual(list(check(good)), [], good)
            for change in bad:
                self.assertTrue(list(check({**good, **change})), {**good, **change})

    def test_mistakes_are_found_on_the_street(self):
        import verifica_lectii
        check = verifica_lectii.PRACTICE["strada"]
        car = {"mec": "strada", "say": "Hai!", "vine": "iar", "cum": "trece", "masina": "🚗", "spre": "🏡"}
        hand = {"mec": "strada", "say": "Hai!", "mana": True, "numai": True, "spre": "🌳"}
        for good, bad in ((car, [{"vine": "sus"}, {"cum": "repede"}, {"masina": "🚂"}, {"spre": "acasă"}, {"semafor": "verde"}, {"semafor": "galben"},
                                 {"capcana": "gheata"}, {"singur": True}, {"ajutor": False}]),
                          (hand, [{"mana": False}, {"semafor": "rosu"}, {"vine": "stanga"}, {"capcana": "minge"}, {"cum": "trece"}])):
            self.assertEqual(list(check(good)), [], good)
            for change in bad:
                self.assertTrue(list(check({**good, **change})), {**good, **change})

    def test_every_line_of_the_street_exists_and_is_used(self):
        script = (lectii.ASSETS / "js" / "mecanici.js").read_text(encoding="utf-8")
        code = script.split('  add("strada"')[1].split('  add("')[0]
        shared = {k for lines in lectii.read(lectii.ASSETS / "jocuri-replici.json").values() for k in lines if k.startswith("strada-")}
        made = {f"strada-{side}-{what}" for side in ("stanga", "dreapta") for what in ("liber", "vine")}
        made |= {f"strada-{x}" for trap in ("minge", "telefon", "casti", "parcata") for x in (f"nu-{trap}", f"{trap}-gata")}
        made |= {"strada-nu-rosu", "strada-nu-clipeste"}
        self.assertEqual(made - shared, set())
        self.assertEqual({k for k in shared - made if f'"{k}"' not in code}, set(), "replici nefolosite")
        said = set(re.findall(r'(?:tell|good|oops|textOf|say)\([^;{}]*', code))
        self.assertEqual({k for x in said for k in re.findall(r'"(strada-[a-z-]*[a-z])"', x)} - shared, set())

    def test_the_street_is_never_crossed_alone(self):
        """Mesajul de bază: cu un adult, cu privit și la verde."""
        shared = lectii.read(lectii.ASSETS / "jocuri-replici.json")
        self.assertIn("de mână", shared["vesel"]["strada-trecem"])
        self.assertIn("tot ne uităm", shared["vesel"]["strada-verde"])
        for lesson in ("strada-mana", "semafor", "trecere", "capcane-strada"):
            text = str(LESSONS[lesson])
            self.assertRegex(text, r"de mână|adult", lesson)
            self.assertIn("strada", [s["mec"] for s in LESSONS[lesson]["practica"]])

    def test_mistakes_are_found_in_pairs_scales_and_the_mouth(self):
        import verifica_lectii as v
        pairs = [["@semntrecere", "Pe aici trecem", "triunghi alb"], ["@semncopii", "Copii prin apropiere", "doi copii"]]
        scale = {"mec": "cantar", "greu": ["🍉", "pepenele"], "usor": ["_🍓", "căpșuna"]}
        mouth = {"mec": "urma", "drum": "coltunu", "cine": "@periuta"}
        for check, good, bad in ((v.BORROWED["perechi"], {"intelesuri": pairs}, [{"intelesuri": pairs[:1]}, {"intelesuri": [pairs[0], pairs[0]]}, {"intelesuri": [pairs[0], ["@semncopii", "", "doi copii"]]},
                                                                                {"intelesuri": [pairs[0], ["@semncopii", "Copii", "doi copii"]]}]),
                                 (v.PRACTICE["cantar"], scale, [{"greu": ["🍉"]}, {"usor": scale["greu"]}, {"usor": []}]),
                                 (v.PRACTICE["urma"], mouth, [{"spre": "🍓"}, {"cine": None}, {"drum": "coltcinci"}])):
            self.assertEqual(list(check(good)), [], good)
            for change in bad:
                self.assertTrue(list(check({**good, **change})), {**good, **change})

    def test_mistakes_are_found_in_roads_letters_to_gather_plans_and_budgets(self):
        import verifica_lectii
        road = {"mec": "urma", "drum": "spirala", "cine": "🐌", "spre": "🍓"}
        gather = {"mec": "labirint", "cum": "pasi", "cine": "pufi", "harta": ["S.l", "#.#", "i.T"], "aduna": "LI", "semne": {"T": "⭐"}}
        plan = {"mec": "labirint", "cum": "comenzi", "locuri": 5, "harta": ["#.T", "#.#", "#S#"], "semne": {"T": "⭐"}, "plan": ["inainte", "inainte", "stanga"]}
        shop = {"mec": "piata", "buget": 10, "cate": 2, "marfa": [["🥕", 3, "morcovi"], ["🍋", 4, "lămâi"], ["🍐", 6, "pere"]]}
        for good, bad in ((road, [{"drum": "luna"}, {"semn": "A"}, {"cine": None}, {"ajutor": "punct"}]),
                          ({"mec": "urma", "semn": "A", "ajutor": "memorie"}, [{"ajutor": "deloc"}]),
                          ({"mec": "ceas", "ceasuri": ["2:00", "12:10"]}, [{"ceasuri": ["2:00"]}, {"ceasuri": ["2:00", "2:00"]}, {"ceasuri": ["2:00", "14:00"]}]),
                          ({"mec": "scena", "scena": "curte", "loc": "in-cos", "cine": "mia"}, [{"cine": "ion"}, {"scena": "copil", "loc": "cap"}]),
                          (gather, [{"aduna": "LO"}, {"aduna": "LL"}, {"aduna": None}, {"cine": "masina"}, {"harta": ["S.l", "#.#", "i#T"]}, {"harta": ["STl", "#.#", "i.#"]}]),
                          ({**plan, "decor": "mare"}, [{"decor": "luna"}, {"decor": "mare", "cum": "pasi"}]),
                          (plan, [{"plan": ["inainte", "inainte", "dreapta", "inainte"]}, {"plan": ["sari"]}, {"plan": []}, {"plan": ["inainte"] * 6}, {"cum": "intoarceri"}]),
                          (shop, [{"buget": 11}, {"cate": 3}, {"marfa": [["🥕", 3], ["🍋", 4], ["🍐", 6]]},
                                  {"marfa": [["🥕", 4, "morcovi"], ["🍋", 4, "lămâi"], ["🍐", 6, "pere"]]}])):
            check = verifica_lectii.PRACTICE[good["mec"]]
            self.assertEqual(list(check(good)), [], good)
            for change in bad:
                changed = {k: x for k, x in {**good, **change}.items() if x is not None}
                self.assertTrue(list(check(changed)), changed)

    def test_mistakes_are_found_in_real_sounds(self):
        import sunete
        import verifica_lectii
        rain = {"mec": "asculta", "sunet": "ploaie", "variante": ["🌧️ ploaia", "🥁 toba"], "gata": "Da, e ploaia!"}
        word = {"mec": "asculta", "en": "ship", "variante": ["ship", "chip"]}
        for good, bad in ((rain, [{"sunet": "vulcan"}, {"variante": ["🥁 toba", "🌧️ ploaia"]}, {"variante": ["🌧️ ploaia"]}, {"variante": ["🌧️ ploaia", "toba"]},
                                  {"variante": ["🌧️ ploaia", "🚂 trenul"]}, {"en": "rain"}, {"gata": None}, {"gata": "Da"}]),
                          (word, [{"variante": ["chip", "ship"]}, {"variante": ["ship", "ship"]}, {"en": None}])):
            self.assertEqual(list(verifica_lectii.check_listening(good)), [], good)
            for change in bad:
                changed = {k: x for k, x in {**good, **change}.items() if x is not None}
                self.assertTrue(list(verifica_lectii.check_listening(changed)), changed)
        self.assertEqual(set(verifica_lectii.SOUND_ICONS), set(sunete.SOUNDS))
        known = lectii.read(sunete.FOLDER / "manifest.json")[sunete.KEY]
        view = lectii.read(lectii.VIEWS_DIR / "romana-3-4.json")["sunete"][lectii.VOICE]
        for name in lectii.sound_names(LESSONS["sunete-casa"]):
            data = (sunete.FOLDER / sunete.KEY / f"{name}.mp3").read_bytes()
            self.assertEqual(known[f"{name}.mp3"], hashlib.sha1(data).hexdigest(), "rulează python3 scripts/sunete.py")
            self.assertEqual(view[f"{name}.mp3"], known[f"{name}.mp3"][:10], "rulează python3 scripts/lectii.py")

    def test_real_sounds_are_equally_loud(self):
        import sunete
        for name in sunete.SOUNDS:
            sound = sunete.render(name)
            self.assertAlmostEqual(sunete.loudness(sound), sunete.LOUD, delta=1.2, msg=name)
            self.assertLessEqual(max(map(abs, sound)), sunete.PEAK, name)

    def test_words_sorted_by_sound_were_taught_and_have_a_voice(self):
        import verifica_lectii
        lesson = LESSONS["en-sunete"]
        view = lectii.read(lectii.VIEWS_DIR / "engleza-7-8.json")["engleza"][lectii.VOICE]
        for word in lectii.sorted_words(lesson):
            self.assertIn(f"en-{word}.mp3", view)
        groups = [{**lesson["sort"]["groups"][0], "items": ["🐟 fish", "🐚 shell"]}, lesson["sort"]["groups"][1]]
        self.assertTrue(verifica_lectii.check({**lesson, "sort": {**lesson["sort"], "groups": groups}}, verifica_lectii.icon_codes()))

    def test_an_english_sentence_is_written_with_a_capital(self):
        import verifica_lectii
        lesson = LESSONS["en-prezint"]
        icons = verifica_lectii.icon_codes()
        self.assertEqual(verifica_lectii.check(lesson, icons), [])
        for wrong in ({"scris": "how are you?"}, {"scris": "Who are you?"}, {"nota": "fără punct"}, {"grup": "sh"}):
            self.assertTrue(verifica_lectii.check({**lesson, "words": [{**lesson["words"][0], **wrong}, *lesson["words"][1:]]}, icons), wrong)

    def test_the_drawn_notes_are_the_ones_checked(self):
        import verifica_lectii
        script = (lectii.ASSETS / "js" / "mecanici.js").read_text(encoding="utf-8")
        drawn = {int(x) for x in re.findall(r"(\d+): \[\"#", script.split("var NOTES = {")[1].split("};")[0])}
        self.assertEqual(drawn, verifica_lectii.LEI)
        for good in ("@bani 5 1", "@degete 10", "@degete 7 ascunse", "@ceas 3:30"):
            self.assertTrue(verifica_lectii.made(good))
        for bad in ("@bani 2", "@bani 5 1 1 1 1", "@degete 11", "@bani "):
            self.assertFalse(verifica_lectii.made(bad))


class Versions(unittest.TestCase):
    def test_index_knows_the_version_written_in_each_file(self):
        import shutil
        with tempfile.TemporaryDirectory() as folder:
            assets = Path(folder) / "assets"
            for name in ("lectii", "jocuri", "audio/manifeste"):
                shutil.copytree(lectii.ASSETS / name, assets / name)
            lectii.write_versions(assets)
            for index in ("lectii/index.json", "jocuri/index.json"):
                versions = lectii.read(assets / index)["versiuni"]
                for path in [*(assets / "lectii").glob("*-?-?.json"), assets / "lectii/comune.json", assets / "jocuri/silabe.json"]:
                    self.assertEqual(versions[path.relative_to(Path(folder)).as_posix()], lectii.read(path)["versiune"])
                self.assertIn("assets/audio/manifeste/comune.json", versions)

    def test_only_a_rebuilt_lesson_is_offered_again(self):
        self.assertEqual([x["id"] for x in INDEX["lectii"] if x.get("refacuta")], ["silabe"])


class Voice(unittest.TestCase):
    def setUp(self):
        self.items = stories.lesson_items()

    def test_each_clip_has_one_text(self):
        names = [name for name, _ in self.items]
        self.assertEqual(len(names), len(set(names)))

    def test_names_do_not_differ_only_by_diacritics_or_case(self):
        names = [name for name, _ in self.items]
        self.assertTrue(all(re.fullmatch(r"[a-z0-9-]+\.mp3", name) for name in names), [n for n in names if not re.fullmatch(r"[a-z0-9-]+\.mp3", n)][:5])

    def test_isolated_syllables_skip_the_batches(self):
        for name, segments in self.items:
            if name.startswith(("sil-", "cuv-", "vagon-")):
                self.assertTrue(loturi.risky(name, segments[0].text), name)
        self.assertFalse(loturi.risky("silabe-doua-01.mp3", "Bat din labe și spun."))

    def test_rare_syllables_are_separate_segments_so_their_start_is_known(self):
        items = dict(self.items)
        words = {}
        for data in FILES:
            words.update(data.get("cuvinte", {}))
        checked = 0
        for word, entry in words.items():
            if entry.get("rar"):
                self.assertEqual(len(items[entry["rar"][0] + ".mp3"]), len(entry["silabe"]), word)
                checked += 1
        self.assertGreater(checked, 20)

    def test_views_split_the_manifest_without_losing_a_clip(self):
        everything = {f"{name}.mp3" for mine, _ in lectii.views().values() for name in mine}
        self.assertEqual({name for name, _ in self.items} - everything, set())

    def test_clap_moves_to_the_measured_sound(self):
        manifest = {"feminin": {"cuv-cal.mp3": "1234567890abcdef"}, "timing": {"feminin": {"cuv-cal.mp3": [[0.6, 1.2]]}}}
        seen = lectii.view(["cuv-cal"], manifest, {"cuv-cal.mp3": ["1234567890", [0.15]]})
        self.assertEqual(seen["timing"]["feminin"], {"cuv-cal.mp3": [[0.75, 1.2]]})
        stale = lectii.view(["cuv-cal"], manifest, {"cuv-cal.mp3": ["alta", [0.15]]})
        self.assertEqual(stale["timing"]["feminin"], {"cuv-cal.mp3": [[0.6, 1.2]]})

    def test_every_clap_clip_has_its_onset_measured(self):
        onsets = lectii.read(lectii.ASSETS / "audio/invata/debut.json")
        manifest = lectii.read(lectii.ASSETS / "audio/invata/manifest.json")
        for name, times in manifest["timing"]["feminin"].items():
            if lectii.on_clap(name, times):
                self.assertEqual(onsets[name][0], manifest["feminin"][name][:10], name)

    def test_view_keeps_versions_and_syllable_times(self):
        manifest = {"feminin": {"a.mp3": "1234567890abcdef", "b.mp3": "ffff"}, "timing": {"feminin": {"a.mp3": [0.1, 0.7]}}}
        seen = lectii.view(["a", "c"], manifest)
        self.assertEqual(json.loads(json.dumps(seen))["feminin"], {"a.mp3": "1234567890"})
        self.assertEqual(seen["timing"]["feminin"], {"a.mp3": [0.1, 0.7]})


class Site(unittest.TestCase):
    def test_method_page_is_in_the_sitemap(self):
        import seo
        with tempfile.TemporaryDirectory() as folder:
            seo.write_sitemap(Path(folder), [], {}, "https://iamlio.ro")
            text = (Path(folder) / "sitemap.xml").read_text(encoding="utf-8")
        for name in seo.METHOD_PAGES:
            self.assertIn(f"https://iamlio.ro/metoda/{name}/", text)
            self.assertTrue((ROOT / "public" / "metoda" / name / "index.html").exists())


if __name__ == "__main__":
    unittest.main()
