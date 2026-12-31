"""Teste pentru scripts/stories.py și scripts/voce.py. Rulare: python3 -m unittest discover -s tests"""

import asyncio
import copy
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import canon  # noqa: E402
import consum  # noqa: E402
import imagini  # noqa: E402
import pregatire  # noqa: E402
import stories  # noqa: E402
import voce  # noqa: E402

DEMO = ROOT / "public" / "stories" / "lio-si-steluta-cazatoare"


def demo_data():
    return json.loads((DEMO / "story.json").read_text(encoding="utf-8"))


class StoryCase(unittest.TestCase):
    """Copiază povestea demonstrativă într-un folder temporar, ca s-o putem strica în siguranță."""

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.folder = self.tmp / "poveste-test"
        shutil.copytree(DEMO, self.folder, ignore=shutil.ignore_patterns("audio"))
        self.data = demo_data()
        self.data["id"] = "poveste-test"

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def errors(self, data=None):
        return stories.validate_story(self.folder, data or self.data)[0]

    def assertError(self, fragment, data=None):
        errors = self.errors(data)
        self.assertTrue(any(fragment in e for e in errors), f"lipsește eroarea „{fragment}” în {errors}")


class FreeImagesBudgetTests(unittest.TestCase):
    def test_free_images_do_not_use_up_the_monthly_limit(self):
        import tempfile
        from datetime import date
        from unittest import mock

        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "buget.json"
            month = date.today().strftime("%Y-%m")
            path.write_text(json.dumps({month: {"imagini": 205, "lei": 0, "furnizori": {"cloudflare": 205}}}))
            with mock.patch.dict("os.environ", {"MAX_IMAGES_MONTH": "200"}):
                budget = imagini.Budget(path)
                self.assertTrue(budget.allows(), "205 imagini gratuite nu opresc generarea")
                budget.by_provider["openai"] = 200
                budget.used_images += 200
                self.assertFalse(budget.allows(), "200 de imagini cu plată ating limita")


class PausedImagesTests(StoryCase):
    def test_a_story_with_paused_images_asks_for_no_new_images(self):
        (self.folder / "images" / "pagina-02.webp").unlink()
        self.data["pages"][1]["image"] = "images/pagina-02.webp"
        self.assertEqual(len(imagini.missing(self.folder, self.data)), 1)
        self.data["imaginiInPauza"] = True
        self.assertEqual(imagini.missing(self.folder, self.data), [], "nu se consumă cota pe o poveste pusă pe pauză")


class ValidationTests(StoryCase):
    def test_demo_story_is_valid(self):
        self.assertEqual(self.errors(), [])

    def test_an_image_used_twice_is_optimized_once_and_both_paths_follow(self):
        from PIL import Image

        Image.new("RGB", (64, 64), "red").save(self.folder / "images" / "dublu.png")
        self.assertEqual(stories.optimize_image(self.folder, "images/dublu.png"), "images/dublu.webp")
        self.assertEqual(stories.optimize_image(self.folder, "images/dublu.png"), "images/dublu.webp",
                         "a doua folosire (de ex. într-o întrebare) primește și ea calea .webp")

    def test_a_story_waiting_for_images_is_not_a_failure(self):
        # fără e-mail de eșec cât timp povestea doar așteaptă imaginile din cota zilei următoare
        (self.folder / "images" / "pagina-02.webp").unlink()
        self.data["pages"][1]["image"] = "images/pagina-02.webp"
        self.assertTrue(stories.only_missing_images(self.errors()))
        self.data["title"] = "DE COMPLETAT"
        self.assertFalse(stories.only_missing_images(self.errors()), "o greșeală adevărată rămâne eșec")
        self.assertFalse(stories.only_missing_images([]))

    def test_categories_must_be_known(self):
        self.data["categories"] = ["dinozauri"]
        self.assertError("categories")
        self.data["categories"] = ["aventuri", "animale", "amuzante", "invatam"]
        self.assertError("categories")
        del self.data["categories"]
        self.assertError("lipsește câmpul obligatoriu 'categories'")

    def test_index_lists_categories_for_the_library(self):
        entry = stories.index_entry(DEMO, demo_data())
        self.assertEqual(entry["categories"], demo_data()["categories"])

    def test_learning_is_required(self):
        del self.data["learning"]
        self.assertError("learning")

    def test_age_must_be_known(self):
        self.data["age"] = "2-9"
        self.assertError("age")

    def test_too_short_story_is_rejected(self):
        self.data["pages"] = self.data["pages"][:4]
        self.assertError("pagini")
        self.assertError("durata estimată")

    def test_page_word_limits(self):
        self.data["pages"][0]["text"] = "Prea scurt."
        self.data["pages"][0].pop("narration")
        self.assertError("pagina 1: are 2 cuvinte")

    def test_cedilla_is_rejected(self):
        self.data["moral"] = "Prietenia e frumoasă şi bună."
        self.assertError("sedilă")

    def test_every_page_needs_an_image_prompt(self):
        self.data["pages"][2]["imagePrompt"] = "scurt"
        self.assertError("pagina 3: lipsește imagePrompt")

    def test_image_path_cannot_leave_story_folder(self):
        self.data["pages"][0]["image"] = "images/../../secret.png"
        self.assertError("pagina 1: calea imaginii")

    def test_svg_is_not_accepted(self):
        self.data["cover"]["image"] = "images/coperta.svg"
        self.assertError("copertă: calea imaginii")

    def test_missing_image_file(self):
        self.data["pages"][1]["image"] = "images/nu-exista.webp"
        self.assertError("nu există")

    def test_known_character_needs_source(self):
        self.data["characters"].append({
            "name": "Scufița Roșie",
            "description": "a little girl with a bright red hooded cape, brown braids and a wicker basket",
            "knownCharacter": True,
        })
        self.assertError("lipsește source")

    def test_narration_must_match_text(self):
        self.data["pages"][0]["narration"][0]["text"] = "Era o seară furtunoasă."
        self.assertError("narration nu conține exact aceleași cuvinte")

    def test_narration_is_required(self):
        self.data["pages"][4].pop("narration")
        self.assertError("pagina 5: lipsește regia de voce")

    def test_narration_rejects_unknown_mood_and_speaker(self):
        self.data["pages"][0]["narration"][0]["mood"] = "nervos"
        self.data["pages"][0]["narration"][1]["speaker"] = "Necunoscut"
        self.assertError("ton necunoscut")
        self.assertError("nu e în characters")

    def test_character_voice_limits(self):
        self.data["characters"][0]["voice"] = {"type": "robot", "pitch": 99}
        self.assertError("voice.type")
        self.assertError("voice.pitch")

    def test_sensitive_words_warn(self):
        self.data["pages"][0]["narration"] = None
        self.data["pages"][0]["text"] = self.data["pages"][0]["text"] + " Nimeni nu a murit."
        warnings = stories.validate_story(self.folder, self.data)[1]
        self.assertTrue(any("murit" in w for w in warnings))


class QualityTests(StoryCase):
    def test_review_is_required(self):
        del self.data["review"]
        self.assertError("review")

    def test_review_needs_two_humor_moments_with_pages(self):
        self.data["review"]["umor"] = ["ceva amuzant"]
        self.assertError("review.umor")
        self.data["review"]["umor"] = ["pagina 1: a", "pagina 99: b"]
        self.assertError("o pagină indicată nu există")

    def test_review_fields_must_be_written(self):
        self.data["review"]["siguranta"] = "ok"
        self.assertError("review.siguranta")

    def test_style_must_be_iamlio_style(self):
        self.data["illustrationStyle"] = "Watercolor painting"
        self.assertError("illustrationStyle nu e stilul Iamlio")

    def test_every_prompt_contains_the_style(self):
        self.data["pages"][3]["imagePrompt"] = self.data["pages"][3]["imagePrompt"].replace("3D animated", "2D")
        self.assertError("pagina 4: imagePrompt trebuie să conțină illustrationStyle")

    def test_character_description_is_copied_in_prompts(self):
        prompt = self.data["pages"][5]["imagePrompt"]
        self.data["pages"][5]["imagePrompt"] = prompt.replace(self.data["characters"][2]["description"], "a purple owl")
        self.assertError("pagina 6: Ula apare în imagePrompt, dar fără descrierea completă")

    def test_lio_must_look_and_sound_like_lio(self):
        self.data["characters"][0]["description"] = "a big grey lion with a red hat and a long beard, very serious"
        self.data["characters"][0]["voice"] = {"pitch": -20}
        self.assertError("descrierea oficială a lui Lio")
        self.assertError("profilul de voce oficial")

    def test_speakers_need_voice_profiles(self):
        del self.data["characters"][1]["voice"]
        self.assertError("Steluța vorbește, dar nu are profil de voce")

    def test_dialogue_needs_a_speaker(self):
        for item in self.data["pages"][0]["narration"]:
            item.pop("speaker", None)
        self.assertError("pagina 1: are dialog")

    def test_voice_must_not_be_monotone(self):
        for page in self.data["pages"]:
            for item in page["narration"]:
                item["mood"] = "calm"
        self.assertError("tonuri")

    def test_known_character_needs_detailed_description(self):
        self.data["characters"].append({"name": "Scufița Roșie", "description": "a little girl with a red hood and a basket",
                                        "knownCharacter": True, "source": "basm popular"})
        self.assertError("foarte detaliată")

    def test_unfinished_template_is_rejected(self):
        self.data["summary"] = f"{canon.PLACEHOLDER}: rezumat"
        self.assertError("șablonul nu e completat")


class LioAndQuizTests(StoryCase):
    def test_lio_greets_and_says_goodbye_by_category(self):
        intro, outro = stories.lio_texts(self.data)
        self.assertIn(intro, canon.LIO_INTROS["de-culcare"])
        self.assertIn(outro, canon.LIO_OUTROS["de-culcare"])
        self.assertEqual(stories.lio_texts(self.data), (intro, outro), "aceeași poveste are mereu același salut")
        items = dict(stories.narration_items(self.data))
        self.assertEqual(items["coperta.mp3"][0].text, intro)
        self.assertEqual(items["final.mp3"][-1].text, outro)
        self.assertEqual(items["final.mp3"][-1].mood, "somnoros")

    def test_questions_get_audio_with_options_read_aloud(self):
        items = dict(stories.narration_items(self.data))
        self.assertEqual(items["intrebare-2.mp3"][1].text, "Ziua sau Noaptea?")
        self.assertIn("raspuns-1.mp3", items)

    def test_question_rules(self):
        question = self.data["questions"][0]
        question["answer"] = 5
        self.assertError("answer")
        question["answer"] = 0
        question["options"][1].pop("emoji")
        self.assertError("varianta 2: are nevoie de o imagine")
        question["options"] = question["options"][:1]
        self.assertError("2–3 variante")
        self.data["questions"] = [question] * 4
        self.assertError("între 1 și 3 întrebări")

    def test_question_image_must_exist_in_story(self):
        self.data["questions"][0]["options"][0]["image"] = "images/nu-exista.png"
        self.assertError("întrebarea 1, varianta 1")

    def test_lio_lines_include_praise_and_encouragement(self):
        names = [name for name, _ in stories.lio_items()]
        self.assertIn("bravo-01.mp3", names)
        self.assertIn("incearca-01.mp3", names)


