"""Jocurile pe niveluri (public/assets/jocuri/<joc>.json): conținutul, replicile și verificarea lor (scripts/verifica_jocuri.py)."""

import copy
import json
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import lectii  # noqa: E402
import verifica_jocuri as v  # noqa: E402

JS = ROOT / "public" / "assets" / "js"
FILES = {p.stem: lectii.read(p) for p in lectii.game_files()}
SHARED = {k: t for lines in lectii.read(lectii.ASSETS / "jocuri-replici.json").values() for k, t in lines.items()}


class Content(unittest.TestCase):
    def test_every_game_follows_the_rules(self):
        self.assertEqual(v.problems(), [])

    def test_old_games_keep_their_ids_and_only_they_are_old(self):
        self.assertEqual({name for name, f in FILES.items() if f["jocuri"][0].get("vechi")}, v.OLD)
        self.assertEqual(v.OLD, {"hraneste", "animale", "forme", "litere", "numara", "perechi", "cuvinte", "socoteste", "urmeaza"})

    def test_the_menu_has_every_game_once(self):
        tiles = lectii.read(lectii.GAMES_DIR / "index.json")["jocuri"]
        self.assertEqual(len({t["id"] for t in tiles}), len(tiles))
        self.assertLessEqual(set(FILES), {t["id"] for t in tiles})
        for tile in tiles:
            self.assertEqual(tile["niveluri"], 3, tile["id"])
            self.assertTrue((lectii.GAMES_DIR / f"{tile['fisier']}.json").exists(), tile["id"])
            self.assertEqual(bool(tile.get("tehnica")), tile["fisier"] == "silabe", tile["id"])

    def test_every_kind_of_round_on_the_page_is_checked(self):
        kinds = lambda name: set(re.findall(r'^  add\("([a-z]+)"', (JS / name).read_text(encoding="utf-8"), re.M))  # noqa: E731
        self.assertEqual(kinds("runde.js"), set(v.KINDS))
        self.assertEqual(kinds("mecanici.js"), set(v.PRACTICE))

    def test_the_word_biscuite_is_never_said(self):
        self.assertNotIn("biscuite", " ".join([*SHARED.values(), *(t for t, _ in lectii.voice_lines().values())]))


class Voices(unittest.TestCase):
    def test_names_follow_the_place_of_the_round_and_keys_stay_keys(self):
        lines = lectii.game_lines({"replici": {"comuna": "Hai!"}, "jocuri": [{"id": "proba", "title": "Ce urmează?", "niveluri": [
            {"runde": [{"mec": "ritm", "say": "comuna"}]},
            {"runde": [{"cate": 1, "din": [{"mec": "ritm", "say": "Una!"}, {"mec": "ritm", "say": "Două!", "gata": "Da!"}]}, {"mec": "hraneste", "say": "Trei!", "din": ["a"], "apoi": "Și?"}]}]}]})
        self.assertEqual({k: x["text"] for k, x in lines.items()}, {"comuna": "Hai!", "nume-proba": "Ce urmează?", "proba-n2-1": "Una!",
                         "proba-n2-2": "Două!", "proba-n2-2-d": "Da!", "proba-n2-3": "Trei!", "proba-n2-3-a": "Și?"})

    def test_the_page_names_the_lines_the_same_way(self):
        code = (JS / "jocuri.js").read_text(encoding="utf-8")
        page = json.loads("{" + re.search(r"var SPOKEN = \{(.*?)\};", code)[1].replace("say:", '"say":').replace("apoi:", '"apoi":').replace("gata:", '"gata":') + "}")
        self.assertEqual(page, lectii.SPOKEN)
        self.assertIn('game.id + "-n" + (n + 1) + "-" + (i + 1) + SPOKEN[field]', code)

    def test_every_new_line_gets_a_voice_and_a_place_in_the_manifest_of_its_game(self):
        voiced, views = lectii.voice_lines(), lectii.views()
        for name, content in FILES.items():
            own = set(lectii.game_lines(content))
            self.assertLessEqual(own, set(voiced), name)
            self.assertEqual(set(views[f"joc-{name}"][0]), own, name)
            self.assertFalse(own & set(SHARED), name)