class PersonalizedTests(StoryCase):
    def make_personal(self, name="Ana"):
        self.data["personalized"] = {"for": name}
        self.data["approved"] = False
        self.data["id"] = "poveste-test-k7p2qx"
        folder = self.folder.with_name("poveste-test-k7p2qx")
        self.folder.rename(folder)
        self.folder = folder
        self.data["pages"][0]["text"] = self.data["pages"][0]["text"].replace("Lio, puiul", f"{name} și Lio, puiul")
        self.data["pages"][0]["narration"] = None
        self.data["pages"][0].pop("narration")

    def test_valid_personalized_story(self):
        self.make_personal()
        errors = [e for e in self.errors() if "narration" not in e and "regia" not in e]
        self.assertEqual(errors, [])
        intro, outro = stories.lio_texts(self.data)
        self.assertIn("Ana", intro)
        self.assertIn("Ana", outro)

    def test_only_a_first_name_is_allowed(self):
        self.make_personal("Ana Popescu 7")
        self.assertError("doar prenumele copilului")

    def test_link_must_be_secret(self):
        self.make_personal()
        self.data["id"] = "poveste-test"
        self.assertError("cod aleator")

    def test_name_must_appear_in_story(self):
        self.make_personal()
        self.data["personalized"]["for"] = "Maria"
        self.assertError("trebuie să apară în poveste")

    def test_personalized_stories_stay_out_of_the_library(self):
        self.make_personal()
        saved = stories.STORIES_DIR, stories.INDEX_FILE
        stories.STORIES_DIR, stories.INDEX_FILE = self.tmp, self.tmp / "index.json"
        try:
            (self.folder / "story.json").write_text(json.dumps(self.data, ensure_ascii=False), encoding="utf-8")
            stories.cmd_index()
        finally:
            stories.STORIES_DIR, stories.INDEX_FILE = saved
        index = json.loads((self.tmp / "index.json").read_text(encoding="utf-8"))
        self.assertEqual(index["stories"], [])

    def test_unverified_stories_wait_outside_the_library(self):
        self.data["verified"] = False
        saved = stories.STORIES_DIR, stories.INDEX_FILE
        stories.STORIES_DIR, stories.INDEX_FILE = self.tmp, self.tmp / "index.json"
        try:
            (self.folder / "story.json").write_text(json.dumps(self.data, ensure_ascii=False), encoding="utf-8")
            stories.cmd_index()
        finally:
            stories.STORIES_DIR, stories.INDEX_FILE = saved
        self.assertEqual(json.loads((self.tmp / "index.json").read_text(encoding="utf-8"))["stories"], [])
        report = stories.report_text("x", "X", True, [], [], [], [], "acum", verified=False)
        self.assertIn("ÎN VERIFICARE", report)
        self.assertIn('"verified": true', report)
        self.assertEqual(stories.template_story()["verified"], False, "o poveste nouă așteaptă verificarea")
        self.data["verified"] = "da"
        self.assertTrue(stories.structure_errors(self.data))

    def test_story_in_verification_is_not_restored_from_an_older_version(self):
        from unittest import mock

        self.data["verified"] = False
        self.data["pages"][0]["image"] = "images/lipsa.png"  # incompletă: ar intra în calcul versiunea veche
        (self.folder / "story.json").write_text(json.dumps(self.data, ensure_ascii=False), encoding="utf-8")
        with tempfile.TemporaryDirectory() as tmp, \
                mock.patch.object(stories, "STORIES_DIR", self.tmp), \
                mock.patch.object(stories, "BUILD_DIR", Path(tmp) / "site"), \
                mock.patch.object(stories, "previous_published", side_effect=AssertionError("nu se caută versiunea veche")):
            invalid = {f.name for f, d in stories.load_stories() if stories.validate_story(f, d)[0]}
            self.assertIn(self.folder.name, invalid)
            checking = {f.name for f, d in stories.load_stories() if d.get("verified") is False}
            self.assertIn(self.folder.name, checking)

    def test_unapproved_stories_leave_the_public_site(self):
        import hashlib
        from unittest import mock

        with tempfile.TemporaryDirectory() as tmp:
            build = Path(tmp)
            public = build / "stories" / "ana-k7p2qx"
            public.mkdir(parents=True)
            (public / "story.json").write_text("{}", encoding="utf-8")
            with mock.patch.object(stories, "BUILD_DIR", build), mock.patch.dict("os.environ", {"ADMIN_PASSWORD": "secret"}):
                stories.stage_previews([public])
            self.assertFalse(public.exists())
            self.assertTrue((build / "api/data/previzualizare/ana-k7p2qx/story.json").exists())
            config = json.loads((build / "api/data/parola.json").read_text(encoding="utf-8"))
            self.assertNotIn("secret", json.dumps(config))
            self.assertEqual(config["alg"], "pbkdf2-sha256")
            self.assertEqual(config["hash"], hashlib.pbkdf2_hmac("sha256", b"secret", config["salt"].encode(), config["iter"]).hex())
            self.assertGreaterEqual(config["iter"], 100_000, "parola se păstrează cu multe repetări, greu de ghicit")

            other = build / "stories" / "bob-q9w3zz"
            other.mkdir()
            with mock.patch.object(stories, "BUILD_DIR", build), mock.patch.dict("os.environ", {"ADMIN_PASSWORD": "", "PREVIEW_PASSWORD": ""}):
                stories.stage_previews([other])
            self.assertFalse(other.exists(), "fără parolă, povestea neaprobată nu se urcă deloc")
            self.assertFalse((build / "api/data/previzualizare/bob-q9w3zz").exists())

    def output(self, command):
        import contextlib
        import io

        with mock.patch.object(stories, "STORIES_DIR", self.tmp), contextlib.redirect_stdout(io.StringIO()) as out:
            code = command()
        return code, out.getvalue()

    def test_public_repository_refuses_personal_stories_without_naming_them(self):
        self.assertEqual(self.output(stories.cmd_personalizate)[0], 0)
        self.assertNotIn("personalizată", self.output(stories.cmd_validate)[1])
        self.make_personal("Ana")
        whole = json.dumps(self.data, ensure_ascii=False)
        for text in (whole, whole[:-2], whole.replace('{"for": "Ana"}', '"Ana"')):  # și una scrisă greșit
            (self.folder / "story.json").write_text(text, encoding="utf-8")
            code, said = self.output(stories.cmd_personalizate)
            self.assertEqual(code, 1)
            self.assertIn("::error::", said)
            for secret in ("Ana", self.folder.name, "k7p2qx", self.data["title"]):
                self.assertNotIn(secret, said)
        (self.folder / "story.json").write_text(whole, encoding="utf-8")
        self.assertIn("nu face commit cu ea cât timp repository-ul de pe GitHub e public", self.output(stories.cmd_validate)[1])

    def test_new_personalized_story_gets_secret_id(self):
        with tempfile.TemporaryDirectory() as tmp:
            original = stories.STORIES_DIR
            stories.STORIES_DIR = Path(tmp)
            try:
                self.assertEqual(stories.cmd_new("Ana și dragonul", "Ana"), 0)
            finally:
                stories.STORIES_DIR = original
            folder = next(Path(tmp).iterdir())
            self.assertRegex(folder.name, r"^ana-si-dragonul-[a-z0-9]{6}$")
            data = json.loads((folder / "story.json").read_text(encoding="utf-8"))
            self.assertEqual((data["personalized"], data["approved"]), ({"for": "Ana"}, False))


class PublicationDateTests(unittest.TestCase):
    def test_dates_are_recorded_only_when_publishing(self):
        from datetime import date
        from unittest import mock

        with tempfile.TemporaryDirectory() as tmp:
            registry = Path(tmp) / "publicari.json"
            registry.write_text(json.dumps({"veche": "2026-01-02"}), encoding="utf-8")
            today = date.today().isoformat()
            with mock.patch.object(stories, "PUBLICATIONS_FILE", registry), mock.patch.dict("os.environ", {"PUBLICARE": ""}):
                self.assertEqual(stories.publication_dates(["veche", "noua"]), {"veche": "2026-01-02", "noua": today})
            self.assertNotIn("noua", json.loads(registry.read_text(encoding="utf-8")), "fără publicare reală nu se notează")
            with mock.patch.object(stories, "PUBLICATIONS_FILE", registry), mock.patch.dict("os.environ", {"PUBLICARE": "1"}):
                stories.publication_dates(["veche", "noua"])
            self.assertEqual(json.loads(registry.read_text(encoding="utf-8")), {"veche": "2026-01-02", "noua": today})

    def test_library_lists_newest_publications_first(self):
        from unittest import mock

        with tempfile.TemporaryDirectory() as tmp:
            registry = Path(tmp) / "publicari.json"
            registry.write_text(json.dumps({"a": "2026-01-01", "b": "2026-03-01"}), encoding="utf-8")
            entries = [{"id": "a", "created": "2026-05-01", "title": "A"}, {"id": "b", "created": "2026-01-01", "title": "B"}]
            with mock.patch.object(stories, "PUBLICATIONS_FILE", registry):
                stories.write_index(Path(tmp) / "index.json", entries)
            index = json.loads((Path(tmp) / "index.json").read_text(encoding="utf-8"))
            self.assertEqual([(s["id"], s["published"]) for s in index["stories"]], [("b", "2026-03-01"), ("a", "2026-01-01")])


class TemplateTests(unittest.TestCase):
    def test_committed_template_matches_canon(self):
        committed = json.loads((ROOT / "sablon" / "story.json").read_text(encoding="utf-8"))
        self.assertEqual(committed, stories.template_story(), "rulează: python3 scripts/stories.py template")

    def test_demo_story_uses_canon(self):
        data = demo_data()
        self.assertEqual(data["illustrationStyle"], canon.STYLE)
        lio = next(c for c in data["characters"] if c["name"] == "Lio")
        self.assertEqual(lio["description"], canon.LIO_DESCRIPTION)

    def test_new_story_starts_from_template(self):
        with tempfile.TemporaryDirectory() as tmp:
            original = stories.STORIES_DIR
            stories.STORIES_DIR = Path(tmp)
            try:
                self.assertEqual(stories.cmd_new("Aricelul și Luna"), 0)
                data = json.loads((Path(tmp) / "aricelul-si-luna" / "story.json").read_text(encoding="utf-8"))
                self.assertEqual(data["title"], "Aricelul și Luna")
                errors, _ = stories.validate_story(Path(tmp) / "aricelul-si-luna", data)
                self.assertTrue(any("șablonul nu e completat" in e for e in errors))
            finally:
                stories.STORIES_DIR = original


def sloppy_story(folder, data):
    """O poveste scrisă neglijent: tot ce poate repara proiectul e greșit."""
    from PIL import Image

    data = copy.deepcopy(data)
    (folder / "imgs").mkdir(parents=True, exist_ok=True)
    data.update(id="altceva", age="3–7 ani", created="azi", learning="numărăm stelele", illustrationStyle="cartoon")
    for character in data["characters"]:
        character.pop("voice", None)
    data["characters"][0]["description"] = "a lion"
    for number, page in enumerate(data["pages"], start=1):
        page.pop("narration")
        page["text"] = page["text"].replace("ș", "ş").replace("— ", "- ").replace("…", "...")
        page["imagePrompt"] = "Lio in the forest" if number % 2 else ""
        page["image"] = f"imgs/{number}.png"
        Image.new("RGB", (1600, 1100), (20 * number, 90, 140)).save(folder / "imgs" / f"{number}.png")
    data["cover"] = {"image": "cover.jpg", "imagePrompt": ""}
    Image.new("RGB", (1600, 1000), (200, 150, 60)).save(folder / "cover.jpg")
    return data


class AnimationTests(StoryCase):
    """Animația paginii (camera și efectul): aleasă de poveste, completată automat dacă lipsește."""

    def test_demo_story_has_an_animation_on_every_page(self):
        for entry in [self.data["cover"]] + self.data["pages"]:
            self.assertIn(entry["animation"]["camera"], canon.CAMERAS)
            self.assertIn(entry["animation"]["effect"], canon.EFFECTS)

    def test_unknown_camera_or_effect_is_rejected(self):
        self.data["pages"][0]["animation"] = {"camera": "salt-mortal", "effect": "none"}
        self.assertError("animation.camera necunoscută")
        self.data["pages"][0]["animation"] = {"camera": "zoom-in", "effect": "artificii"}
        self.assertError("animation.effect necunoscut")
        self.data["cover"]["animation"] = "zoom"
        self.assertError("copertă: animation trebuie să fie un obiect")

    def test_missing_animation_is_only_a_warning_and_is_filled_from_the_scene(self):
        for entry in [self.data["cover"]] + self.data["pages"]:
            del entry["animation"]
        errors, warnings = stories.validate_story(self.folder, self.data)
        self.assertEqual(errors, [])
        self.assertTrue(any("lipsește animation" in w for w in warnings))
        data, changes = pregatire.prepare(self.folder, self.data)
        self.assertTrue(any("animația paginii" in c for c in changes))
        cameras = [p["animation"]["camera"] for p in data["pages"]]
        self.assertEqual(cameras[:4], list(canon.CAMERA_CYCLE), "camera variază de la o pagină la alta")
        self.assertEqual(data["pages"][0]["animation"]["effect"], "stars", "pagina 1: Lio numără stelele")
        self.assertEqual(stories.validate_story(self.folder, data)[1], [])

    def test_effect_ignores_the_style_and_the_character_descriptions(self):
        # „magical” din stil și „stars” din eșarfa lui Lio nu sunt scena paginii
        characters = [{"name": "Lio", "description": canon.LIO_DESCRIPTION}]
        prompt = f"{canon.STYLE} Characters in this scene: Lio: {canon.LIO_DESCRIPTION}. Action: Lio eats an apple."
        self.assertEqual(pregatire.guess_effect("Lio mănâncă un măr.", prompt, characters), "none")
        self.assertEqual(pregatire.guess_effect("Tata aprinde lumânarea.", prompt, characters), "glow")


class PreparationTests(StoryCase):
    def setUp(self):
        super().setUp()
        shutil.rmtree(self.folder / "images")
        self.data = sloppy_story(self.folder, self.data)

    def test_sloppy_story_is_repaired_until_valid(self):
        self.assertGreater(len(self.errors()), 30)
        data, changes = pregatire.prepare(self.folder, self.data)
        self.assertEqual(stories.validate_story(self.folder, data)[0], [])
        self.assertTrue(any("regia de voce" in c for c in changes))
        self.assertEqual(data["pages"][0]["image"], "images/pagina-01.png")
        self.assertTrue((self.folder / "images" / "coperta.jpg").is_file())
        self.assertFalse((self.folder / "imgs").exists())

    def test_preparation_is_idempotent(self):
        data, _ = pregatire.prepare(self.folder, self.data)
        again, changes = pregatire.prepare(self.folder, copy.deepcopy(data))
        self.assertEqual(changes, [])
        self.assertEqual(again, data)

    def test_narration_punctuation_is_copied_from_text(self):
        text = "Lio a strigat: „Hai la joacă!” Ariciul a zâmbit."
        narration = [{"text": "Lio a strigat", "mood": "vesel"}, {"text": "Hai la joaca", "speaker": "Lio"},
                     {"text": "Ariciul a zambit!"}]
        self.assertTrue(pregatire.Preparer.realign(narration, text))
        self.assertEqual([i["text"] for i in narration], ["Lio a strigat:", "„Hai la joacă!”", "Ariciul a zâmbit."])
        self.assertEqual((narration[0]["mood"], narration[1]["speaker"]), ("vesel", "Lio"))
        self.assertTrue(stories.narration_in_text({"text": text, "narration": narration}))
        self.assertFalse(pregatire.Preparer.realign(narration, text))

    def test_correct_story_is_left_alone(self):
        data, changes = pregatire.prepare(DEMO, demo_data())
        self.assertEqual(changes, [])
        self.assertEqual(data, demo_data())

    def test_missing_categories_are_guessed(self):
        del self.data["categories"]
        self.data["title"] = "Ursulețul care nu putea adormi"
        self.data["tags"] = ["somn", "noapte", "urs"]
        data, changes = pregatire.prepare(self.folder, self.data)
        self.assertEqual(data["categories"][0], "de-culcare")
        self.assertIn("animale", data["categories"])
        self.assertLessEqual(len(data["categories"]), 3)
        self.assertTrue(any("categoriile au fost alese automat" in c for c in changes))

    def test_text_normalization(self):
        self.assertEqual(pregatire.normalize_text('- Bună... a spus "Lio" cu  ş.'), "— Bună… a spus „Lio” cu ș.")

    def test_folder_is_renamed_after_title(self):
        bad = self.tmp / "Ariciul Ţepişor"
        self.folder.rename(bad)
        new = pregatire.rename_folder(bad, self.data)
        self.assertEqual(new.name, pregatire.slugify(self.data["title"]))
        self.assertEqual(self.data["id"], new.name)

    def test_missing_image_is_reported_not_invented(self):
        (self.folder / "imgs" / "3.png").unlink()
        data, _ = pregatire.prepare(self.folder, self.data)
        errors = stories.validate_story(self.folder, data)[0]
        self.assertEqual(errors, ["pagina 3: imaginea images/pagina-03.png nu există"])


class FakeImages:
    def __init__(self, fail_on=None):
        self.calls, self.fail_on = [], fail_on

    def _result(self):
        import base64
        import io
        from types import SimpleNamespace

        from PIL import Image

        buffer = io.BytesIO()
        Image.new("RGB", (1536, 1024), (240, 200, 90)).save(buffer, "PNG")
        return SimpleNamespace(data=[SimpleNamespace(b64_json=base64.b64encode(buffer.getvalue()).decode())])

    def generate(self, **kwargs):
        self.calls.append(("generate", kwargs["prompt"]))
        return self._result()

    def edit(self, **kwargs):
        self.calls.append(("edit", kwargs["prompt"]))
        if self.fail_on and self.fail_on in kwargs["prompt"]:
            raise RuntimeError("refuzat")
        return self._result()


class ImageGenerationTests(StoryCase):
    def setUp(self):
        super().setUp()
        for image in (self.folder / "images").iterdir():
            image.unlink()
        for entry in [self.data["cover"]] + self.data["pages"]:
            entry["image"] = entry["image"].replace(".webp", ".png")
        from types import SimpleNamespace

        self.fake = FakeImages()
        self.client = SimpleNamespace(images=self.fake)

    def test_cover_first_then_pages_from_cover(self):
        changes, errors, made = imagini.generate_missing(self.folder, self.data, client=self.client, budget=50)
        self.assertEqual(errors, [])
        self.assertEqual(made, len(self.data["pages"]) + 1)
        self.assertEqual(self.fake.calls[0][0], "generate")
        self.assertTrue(all(kind == "edit" for kind, _ in self.fake.calls[1:]))
        self.assertTrue(self.fake.calls[1][1].startswith(imagini.CONSISTENCY))
        self.assertEqual(self.errors(), [])

    def test_budget_limits_cost(self):
        _, errors, made = imagini.generate_missing(self.folder, self.data, client=self.client, budget=3)
        self.assertEqual(made, 3)
        self.assertTrue(any("limita" in e for e in errors))

    def test_monthly_budget_is_respected_and_recorded(self):
        from datetime import date
        from unittest import mock

        budget_file = self.tmp / "buget.json"
        month = date.today().strftime("%Y-%m")
        budget_file.write_text(json.dumps({month: 198}), encoding="utf-8")  # formatul vechi
        with mock.patch.dict("os.environ", {"MAX_IMAGES_MONTH": "200"}):
            budget = imagini.Budget(budget_file)
        _, _, made = imagini.generate_missing(self.folder, self.data, client=self.client, budget=budget)
        self.assertEqual(made, 2)
        budget.save()
        self.assertEqual(json.loads(budget_file.read_text(encoding="utf-8"))[month]["imagini"], 200)
        self.assertIn("| " + month + " | 200 |", budget_file.with_suffix(".md").read_text(encoding="utf-8"))

    def test_monthly_money_limit_stops_generation(self):
        from datetime import date
        from types import SimpleNamespace
        from unittest import mock

        budget_file = self.tmp / "buget.json"
        month = date.today().strftime("%Y-%m")
        budget_file.write_text(json.dumps({month: {"imagini": 10, "lei": 9.0}}), encoding="utf-8")
        with mock.patch.dict("os.environ", {"MAX_LEI_MONTH": "10"}):
            budget = imagini.Budget(budget_file)  # media: 0,90 lei pe imagine → încă o imagine
            _, errors, made = imagini.generate_missing(self.folder, self.data, client=self.client, budget=budget)
        self.assertEqual(made, 1)
        self.assertTrue(any("cost" in e for e in errors))
        usage = SimpleNamespace(output_tokens=1_000_000, input_tokens=0,
                                input_tokens_details=SimpleNamespace(text_tokens=0, image_tokens=0))
        with mock.patch.dict("os.environ", {"IMAGE_PRICE_OUT": "40", "USD_LEI": "5"}):
            self.assertAlmostEqual(imagini.cost_lei(SimpleNamespace(usage=usage)), 200.0)

    def test_failed_image_is_reported(self):
        self.fake.fail_on = self.data["pages"][1]["imagePrompt"][-40:]
        _, errors, _ = imagini.generate_missing(self.folder, self.data, client=self.client, budget=50)
        self.assertTrue(errors and errors[0].startswith("pagina 2"))