class Mistakes(unittest.TestCase):
    """Verificarea chiar găsește greșelile de care ne temem."""

    def found(self, name, change):
        content = copy.deepcopy(FILES[name])
        change(content, content["jocuri"][0])
        return " / ".join(v.check(content, name, v.icon_codes(), SHARED))

    def first(self, game, level):
        return lectii.rounds_of(game["niveluri"][level - 1])[0]

    def test_mistakes_in_the_shape_of_a_game(self):
        for name, change, message in (
                ("toba", lambda c, g: g["niveluri"].pop(), "2 niveluri"),
                ("toba", lambda c, g: g["niveluri"][0]["runde"].pop(), "exact 5 runde"),
                ("toba", lambda c, g: g.update(vechi=True), "`vechi`"),
                ("animale", lambda c, g: g.pop("vechi"), "`vechi`"),
                ("toba", lambda c, g: g.update(id="toba-1"), "nu se termină cu"),
                ("toba", lambda c, g: g.update(scene="luna"), "scena"),
                ("toba", lambda c, g: self.first(g, 1).update(mec="toba"), "necunoscut"),
                ("toba", lambda c, g: self.first(g, 1).update(ritm="TXT"), "ritmul"),
                ("toba", lambda c, g: self.first(g, 1).update(say="bate-toba"), "nu există"),
                ("toba", lambda c, g: self.first(g, 1).update(say="Bate"), "se termină cu punct"),
                ("toba", lambda c, g: self.first(g, 1).update(pic="🪗"), "fără iconiță 3D"),
                ("animale", lambda c, g: c.update(replici={"numara": "Hai!"}), "alt nume"),
                ("numara", lambda c, g: lectii.rounds_of(g["niveluri"][1])[1].update(self.first(g, 2)), "la fel ca")):
            with self.subTest(message=message):
                self.assertIn(message, self.found(name, change))

    def test_mistakes_in_the_answers(self):
        for name, level, change, message in (
                ("hraneste", 1, {"vrea": ["pizza"]}, "nu sunt în `lucruri`"),
                ("hraneste", 1, {"vrea": ["banana"]}, "nu spune ce vrea"),
                ("hraneste", 3, {"vrea": ["mar", "rosie"]}, "seamănă"),
                ("hraneste", 3, {"apoi": None}, "`apoi`"),
                ("animale", 3, {"rele": ["albina", "vaca", "pisica"]}, "și printre cele greșite"),
                ("animale", 2, {"rele": ["caine", "urs", "vaca"]}, "nu ajung variante"),
                ("litere", 2, {"buna": "P"}, "nu începe cu P"),
                ("litere", 3, {"buna": "T", "rele": ["N", "M", "R"]}, "nu se termină cu T"),
                ("burta-turta", 2, {"lipsa": "bomboană"}, "un singur „_”"),
                ("burta-turta", 2, {"lipsa": "fugi_", "buna": "t"}, "spune chiar cuvântul"),
                ("forme", 1, {"piese": ["rosu", "cerc"]}, "arată la fel"),
                ("numara", 2, {"cate": 11}, "`cate` e între"),
                ("numara", 2, {"printre": ["capsuna", 2]}, "seamănă cu ce se numără"),
                ("perechi", 3, {"din": ["leu", "elefant", "luna"]}, "nu sunt în"),
                ("cuvinte", 3, {"inPlus": ["C"]}, "nu sunt în cuvânt"),
                ("cuvinte", 1, {"cuvant": "LUP"}, "nu spune cuvântul"),
                ("socoteste", 1, {"calcul": "3 - 4"}, "rezultatul e între"),
                ("curatenie", 1, {"cutii": [{"semn": "minge", "ce": ["minge", "mar"]}, {"semn": "camion", "ce": ["camion"]}]}, "nu sunt în `lucruri`"),
                ("curatenie", 2, {"cutii": [{"semn": "minge", "ce": ["minge", "baschet"]}, {"culoare": "rosu", "ce": ["masina-rosie", "cub-rosu"]}]}, "ori cu `semn`, ori cu `culoare`"),
                ("curatenie", 3, {"cutii": [{"culoare": "rosu", "ce": ["bila-rosie", "bila-albastra"]}, {"culoare": "albastru", "ce": ["masina-rosie", "masina-albastra"]}]}, "de altă culoare"),
                ("curatenie", 3, {"apoi": None}, "merge împreună cu `apoi`"),
                ("curatenie", 3, {"altfel": [{"culoare": "rosu", "ce": ["bila-rosie", "masina-rosie"]}, {"culoare": "albastru", "ce": ["bila-albastra", "masina-albastra"]}]}, "a doua regulă trebuie să fie alta"),
                ("umbre", 1, {"umbra": "stanga"}, "`umbra` e sus sau jos"),
                ("puzzle", 1, {"poza": "stories/lio-si-luna/images/coperta.webp"}, "nu există"),
                ("puzzle", 2, {"randuri": 4}, "2, 3, 4, 6 sau 9 piese"),
                ("ureche", 2, {"legate": [["floare", "caine"], ["ou", "bou"]]}, "nu se potrivesc (rima)"),
                ("ureche", 3, {"legate": [["mar", "soare"], ["banana", "balon"]]}, "nu se potrivesc (sunet)"),
                ("ureche", 3, {"legate": [["mar", "masina"], ["melc", "morcov"]]}, "și între ele"),
                ("salturi", 1, {"pana": 11}, "sărituri egale"),
                ("salturi", 1, {"pas": 1, "pana": 6}, "peste cel puțin o piatră"),
                ("salturi", 3, {"lipsa": 7}, "unul dintre numerele șirului"),
                ("trenul-frazei", 1, {"fraza": "mia bea lapte."}, "începe cu literă mare"),
                ("trenul-frazei", 1, {"gata": "Bravo!"}, "să spună chiar propoziția"),
                ("trenul-frazei", 1, {"altele": ["Mia bea ceai."]}, "aceleași cuvinte"),
                ("trenul-frazei", 3, {"finaluri": [".", "!"]}, "semnul propoziției"),
                ("urmeaza", 1, {"model": "ABCABA"}, "nu are un singur răspuns"),
                ("urmeaza", 2, {"buna": "11", "rele": ["10", "12"]}, "urmează 10, nu 11")):
            with self.subTest(message=message):
                def edit(content, game):
                    r = self.first(game, level)
                    r.update({k: x for k, x in change.items() if x is not None})
                    for k, x in change.items():
                        if x is None:
                            r.pop(k)
                self.assertIn(message, self.found(name, edit))

    def test_the_first_sound_is_heard_not_read(self):
        for word, sound in (("casă", "k"), ("cheie", "k"), ("ceas", "ce"), ("cireașă", "ce"), ("ghiozdan", "g"), ("girafă", "ge"), ("șarpe", "ș")):
            self.assertEqual(v.first_sound(word), sound, word)

    def test_shadows_that_look_the_same_are_refused(self):
        words = {"lucruri": {"urs": ["🐻", "ursul"], "panda": ["🐼", "ursul panda"], "vulpe": ["🦊", "vulpea"], "lup": ["🐺", "lupul"]}}
        self.assertEqual(list(v.same_shadow(["urs", "panda", "vulpe"], words)), ["umbrele seamănă prea mult: urs și panda"])
        self.assertEqual(list(v.same_shadow(["vulpe", "lup"], words)), [])

    def test_two_rules_at_once_are_solved(self):
        for row, answer in ((["A1", "B2", "C3", "D4"], "E5"), (["1", "10", "2", "20", "3"], "30"), (["10", "1", "20", "2", "30"], "3"),
                            ([f"@forma {s} {c}" for s, c in zip(["cerc", "patrat"] * 3, ["rosu", "rosu", "mov", "mov", "rosu", "rosu"])], "@forma cerc mov"),
                            (["1", "2", "4", "5"], None)):
            self.assertEqual(v.following(row), answer)


if __name__ == "__main__":
    unittest.main()