class CloudflareTests(unittest.TestCase):
    """Generarea gratuită de imagini (Cloudflare Workers AI), cu un server simulat."""

    @staticmethod
    def _image(size=(1024, 1024), fmt="JPEG"):
        import io

        from PIL import Image

        buffer = io.BytesIO()
        Image.new("RGB", size, (90, 140, 200)).save(buffer, fmt)
        return buffer.getvalue()

    def _client(self, kind, payload, model=imagini.CLOUDFLARE_MODEL):
        import io

        sent = []

        class Response(io.BytesIO):
            headers = {"Content-Type": kind}

        def opener(request, timeout):
            sent.append(json.loads(request.data.decode("utf-8")))
            self.assertIn("/ai/run/" + model, request.full_url)
            self.assertEqual(request.get_header("Authorization"), "Bearer jeton")
            return Response(payload)

        return imagini.CloudflareClient("cont", "jeton", model, "arici-zboara", opener=opener), sent

    def test_flux_answer_becomes_a_wide_page_image_for_free(self):
        import base64
        import io

        from PIL import Image

        answer = json.dumps({"success": True, "result": {"image": base64.b64encode(self._image()).decode()}}).encode()
        client, sent = self._client("application/json", answer, model=imagini.CLOUDFLARE_FALLBACK_MODEL)
        result = client.images.edit(prompt=imagini.CONSISTENCY + "A hedgehog " + "x" * 3000, model="m")
        with Image.open(io.BytesIO(base64.b64decode(result.data[0].b64_json))) as image:
            self.assertEqual((image.format, image.size), ("PNG", (1536, 1024)))
        self.assertEqual(imagini.cost_lei(result), 0.0)
        body = sent[0]
        self.assertNotIn("reference image", body["prompt"], "fără referință: textul despre ea nu se trimite")
        self.assertTrue(body["prompt"].startswith("A hedgehog"), "scena e prima: FLUX citește doar începutul")
        self.assertLessEqual(len(body["prompt"]), imagini.CLOUDFLARE_MAX_PROMPT)
        # FLUX.1 schnell primește doar prompt și steps (alți parametri sunt refuzați de Cloudflare)
        self.assertEqual(set(body), {"prompt", "steps"})
        self.assertEqual(body["steps"], 8)

    def test_klein_gets_the_cover_and_lio_as_reference_images(self):
        import io
        from unittest import mock

        sent = []

        class Response(io.BytesIO):
            headers = {"Content-Type": "image/png"}

        def opener(request, timeout):
            sent.append((request.full_url, request.get_header("Content-type"), request.data))
            return Response(self._image((1536, 1024), "PNG"))

        client = imagini.CloudflareClient("cont", "jeton", imagini.CLOUDFLARE_MODEL, "arici", opener=opener)
        with mock.patch.object(imagini, "LIO_REFERENCE", mock.Mock(exists=lambda: True, read_bytes=lambda: self._image((64, 64), "PNG"))):
            client.images.edit(prompt="Lio and a hedgehog sit on a log.", image=[io.BytesIO(self._image((1536, 1024)))])
        url, kind, body = sent[0]
        self.assertIn("/ai/run/" + imagini.CLOUDFLARE_MODEL, url)
        self.assertTrue(kind.startswith("multipart/form-data; boundary="))
        self.assertIn(b'name="input_image_0"', body)
        self.assertIn(b'name="input_image_1"', body, "Lio e în scenă: și imaginea lui de referință")
        self.assertIn(imagini.KLEIN_INTRO.encode(), body)
        self.assertIn(b'name="width"', body)

    def test_klein_draws_each_character_sheet_once_and_sends_only_the_scene_cast(self):
        import io
        import tempfile
        from unittest import mock

        sent = []

        class Response(io.BytesIO):
            headers = {"Content-Type": "image/png"}

        def opener(request, timeout):
            sent.append(request.data)
            return Response(self._image((1024, 1024), "PNG"))

        lio = {"name": "Lio", "description": "a small lion cub with a turquoise scarf"}
        pufi = {"name": "Pufi", "description": "a fluffy cloud with a cute face"}
        daisy = {"name": "Mărgărica", "description": "a little white daisy with a tiny face"}
        client = imagini.CloudflareClient("cont", "jeton", imagini.CLOUDFLARE_MODEL, "nor", opener=opener,
                                          characters=[lio, pufi, daisy])
        with tempfile.TemporaryDirectory() as folder, \
                mock.patch.object(imagini, "LIO_REFERENCE", mock.Mock(exists=lambda: True, read_bytes=lambda: self._image((64, 64), "PNG"))):
            client.reference_dir = Path(folder) / imagini.CHARACTER_DIR
            prompt = f"Characters in this scene: Lio: {lio['description']}; Pufi: {pufi['description']}. Action: Lio waves."
            client.images.edit(prompt=prompt, image=[io.BytesIO(self._image())])
            self.assertEqual(sorted(p.name for p in client.reference_dir.iterdir()), ["lio.png", "pufi.png"],
                             "doar personajele din scenă primesc fișă")
            self.assertIn(b"Character reference sheet", sent[0])
            self.assertIn(b'name="input_image_0"', sent[0], "fișa lui Lio pornește de la imaginea lui oficială")
            self.assertNotIn(b'name="input_image_0"', sent[1], "fișa lui Pufi se desenează doar din descriere")
            page = sent[2]
            self.assertIn(b"image 1 is Lio, image 2 is Pufi", page)
            self.assertIn(b'name="input_image_1"', page)
            self.assertNotIn(b'name="input_image_2"', page, "coperta nu mai e trimisă: doar fișele")
            client.images.generate(prompt=prompt)
            self.assertEqual(len(sent), 4, "fișele existente nu se mai desenează")
        self.assertEqual(imagini.character_slug("Mărgărica"), "margarica")

    def test_klein_falls_back_to_schnell_but_not_on_the_daily_quota(self):
        import io
        from urllib.error import HTTPError

        urls = []

        class Response(io.BytesIO):
            headers = {"Content-Type": "image/png"}

        def failing(message):
            def opener(request, timeout):
                urls.append(request.full_url)
                if "flux-2" in request.full_url:
                    raise HTTPError(request.full_url, 400, "x", {}, io.BytesIO(message.encode()))
                return Response(self._image((1536, 1024), "PNG"))
            return opener

        client = imagini.CloudflareClient("cont", "jeton", imagini.CLOUDFLARE_MODEL, "arici", opener=failing("bad input"))
        client.images.generate(prompt="A hedgehog")
        self.assertIn(imagini.CLOUDFLARE_FALLBACK_MODEL, urls[-1])
        client = imagini.CloudflareClient("cont", "jeton", imagini.CLOUDFLARE_MODEL, "arici",
                                          opener=failing('{"errors":[{"code":4006,"message":"daily free allocation"}]}'))
        with self.assertRaisesRegex(RuntimeError, "4006"):
            client.images.generate(prompt="A hedgehog")

    def test_in_a_story_klein_retries_with_fewer_sheets_and_never_draws_without_them(self):
        import io
        import tempfile
        from urllib.error import HTTPError

        sent = []

        class Response(io.BytesIO):
            headers = {"Content-Type": "image/png"}

        def opener(request, timeout):
            sent.append(request.data.count(b'filename="input_image_'))
            if b"Character reference sheet" not in request.data:
                raise HTTPError(request.full_url, 400, "x", {}, io.BytesIO(b"bad input"))
            return Response(self._image((1024, 1024), "PNG"))

        cast = [{"name": n, "description": f"the {n} character"} for n in ("Ana", "Bob", "Cip")]
        client = imagini.CloudflareClient("cont", "jeton", imagini.CLOUDFLARE_MODEL, "x", opener=opener, characters=cast)
        prompt = "Characters in this scene: " + "; ".join(f"{c['name']}: {c['description']}" for c in cast) + ". Setting: a room."
        with tempfile.TemporaryDirectory() as folder:
            client.reference_dir = Path(folder)
            chain = imagini.ChainClient([client, object()])
            with self.assertRaises(imagini.ImageSkipped):
                chain.images.generate(prompt=prompt)
        self.assertEqual(sent[-2:], [3, 2], "întâi cu toate fișele, apoi cu două")
        self.assertEqual(len(chain.clients), 2, "Cloudflare rămâne pentru imaginile următoare")

    def test_scene_goes_first_and_character_descriptions_last(self):
        characters = [{"name": "Aricel", "description": "a tiny round hedgehog with a teal scarf"},
                      {"name": "Piu", "description": "a small sky-blue songbird"},
                      {"name": "Lio", "description": "a lion cub who is not on this page"}]
        prompt = (f"{canon.STYLE} Characters in this scene: Aricel: a tiny round hedgehog with a teal scarf; "
                  "Piu: a small sky-blue songbird. Setting and action: Aricel jumps off a low stump with leaf wings.")
        result = imagini.scene_first(prompt, characters)
        self.assertTrue(result.startswith("Setting and action: Aricel (a tiny round hedgehog) jumps off a low stump"),
                        "scena e prima, cu ce fel de personaj e lângă nume")
        self.assertNotIn(canon.STYLE, result)
        self.assertIn(imagini.SHORT_STYLE, result)
        self.assertTrue(result.endswith("Characters: Aricel: a tiny round hedgehog with a teal scarf; "
                                        "Piu: a small sky-blue songbird."), result)
        self.assertNotIn("lion cub", result, "doar personajele din scenă")

    def test_models_that_answer_with_an_image_get_the_page_size(self):
        client, sent = self._client("image/png", self._image((1536, 1024), "PNG"), model="@cf/leonardo/lucid-origin")
        client.images.generate(prompt="Cover")
        self.assertEqual((sent[0]["width"], sent[0]["height"]), (1536, 1024))
        client.images.generate(prompt="Page")
        self.assertEqual(sent[0]["seed"], sent[1]["seed"], "aceeași sămânță pentru toată povestea")

    def test_errors_are_reported(self):
        client, _ = self._client("application/json", json.dumps({"success": False, "errors": [{"message": "cota zilnică"}]}).encode(),
                                    model=imagini.CLOUDFLARE_FALLBACK_MODEL)
        with self.assertRaisesRegex(RuntimeError, "cota zilnică"):
            client.images.generate(prompt="Cover")

    def test_free_variant_is_preferred_when_configured(self):
        from unittest import mock

        both = {"CLOUDFLARE_ACCOUNT_ID": "a", "CLOUDFLARE_API_TOKEN": "t", "OPENAI_API_KEY": "k"}
        with mock.patch.dict("os.environ", both):
            self.assertEqual(imagini.provider(), "cloudflare")
            chain = imagini.make_client("poveste")
            self.assertIsInstance(chain.clients[0], imagini.CloudflareClient, "gratuit întâi, OpenAI doar dacă dă eroare")
        with mock.patch.dict("os.environ", {"CLOUDFLARE_ACCOUNT_ID": "", "CLOUDFLARE_API_TOKEN": "", "OPENAI_API_KEY": "k"}):
            self.assertEqual(imagini.provider(), "openai")
        with mock.patch.dict("os.environ", {"CLOUDFLARE_ACCOUNT_ID": "", "CLOUDFLARE_API_TOKEN": "", "OPENAI_API_KEY": ""}):
            self.assertFalse(imagini.enabled())


class StagingSafetyTests(StoryCase):
    """Dintr-o poveste se publică doar story.json, imaginile și sunetele: nimic executabil, nicio legătură simbolică."""

    def test_only_story_files_are_published(self):
        root = self.folder
        (root / "audio").mkdir(exist_ok=True)
        (root / "images" / "evil.php").write_text("<?php echo 1;")
        (root / ".htaccess").write_text("x")
        (root / "notite.txt").write_text("x")
        skipped = stories.story_ignore(root, ["story.json", "images", ".htaccess", "notite.txt", "audio"], root)
        self.assertEqual(sorted(skipped), [".htaccess", "notite.txt"])
        self.assertIn("evil.php", stories.story_ignore(root / "images", ["evil.php", "pagina-01.webp"], root))
        self.assertNotIn("pagina-01.webp", stories.story_ignore(root / "images", ["pagina-01.webp"], root))

    def test_symlinks_are_rejected(self):
        (self.folder / "images" / "legatura.png").symlink_to("/etc/passwd")
        self.assertError("legăturile simbolice nu sunt permise")
        self.assertIn("legatura.png", stories.story_ignore(self.folder / "images", ["legatura.png"], self.folder))

    def test_unknown_files_only_warn(self):
        (self.folder / "notite.txt").write_text("x")
        errors, warnings = stories.validate_story(self.folder, self.data)
        self.assertEqual(errors, [])
        self.assertTrue(any("fișier necunoscut" in w for w in warnings))


class ImageVariantTests(StoryCase):
    """„imageVariant”: altă încercare de desen pentru o imagine care nu se potrivește cu pagina."""

    def test_variant_must_be_a_small_whole_number(self):
        self.data["pages"][2]["imageVariant"] = 2
        self.assertEqual(self.errors(), [])
        for bad in (-1, 100, 1.5, "2", True):
            self.data["pages"][2]["imageVariant"] = bad
            self.assertError("imageVariant trebuie să fie")

    def test_variant_changes_the_seed_only_for_that_image(self):
        self.assertEqual(imagini.variant_seed(1234, 0), 1234)
        self.assertNotEqual(imagini.variant_seed(1234, 1), imagini.variant_seed(1234, 2))

    def test_variant_reaches_the_free_providers_but_not_openai(self):
        seen = []

        class Ours:
            accepts_variant = True
            def __init__(self):
                self.images = self
            def generate(self, **kwargs):
                seen.append(("ours", kwargs.get("variant")))
                raise RuntimeError("pană")

        class OpenAILike:
            def __init__(self):
                self.images = self
            def generate(self, prompt, model=None, size=None, quality=None):  # fără „variant”, ca SDK-ul OpenAI
                seen.append(("openai", None))
                return "imagine"

        chain = imagini.ChainClient([Ours(), OpenAILike()])
        self.assertEqual(chain.images.generate(prompt="p", model="m", variant=3), "imagine")
        self.assertEqual(seen, [("ours", 3), ("openai", None)])


class PollinationsTests(unittest.TestCase):
    """Rezerva gratuită după Cloudflare, cu un server simulat."""

    def _client(self, status, answer):
        import io
        import urllib.error

        sent = []

        def opener(request, timeout):
            sent.append((request, json.loads(request.data.decode("utf-8"))))
            if status != 200:
                raise urllib.error.HTTPError(request.full_url, status, "eroare", {}, io.BytesIO(json.dumps(answer).encode()))
            return io.BytesIO(json.dumps(answer).encode())

        characters = [{"name": "Aricel", "description": "a tiny round hedgehog with a teal scarf"}]
        return imagini.PollinationsClient("sk_cheie", imagini.POLLINATIONS_MODEL, "arici", opener=opener,
                                          characters=characters), sent

    def test_answer_becomes_a_free_page_image_with_the_scene_first(self):
        import base64
        import io

        from PIL import Image

        buffer = io.BytesIO()
        Image.new("RGB", (1024, 1024), (90, 140, 200)).save(buffer, "JPEG")
        client, sent = self._client(200, {"data": [{"b64_json": base64.b64encode(buffer.getvalue()).decode()}]})
        prompt = (f"{canon.STYLE} Characters in this scene: Aricel: a tiny round hedgehog with a teal scarf. "
                  "Setting and action: Aricel jumps.")
        result = client.images.edit(prompt=imagini.CONSISTENCY + prompt, model="m")
        with Image.open(io.BytesIO(base64.b64decode(result.data[0].b64_json))) as image:
            self.assertEqual(image.size, (1536, 1024))
        self.assertEqual(imagini.cost_lei(result), 0.0)
        request, body = sent[0]
        self.assertEqual(request.get_header("Authorization"), "Bearer sk_cheie")
        self.assertTrue(body["prompt"].startswith("Setting and action: Aricel (a tiny round hedgehog) jumps."))
        self.assertEqual((body["model"], body["size"], body["response_format"]),
                         (imagini.POLLINATIONS_MODEL, "1536x1024", "b64_json"))

    def test_a_short_outage_is_retried_but_exhausted_credit_is_not(self):
        import base64
        import io
        import urllib.error
        from unittest import mock

        from PIL import Image

        buffer = io.BytesIO()
        Image.new("RGB", (1024, 1024), (90, 140, 200)).save(buffer, "JPEG")
        good = json.dumps({"data": [{"b64_json": base64.b64encode(buffer.getvalue()).decode()}]}).encode()
        calls = []

        def flaky(request, timeout):
            calls.append(1)
            if len(calls) < 3:
                raise urllib.error.HTTPError(request.full_url, 503, "indisponibil", {},
                                             io.BytesIO(b'{"error":"SERVICE_UNAVAILABLE"}'))
            return io.BytesIO(good)

        client = imagini.PollinationsClient("sk", imagini.POLLINATIONS_MODEL, "arici", opener=flaky)
        with mock.patch.object(imagini, "_sleep") as sleep:
            client.images.generate(prompt="Cover")
        self.assertEqual(len(calls), 3, "două pene trecătoare, apoi imaginea")
        self.assertEqual([c.args[0] for c in sleep.call_args_list], list(imagini.RETRY_WAITS))

        client, _ = self._client(402, {"error": "PAYMENT_REQUIRED"})
        with mock.patch.object(imagini, "_sleep") as sleep:
            with self.assertRaises(RuntimeError):
                client.images.generate(prompt="Cover")
        sleep.assert_not_called()

    def test_exhausted_credit_is_reported(self):
        client, _ = self._client(402, {"error": "PAYMENT_REQUIRED: balance exhausted"})
        with self.assertRaisesRegex(RuntimeError, "Pollinations: .*exhausted"):
            client.images.generate(prompt="Cover")

    def test_comes_before_cloudflare_and_openai(self):
        from unittest import mock

        env = {"GEMINI_API_KEY": "", "CLOUDFLARE_ACCOUNT_ID": "a", "CLOUDFLARE_API_TOKEN": "t",
               "POLLINATIONS_API_KEY": "sk", "OPENAI_API_KEY": "k"}
        with mock.patch.dict("os.environ", env):
            self.assertEqual(imagini.providers(), ["cloudflare", "pollinations", "openai"])


class GeminiAndFallbackTests(unittest.TestCase):
    """Gemini („Nano Banana”) cu imaginea copertei ca referință și trecerea la următoarea variantă la eroare."""

    def _gemini(self, status, answer):
        import io
        import urllib.error

        sent = []

        def opener(request, timeout):
            sent.append((request, json.loads(request.data.decode("utf-8"))))
            if status != 200:
                raise urllib.error.HTTPError(request.full_url, status, "eroare", {}, io.BytesIO(json.dumps(answer).encode()))
            return io.BytesIO(json.dumps(answer).encode())

        return imagini.GeminiClient("cheie", "gemini-2.5-flash-image", opener=opener), sent

    def test_gemini_uses_the_cover_as_reference_and_returns_a_page(self):
        import base64
        import io

        from PIL import Image

        picture = CloudflareTests._image((1536, 1024), "PNG")
        answer = {"candidates": [{"content": {"parts": [{"text": "gata"}, {"inlineData": {"mimeType": "image/png",
                  "data": base64.b64encode(picture).decode()}}]}}]}
        client, sent = self._gemini(200, answer)
        reference = io.BytesIO(b"coperta")
        reference.name = "images/coperta.png"
        result = client.images.edit(prompt=imagini.CONSISTENCY + "Page", image=[reference], model="x")
        request, body = sent[0]
        self.assertEqual(request.get_header("X-goog-api-key"), "cheie")
        self.assertIn("gemini-2.5-flash-image:generateContent", request.full_url)
        parts = body["contents"][0]["parts"]
        self.assertEqual(parts[1]["inline_data"]["data"], base64.b64encode(b"coperta").decode())
        self.assertEqual(body["generationConfig"]["imageConfig"]["aspectRatio"], "3:2")
        with Image.open(io.BytesIO(base64.b64decode(result.data[0].b64_json))) as image:
            self.assertEqual(image.size, (1536, 1024))
        self.assertEqual(imagini.cost_lei(result), 0.0)

    def test_gemini_quota_error_is_readable(self):
        client, _ = self._gemini(429, {"error": {"message": "Quota exceeded, limit: 0"}})
        with self.assertRaisesRegex(RuntimeError, "Gemini: Quota exceeded, limit: 0"):
            client.images.generate(prompt="Cover")

    def test_chain_falls_back_to_the_next_free_variant(self):
        from types import SimpleNamespace

        calls = []

        class Broken:
            model = "gemini"
            images = SimpleNamespace(generate=lambda **k: (_ for _ in ()).throw(RuntimeError("limit: 0")))

        class Works:
            model = "flux"
            images = SimpleNamespace(generate=lambda **k: calls.append(k["model"]) or SimpleNamespace(free=True))

        chain = imagini.ChainClient([Broken(), Works()])
        chain.images.generate(prompt="a", model="gemini")
        chain.images.generate(prompt="b", model="gemini")
        self.assertEqual(calls, ["flux", "flux"], "fiecare variantă primește numele ei de model")
        self.assertEqual(chain.model, "flux")
        self.assertEqual(len(chain.clients), 1, "varianta care a dat eroare nu se mai încearcă")

    def test_order_gemini_cloudflare_openai(self):
        from unittest import mock

        every = {"GEMINI_API_KEY": "g", "CLOUDFLARE_ACCOUNT_ID": "a", "CLOUDFLARE_API_TOKEN": "t", "OPENAI_API_KEY": ""}
        with mock.patch.dict("os.environ", every):
            self.assertEqual(imagini.providers(), ["gemini", "cloudflare"])
            self.assertIsInstance(imagini.make_client("p"), imagini.ChainClient)


class RobustnessTests(unittest.TestCase):
    def test_malformed_story_files_do_not_stop_the_others(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            shutil.copytree(DEMO, tmp / DEMO.name)
            shapes = [{"pages": "abc", "characters": [1, 2], "cover": []}, [1, 2, 3], {"pages": [1, "x"], "title": 5},
                      {"characters": "Lio", "review": [1]}, "text"]
            for n, shape in enumerate(shapes):
                (tmp / f"ciudata-{n}").mkdir()
                (tmp / f"ciudata-{n}" / "story.json").write_text(json.dumps(shape), encoding="utf-8")
            (tmp / "stricata").mkdir()
            (tmp / "stricata" / "story.json").write_text("{ nu e json", encoding="utf-8")
            saved = stories.STORIES_DIR, stories.REPORTS_DIR, stories.INDEX_FILE
            stories.STORIES_DIR, stories.REPORTS_DIR, stories.INDEX_FILE = tmp, tmp / "rapoarte", tmp / "index.json"
            try:
                for command in (stories.cmd_validate, stories.cmd_prepare, stories.cmd_optimize, stories.cmd_index):
                    command()
            finally:
                stories.STORIES_DIR, stories.REPORTS_DIR, stories.INDEX_FILE = saved
            index = json.loads((tmp / "index.json").read_text(encoding="utf-8"))
            self.assertEqual([s["id"] for s in index["stories"]], [DEMO.name])
            self.assertIn("NEPUBLICATĂ", (tmp / "rapoarte" / "ciudata-0.md").read_text(encoding="utf-8"))


@unittest.skipUnless(shutil.which("git"), "git lipsește")
class PreviousVersionTests(unittest.TestCase):
    def git(self, *args):
        subprocess.run(["git", *args], cwd=self.repo, check=True, capture_output=True)

    def test_last_valid_version_stays_published(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.repo = Path(tmp) / "repo"
            folder = self.repo / "public" / "stories" / DEMO.name
            shutil.copytree(DEMO, folder)
            self.git("init", "-q")
            self.git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qam", "bună", "--allow-empty")
            self.git("add", "-A")
            self.git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "versiune bună")
            good = subprocess.run(["git", "rev-parse", "HEAD"], cwd=self.repo, capture_output=True, text=True).stdout.strip()
            data = demo_data()
            data["pages"] = data["pages"][:2]
            (folder / "story.json").write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
            self.git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qam", "versiune stricată")

            from unittest import mock
            with mock.patch.object(stories, "missing_audio", return_value=[]):  # vocea e testată separat
                found = stories.previous_published(DEMO.name, Path(tmp) / "lucru", repo=self.repo)
            self.assertIsNotNone(found)
            self.assertEqual(found[1], good)
            kept = json.loads((found[0] / "story.json").read_text(encoding="utf-8"))
            self.assertEqual(len(kept["pages"]), len(demo_data()["pages"]))

    def personal(self, **changes):
        data = demo_data()
        data.update({"personalized": {"for": "Lio"}, "id": "poveste-test-k7p2qx", **changes})
        return data

    def staged(self, *versions):
        """Pregătește site-ul (cmd_stage adevărat, fără partea de site) dintr-un repository cu versiunile date, în ordine.
        Întoarce povestea publicată sau None."""
        with tempfile.TemporaryDirectory() as tmp:
            self.repo = Path(tmp) / "repo"
            folder = self.repo / "public" / "stories" / "poveste-test-k7p2qx"
            shutil.copytree(DEMO, folder)
            shutil.copytree(DEMO / "images", folder.with_name("stearsa-pe-jumatate") / "images")
            self.git("init", "-q")
            for version in versions:
                text = version if isinstance(version, str) else json.dumps(version, ensure_ascii=False)
                (folder / "story.json").write_text(text, encoding="utf-8")
                self.git("add", "-A")
                self.git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "versiune")
            search = stories.previous_published
            with mock.patch.multiple(stories, ROOT=self.repo, STORIES_DIR=folder.parent, BUILD_DIR=Path(tmp) / "site",
                                     previous_published=lambda *args: search(*args, repo=self.repo), missing_audio=lambda *args: [],
                                     index_entry=lambda folder, data: {"id": data["id"], "published": "", "created": "", "title": ""}, interfata=None, lectii=mock.Mock(),
                                     seo=mock.Mock(), add_asset_versions=mock.Mock(), add_image_versions=mock.Mock(),
                                     image_versions=mock.Mock(), html_files=mock.Mock(), write_admin_info=mock.Mock(),
                                     version_story_assets=mock.Mock(), stage_previews=mock.Mock(), cmd_abonament=lambda site: 0):
                stories.cmd_stage()
            story = Path(tmp) / "site" / "stories" / "poveste-test-k7p2qx"
            self.assertFalse(story.with_name("stearsa-pe-jumatate").exists(), "un folder fără story.json nu lasă imagini pe site")
            return json.loads((story / "story.json").read_text(encoding="utf-8")) if story.exists() else None

    def test_a_withdrawn_personal_story_never_comes_back(self):
        approved, short = self.personal(approved=True), demo_data()["pages"][:2]
        self.assertIsNotNone(self.staged(approved, self.personal(approved=True, pages=short)),
                             "aprobată și acum: o greșeală nu o scoate de pe site")
        for label, now in {"neaprobată": self.personal(approved=False, pages=short),
                           "fără câmpul approved": self.personal(pages=short),
                           "approved scris greșit": self.personal(approved="false"),
                           "personalized scris greșit": self.personal(approved=False, personalized="Lio"),
                           "nu mai e a unui copil": {**demo_data(), "id": "poveste-test-k7p2qx", "pages": short}}.items():
            self.assertIsNone(self.staged(approved, now), label)

    def test_an_unreadable_story_does_not_bring_back_a_personal_or_hidden_one(self):
        ordinary = {**demo_data(), "id": "poveste-test-k7p2qx"}
        self.assertIsNotNone(self.staged(ordinary, "{ nu e json"), "o poveste obișnuită rămâne pe site")
        approved = self.personal(approved=True)
        self.assertIsNone(self.staged(approved, "{ nu e json"))
        self.assertIsNone(self.staged(approved, "[]"))
        self.assertIsNone(self.staged(approved, self.personal(approved=False, pages=[]), "{ nu e json"))
        self.assertIsNone(self.staged(ordinary, approved, "{ nu e json"), "căutarea nu trece de versiunea personalizată")
        self.assertIsNone(self.staged(ordinary, {**ordinary, "verified": False, "pages": ordinary["pages"][:2]}, "{ nu e json"),
                          "căutarea nu trece de o versiune pusă în verificare")

    def test_never_published_story_has_no_previous_version(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.repo = Path(tmp)
            self.git("init", "-q")
            self.assertIsNone(stories.previous_published("nu-exista", Path(tmp) / "lucru", repo=self.repo))


class OptimizeTests(StoryCase):
    def test_optimize_never_touches_files_outside_the_story(self):
        from PIL import Image

        victim = self.tmp / "victima.png"
        Image.new("RGB", (2000, 1500)).save(victim)
        data = copy.deepcopy(self.data)
        data["cover"]["image"] = "../victima.png"
        data["pages"][0]["image"] = "images/../../victima.png"
        (self.folder / "story.json").write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        original = stories.STORIES_DIR
        stories.STORIES_DIR = self.tmp
        try:
            stories.cmd_optimize()
        finally:
            stories.STORIES_DIR = original
        self.assertTrue(victim.is_file())
        self.assertFalse((self.tmp / "victima.webp").exists())

    def test_png_becomes_small_webp_and_json_is_updated(self):
        from PIL import Image

        stories_dir = self.tmp
        Image.new("RGB", (3000, 2000), (200, 120, 40)).save(self.folder / "images" / "pagina-01.png")
        data = copy.deepcopy(self.data)
        data["pages"][0]["image"] = "images/pagina-01.png"
        (self.folder / "story.json").write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")

        original = stories.STORIES_DIR
        stories.STORIES_DIR = stories_dir
        try:
            stories.cmd_optimize()
        finally:
            stories.STORIES_DIR = original

        saved = json.loads((self.folder / "story.json").read_text(encoding="utf-8"))
        self.assertEqual(saved["pages"][0]["image"], "images/pagina-01.webp")
        self.assertFalse((self.folder / "images" / "pagina-01.png").exists())
        with Image.open(self.folder / "images" / "pagina-01.webp") as img:
            self.assertEqual(img.size, (1536, 1024))


class ScenePromptTests(unittest.TestCase):
    def test_species_stays_next_to_the_name(self):
        lio = {"name": "Lio", "description": canon.LIO_DESCRIPTION}
        prompt = f"{canon.STYLE} Characters in this scene: Lio: {canon.LIO_DESCRIPTION}. Action: Lio points at the clock."
        scene = imagini.scene_first(prompt, [lio])
        self.assertIn("Lio (a small, chubby, adorable lion cub)", scene)


class UsageTests(unittest.TestCase):
    def test_collect_reports_voice_images_and_hosting(self):
        from datetime import datetime, timezone

        now = datetime(2026, 10, 27, 15, 0, tzinfo=timezone.utc)
        with tempfile.TemporaryDirectory() as tmp:
            reports, site = Path(tmp) / "rapoarte", Path(tmp) / "site"
            reports.mkdir()
            site.mkdir()
            (site / "a.txt").write_bytes(b"x" * 2048)
            (reports / "buget-voce.json").write_text('{"2026-10": 5000}')
            (reports / "buget-imagini.json").write_text(json.dumps({"2026-10": {
                "imagini": 12, "lei": 0, "furnizori": {"cloudflare": 9},
                "zile": {"2026-10-26": {"cloudflare": 5}, "2026-10-27": {"cloudflare": 4}}}}))
            env = {"CLOUDFLARE_ACCOUNT_ID": "a", "CLOUDFLARE_API_TOKEN": "b", "GH_TOKEN": "", "POLLINATIONS_API_KEY": "",
                   "GEMINI_API_KEY": "", "OPENAI_API_KEY": "", "MAX_TTS_CHARS_MONTH": ""}
            with mock.patch.dict(os.environ, env):
                usage = consum.collect(reports, site, now)
        found = {r["id"]: r for r in usage["resurse"]}
        self.assertEqual(found["voce"]["folosit"], 5000)
        self.assertEqual(found["voce"]["resetare"], "2026-11-01T00:00:00+00:00")
        self.assertEqual(found["cloudflare"]["folosit"], 4, "doar imaginile de azi")
        self.assertEqual(found["cloudflare"]["resetare"], "2026-10-28T00:00:00+00:00")
        self.assertEqual(found["imagini"]["folosit"], 3, "doar imaginile cu plată (12 în total, 9 gratuite)")
        self.assertNotIn("pollinations", found)
        self.assertIn("hosting", found)

    def test_image_budget_counts_providers_per_day(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "buget.json"
            budget = imagini.Budget(path)
            budget.spend(0, "pollinations")
            budget.spend(0, "cloudflare")
            budget.spend(0, "cloudflare")
            budget.save()
            month = json.loads(path.read_text())[budget.month]
        self.assertEqual(month["imagini"], 3)
        self.assertEqual(month["furnizori"], {"pollinations": 1, "cloudflare": 2})
        self.assertEqual(sum(month["zile"][max(month["zile"])].values()), 3)


class VoiceTests(unittest.TestCase):
    def test_auto_segments_make_dialogue_livelier(self):
        segments = voce.auto_segments("Lio a zâmbit. — Bună! a spus el. Apoi a plecat.", [{"name": "Lio"}])
        self.assertEqual([s.mood for s in segments], ["calm", "entuziasmat", "calm", "calm"])
        self.assertEqual([s.speaker for s in segments], ["", "Lio", "", ""])

    def test_speaker_and_mood_come_from_dialogue_tag(self):
        characters = [{"name": "Lio"}, {"name": "Steluța"}]
        segments = voce.auto_segments("— Nu mai știu drumul, a suspinat Steluța. — Te ajut, a șoptit Lio.", characters)
        self.assertEqual([(s.speaker, s.mood) for s in segments],
                         [("Steluța", "trist"), ("", "calm"), ("Lio", "șoptit"), ("", "calm")])

    def test_short_line_after_tag_belongs_to_speaker(self):
        segments = voce.auto_segments("— Nu-ți fie teamă, a zis Lio. Te ajut eu! Apoi a plecat.", [{"name": "Lio"}])
        self.assertEqual(segments[2].speaker, "Lio")
        self.assertEqual(segments[3].speaker, "")

    def test_ellipsis_gets_longer_pause(self):
        segments = voce.auto_segments("A zburat, a zburat… și a căzut.")
        self.assertEqual(segments[0].pause, voce.PAUSE_ELLIPSIS)

    def test_character_profile_changes_voice(self):
        characters = [{"name": "Steluța", "voice": {"type": "feminin", "pitch": 22, "rate": 2}}]
        segment = voce.Segment("— Bună!", "trist", "Steluța")
        params = voce.segment_params(segment, "feminin", characters)
        self.assertEqual(params.voice, "ro-RO-AlinaNeural")
        self.assertEqual((params.rate, params.pitch, params.volume), (-16, 14, -10))

    def test_only_the_feminine_narrator_but_characters_keep_their_voices(self):
        self.assertEqual([list(d) for d in (voce.VOICES, voce.CHIRP_NARRATOR, voce.CHIRP_LIO, stories.ENGLISH_VOICES)],
                         [["feminin"]] * 4)
        bear = [{"name": "Ursul", "voice": {"type": "masculin", "pitch": -14}}]
        self.assertEqual(stories.validate_voice_profile("Ursul", bear[0]["voice"]), [])
        narrator, line = voce.Segment("Era odată."), voce.Segment("— Mor!", "vesel", "Ursul")
        self.assertEqual(voce.segment_params(narrator, "feminin", bear).voice, "ro-RO-AlinaNeural")
        self.assertEqual(voce.segment_params(line, "feminin", bear).voice, "ro-RO-EmilNeural")
        self.assertEqual(voce.segment_params(narrator, "feminin", bear, "chirp").voice, "Sulafat")
        self.assertEqual(voce.segment_params(line, "feminin", bear, "chirp").voice, "Algenib")

    def test_fingerprints_are_the_ones_from_before_so_nothing_is_made_again(self):
        """Amprentele calculate când existau două voci: dacă se schimbă, s-ar regenera toate fișierele de pe site."""
        bear = [{"name": "Ursul", "voice": {"type": "masculin", "pitch": -14}}, stories.LIO_PROFILE]
        lines = [voce.Segment("Era odată."), voce.Segment("— Mor!", "vesel", "Ursul"), voce.Segment("— Bună!", "vesel", "Lio")]
        sha = lambda text: hashlib.sha1(text.encode()).hexdigest()  # noqa: E731
        self.assertEqual([sha(voce.fingerprint(lines, "feminin", bear, "edge")), sha(voce.fingerprint(lines, "feminin", bear, "chirp")),
                          sha(voce.gemini_voice(lines, "feminin") + voce.gemini_prompt(lines, bear, "")),
                          stories.loturi.digest(lines[2:], "feminin")], [
                         "cf389cc93e4c8e0b9b0f193f7a3853530b3d8bb0", "fda7e681e360b7c532af40738cb47a87adb7830f",
                         "9e9c78c649941fcd1f3d921af9291d49007440a2", "fef0dbcf2890a13bf34bc706bef8452bcd7a590f"])

    def test_retired_voice_is_never_published(self):
        """Nici dacă folderul reapare în repository (de ex. dintr-o publicare pornită înainte de renunțarea la voce)."""
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            audio = [root / "assets/audio", root / "assets/audio/jocuri", root / "stories/x/audio"]
            for folder in audio:
                for key in ("feminin", "masculin"):
                    (folder / key).mkdir(parents=True)
            with mock.patch.multiple(stories, LIO_AUDIO_DIR=audio[0], STORIES_DIR=root / "stories"):
                self.assertEqual([stories.staging_ignore(f, ["feminin", "masculin"]) for f in audio], [["masculin"]] * 3)

    def test_local_server_data_is_never_published(self):
        """Un server pornit local scrie în public/api/data chei și baza de date: din folder pleacă doar ce e în git."""
        names = [".htaccess", "cheie.txt", "cheie.lock", "conturi.sqlite", "copii"]
        self.assertEqual(stories.staging_ignore(ROOT / "public" / "api" / "data", names), names[1:])

    def test_limits_are_applied(self):
        characters = [{"name": "X", "voice": {"pitch": 40, "rate": 30}}]
        params = voce.segment_params(voce.Segment("Hei!", "entuziasmat", "X"), "feminin", characters)
        self.assertEqual((params.rate, params.pitch), (30, 40))

    def test_fingerprint_changes_with_mood(self):
        a = voce.fingerprint([voce.Segment("Bună.", "calm")], "feminin", [])
        b = voce.fingerprint([voce.Segment("Bună.", "vesel")], "feminin", [])
        self.assertNotEqual(a, b)

    @unittest.skipUnless(shutil.which("ffmpeg"), "ffmpeg lipsește")
    def test_each_line_fades_out_so_its_end_does_not_crackle(self):
        import array

        with tempfile.TemporaryDirectory() as tmp:
            tone, trimmed = Path(tmp) / "ton.wav", Path(tmp) / "taiat.wav"
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i",
                            "sine=frequency=440:sample_rate=24000:duration=1", "-ac", "1", str(tone)], check=True)
            voce.trim_silence(tone, trimmed)
            raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", str(trimmed), "-f", "s16le", "-ac", "1", "-"],
                                 capture_output=True, check=True).stdout
            samples = array.array("h", raw)
            middle = max(abs(x) for x in samples[len(samples) // 2 - 240:len(samples) // 2 + 240])
            end = max(abs(x) for x in samples[-48:])
            self.assertLess(end, middle * 0.1, "sfârșitul frazei se stinge, nu se taie brusc")

    def test_chirp_asks_for_uncompressed_audio(self):
        from unittest import mock

        budget = voce.ChirpBudget()
        budget.limit = 10_000
        chirp = voce.Chirp("cheie", budget)
        sent = []
        wav = b"RIFF" + b"\0" * 40
        import base64 as b64
        with mock.patch.object(chirp, "_call", side_effect=lambda body: sent.append(body) or {"audioContent": b64.b64encode(wav).decode()}), \
                tempfile.TemporaryDirectory() as tmp:
            params = voce.Params("Sulafat", 0, 0, 0)
            asyncio.run(chirp.synthesize("Era odată.", params, Path(tmp) / "bucata.mp3"))
        self.assertEqual(sent[0]["audioConfig"]["audioEncoding"], "LINEAR16", "comprimat o singură dată, la final")

    def test_chirp_gives_each_character_its_own_voice(self):
        characters = [{"name": "Cucu", "voice": {"type": "masculin", "pitch": 24}},
                      {"name": "Bunicul", "voice": {"type": "masculin", "pitch": -14}},
                      {"name": "Zâna", "voice": {"type": "feminin", "pitch": 22}},
                      {"name": "Fluturel", "voice": {"type": "masculin", "pitch": 30}},
                      {"name": "Ursul", "voice": {"chirp": "Charon"}}]
        cast = voce.chirp_cast("feminin", characters)
        self.assertEqual(cast["Lio"], voce.CHIRP_LIO["feminin"])
        self.assertIn(cast["Cucu"], voce.CHIRP_POOLS["masculin"]["inalt"])
        self.assertIn(cast["Bunicul"], voce.CHIRP_POOLS["masculin"]["grav"])
        self.assertIn(cast["Zâna"], voce.CHIRP_POOLS["feminin"]["inalt"])
        self.assertEqual(cast["Ursul"], "Charon")
        voices = list(cast.values()) + [voce.CHIRP_NARRATOR["feminin"]]
        self.assertEqual(len(voices), len(set(voices)), "două personaje au aceeași voce")
        # vocea unui personaj nu se schimbă când se adaugă altele după el
        self.assertEqual(voce.chirp_cast("feminin", characters[:1])["Cucu"], cast["Cucu"])

    def test_chirp_params_use_cast_and_narrator(self):
        characters = [{"name": "Cucu", "voice": {"type": "masculin", "pitch": 24, "rate": 8}}]
        narrator = voce.segment_params(voce.Segment("Era odată."), "feminin", characters, "chirp")
        self.assertEqual((narrator.voice, narrator.engine), (voce.CHIRP_NARRATOR["feminin"], "chirp"))
        cucu = voce.segment_params(voce.Segment("— Cucu!", "vesel", "Cucu"), "feminin", characters, "chirp")
        self.assertEqual(cucu.voice, voce.chirp_cast("feminin", characters)["Cucu"])
        self.assertEqual(cucu.rate, 5)  # (2 vesel + 8 personaj) / 2
        self.assertNotEqual(voce.fingerprint([voce.Segment("Bună.")], "feminin", [], "chirp"),
                            voce.fingerprint([voce.Segment("Bună.")], "feminin", []))

    def test_chirp_budget_stops_at_monthly_limit(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "buget-voce.json"
            with mock.patch.dict(os.environ, {"MAX_TTS_CHARS_MONTH": "100"}):
                budget = voce.ChirpBudget(path)
            budget.take(60)
            with self.assertRaises(voce.ChirpUnavailable):
                budget.take(50)
            budget.save()
            self.assertEqual(voce.ChirpBudget(path).used, 60)

    def test_invalid_chirp_voice_is_rejected(self):
        self.assertTrue(stories.validate_voice_profile("X", {"chirp": "Nimeni"}))
        self.assertFalse(stories.validate_voice_profile("X", {"chirp": "Puck"}))

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "ffmpeg lipsește")
    def test_audio_falls_back_to_edge_when_chirp_fails(self):
        def tone(target):
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i",
                            "sine=frequency=440:sample_rate=24000:duration=0.6", "-ac", "1", str(target)], check=True)

        class BrokenChirp:
            broken = ""

            async def synthesize(self, text, params, target):
                self.broken = "HTTP 403"
                raise voce.ChirpUnavailable(self.broken)

        async def fake_edge(segments, key, characters, target, synth=None, engine="edge", **_):
            if engine == "chirp":
                await synth("x", None, target)
            tone(target)
            return [[0.15, 0.75]]

        items = [("pagina-01.mp3", [voce.Segment("Era odată.")])]
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(voce, "render", fake_edge):
            audio_dir = Path(tmp) / "audio"
            (audio_dir / "masculin").mkdir(parents=True)  # rămas dintr-o publicare pornită înainte de renunțarea la voce
            (audio_dir / "masculin" / "pagina-01.mp3").write_bytes(b"vechi")
            (audio_dir / "manifest.json").write_text(json.dumps({"masculin": {"pagina-01.mp3": "x"}, "timing": {"masculin": {}}}))
            with mock.patch.object(stories, "ROOT", Path(tmp)):
                asyncio.run(stories.generate_audio_set(audio_dir, items, [], BrokenChirp()))
            manifest = json.loads((audio_dir / "manifest.json").read_text())
            edge = hashlib.sha1(voce.fingerprint(items[0][1], "feminin", [], "edge").encode()).hexdigest()
            # s-a generat cu edge-tts, iar amprenta spune asta (ca la publicarea următoare să se încerce Chirp din nou)
            self.assertEqual(manifest["feminin"]["pagina-01.mp3"], edge)
            # o singură voce: nimic pentru cea veche, iar ce mai rămăsese din ea dispare
            self.assertEqual(sorted(p.name for p in audio_dir.iterdir()), ["feminin", "manifest.json"])
            self.assertEqual([list(manifest), list(manifest["timing"]), list(manifest["motor"])],
                             [["feminin", "timing", "motor"], ["feminin"], ["feminin"]])

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "ffmpeg lipsește")
    def test_gemini_storyteller_within_daily_quota_then_previous_voice_stays(self):
        def tone(target):
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i",
                            "sine=frequency=440:sample_rate=24000:duration=0.6", "-ac", "1", str(target)], check=True)

        async def fake_render(segments, key, characters, target, synth=None, engine="edge", **_):
            tone(target)
            return [[0.6, 1.2]]

        class FakeGemini:
            def __init__(self):
                self.budget = voce.GeminiBudget()
                self.budget.limit, self.broken, self.calls = 1, "", []

            def available(self):
                return self.budget.left() > 0

            async def render(self, segments, key, characters, target, style=""):
                self.budget.take()
                self.calls.append((key, target.name))
                tone(target)
                return [[0.6, 1.2]]

        items = [("pagina-01.mp3", [voce.Segment("Era odată.")]), ("pagina-02.mp3", [voce.Segment("Apoi.")])]
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(voce, "render", fake_render), \
                mock.patch.object(stories, "ROOT", Path(tmp)):
            audio_dir = Path(tmp) / "audio"
            asyncio.run(stories.generate_audio_set(audio_dir, items, []))  # ziua 1: fără Gemini (edge-tts)
            gemini = FakeGemini()
            asyncio.run(stories.generate_audio_set(audio_dir, items, [], None, gemini, ("feminin",)))
            manifest = json.loads((audio_dir / "manifest.json").read_text())
            # o singură cerere pe zi: prima pagină; restul rămân cum erau
            self.assertEqual(gemini.calls, [("feminin", "pagina-01.mp3")])
            self.assertEqual(manifest["motor"]["feminin"], {"pagina-01.mp3": "gemini", "pagina-02.mp3": "edge"})
            # a doua zi: pagina deja făcută cu Gemini nu se mai cere din nou
            gemini = FakeGemini()
            asyncio.run(stories.generate_audio_set(audio_dir, items, [], None, gemini, ("feminin",)))
            self.assertEqual(gemini.calls, [("feminin", "pagina-02.mp3")])
            manifest = json.loads((audio_dir / "manifest.json").read_text())
            self.assertEqual(set(manifest["motor"]["feminin"].values()), {"gemini"})
            # fără cotă: ce e făcut cu Gemini rămâne
            asyncio.run(stories.generate_audio_set(audio_dir, items, []))
            manifest = json.loads((audio_dir / "manifest.json").read_text())
            self.assertEqual(set(manifest["motor"]["feminin"].values()), {"gemini"})

    def test_gemini_works_across_stories_each_with_its_own_event_loop(self):
        from unittest import mock

        budget = voce.GeminiBudget()
        budget.limit = 5
        gemini = voce.Gemini("cheie", budget)
        gemini.broken = ""
        with mock.patch.object(gemini, "_call", side_effect=voce.GeminiUnavailable("Gemini TTS HTTP 500: pană")), \
                mock.patch.object(voce, "GEMINI_INTERVAL", 0):
            async def story():  # ca la publicare: mai multe fișiere ale poveștii deodată
                calls = [gemini.render([voce.Segment("Era odată.")], "feminin", [], Path(f"{n}.mp3")) for n in range(3)]
                return await asyncio.gather(*calls, return_exceptions=True)

            for _ in range(2):  # două povești = două asyncio.run, deci două bucle diferite
                errors = asyncio.run(story())
                self.assertTrue(all(isinstance(e, voce.GeminiUnavailable) for e in errors), errors)

    def test_gemini_prompt_and_timings(self):
        segments = [voce.Segment("Lio a râs."), voce.Segment("— Bună!", "vesel", "Lio")]
        prompt = voce.gemini_prompt(segments, [{"name": "Lio"}, {"name": "Cucu", "description": "a wooden cuckoo, red"}])
        self.assertTrue(prompt.endswith("#### TRANSCRIPT\nLio a râs. — Bună!"))
        self.assertIn("Cucu: a wooden cuckoo", prompt)
        self.assertEqual(voce.gemini_voice(segments, "feminin"), voce.CHIRP_NARRATOR["feminin"])
        self.assertEqual(voce.gemini_voice(segments[1:], "feminin"), voce.CHIRP_LIO["feminin"])
        timings = voce.proportional_timings(segments, 0.6, 3.0)
        self.assertEqual(timings[0][0], 0.6)
        self.assertAlmostEqual(timings[-1][1], 3.6, places=1)

    def test_demo_story_has_a_voice_file_for_every_page(self):
        names = [name for name, _ in stories.narration_items(demo_data())]
        pages = len(demo_data()["pages"])
        self.assertEqual(names[0], "coperta.mp3")
        self.assertEqual(names[pages + 1], "final.mp3")
        self.assertEqual(names[1:pages + 1], [f"pagina-{n:02d}.mp3" for n in range(1, pages + 1)])

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "ffmpeg lipsește")
    def test_corrupt_or_short_audio_is_detected(self):
        with tempfile.TemporaryDirectory() as tmp:
            good, bad, short = Path(tmp) / "bun.mp3", Path(tmp) / "corupt.mp3", Path(tmp) / "scurt.mp3"
            for target, seconds in ((good, 2), (short, 0.2)):
                subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i",
                                f"sine=frequency=440:sample_rate=24000:duration={seconds}", "-ac", "1", "-b:a", "48k",
                                str(target)], check=True)
            data = good.read_bytes()
            bad.write_bytes(data[:600] + bytes(range(256)) * 20 + data[600:])
            self.assertEqual(stories.audio_problem(good), "")
            self.assertIn("corupt", stories.audio_problem(bad))
            self.assertTrue(stories.audio_problem(short))

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "ffmpeg lipsește")
    def test_gemini_wav_metadata_is_not_played_as_noise(self):
        import math
        import random
        import struct

        speech = b"".join(struct.pack("<h", int(6000 * math.sin(i * .05) * (i < 36000))) for i in range(48000))
        extra = bytes(random.Random(1).choices(range(32, 122), k=6200))  # metadate text

        def chunk(name, data):
            return name + struct.pack("<I", len(data)) + data

        body = b"WAVE" + chunk(b"fmt ", struct.pack("<HHIIHH", 1, 1, 24000, 48000, 2, 16)) + chunk(b"data", speech) + \
            chunk(b"XMPL", extra)
        wav = chunk(b"RIFF", body)
        self.assertEqual(voce.pcm_from(wav), (speech, 24000))
        self.assertEqual(voce.pcm_from(speech), (speech, None))  # modelele vechi: PCM brut
        segments = [voce.Segment("unu doi trei patru")]
        gemini = voce.Gemini("cheie", voce.GeminiBudget())
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "pagina.mp3"
            asyncio.run(gemini._finish(wav, "audio/wav", segments, target))
            self.assertEqual(stories.audio_problem(target), "")
            # zgomotul de dinainte e recunoscut, iar rezultatul e respins
            with mock.patch.object(voce, "pcm_from", lambda data: (data, None)), \
                    self.assertRaisesRegex(voce.GeminiUnavailable, "zgomot"):
                asyncio.run(gemini._finish(wav, "audio/wav", segments, Path(tmp) / "alta.mp3"))

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "ffmpeg lipsește")
    def test_empty_line_is_asked_again(self):
        def sound(source, target):
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", source, "-t", "0.5", "-ac", "1",
                            str(target)], check=True)

        asked = []

        async def silent_chirp(text, params, target):
            asked.append(text)
            sound("anullsrc=r=24000:cl=mono", target)

        async def edge(text, params, target):
            asked.append("edge")
            sound("sine=frequency=440:sample_rate=24000", target)

        segments = [voce.Segment("Patru!")]
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(voce, "synthesize", edge):
            timings = asyncio.run(voce.render(segments, "feminin", [], Path(tmp) / "a.mp3", synth=silent_chirp, engine="chirp"))
        self.assertEqual(asked, ["Patru!", "Patru.", "edge"])
        self.assertEqual(voce.empty_lines(segments, timings), [])
        self.assertEqual(voce.empty_lines(segments, [[0.6, 0.62]]), ["Patru!"])

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "ffmpeg lipsește")
    def test_render_joins_segments_with_pauses(self):
        async def fake_synth(text, params, target):
            # în loc de edge-tts: un ton de 0,5 secunde
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i",
                            "sine=frequency=440:sample_rate=24000:duration=0.5", "-ac", "1", str(target)], check=True)

        segments = [voce.Segment("Unu.", pause=0.5), voce.Segment("Doi.", "vesel", pause=0.5)]
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "pagina.mp3"
            timings = asyncio.run(voce.render(segments, "feminin", [], target, synth=fake_synth))
            duration = float(subprocess.run(
                ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(target)],
                capture_output=True, text=True, check=True).stdout)
        expected = voce.LEAD_IN + 0.5 + 0.5 + 0.5 + voce.TAIL
        self.assertAlmostEqual(duration, expected, delta=0.15)
        # momentele replicilor (pentru evidențierea textului): după pauza de început, apoi după pauza dintre ele
        self.assertEqual(len(timings), 2)
        self.assertAlmostEqual(timings[0][0], voce.LEAD_IN, delta=0.01)
        self.assertAlmostEqual(timings[1][0], timings[0][1] + 0.5, delta=0.01)
        self.assertAlmostEqual(timings[1][1], duration - voce.TAIL, delta=0.15)


if __name__ == "__main__":
    unittest.main()
