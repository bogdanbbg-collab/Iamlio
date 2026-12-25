"""Teste pentru scripts/atelier.py (atelierul de imagini): fără rețea, fără cheltuieli, fără modificarea poveștilor."""

import io
import json
import re
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock
from urllib.error import HTTPError

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import atelier  # noqa: E402
import canon  # noqa: E402
import imagini  # noqa: E402

WORKFLOW = (ROOT / ".github" / "workflows" / "atelier-imagini.yml").read_text(encoding="utf-8")


def png(size=(1536, 1024)):
    from PIL import Image

    buffer = io.BytesIO()
    Image.new("RGB", size, "orange").save(buffer, "PNG")
    return buffer.getvalue()


class Response(io.BytesIO):
    headers = {"Content-Type": "image/png"}


class AtelierCase(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.tmp = Path(temp.name)
        self.stories, self.out = self.tmp / "stories", self.tmp / "out"
        folder = self.stories / "poveste"
        (folder / "images").mkdir(parents=True)
        (folder / "images" / "pagina-01.webp").write_bytes(png((300, 200)))
        self.story = {"characters": [{"name": "Lio", "description": canon.LIO_DESCRIPTION},
                                     {"name": "Piu", "description": "a small blue songbird"},
                                     {"name": "Cipi", "description": "a small yellow canary"}],
                      "cover": {"image": "images/coperta.webp"},
                      "pages": [{"image": "images/pagina-01.webp", "imageVariant": 2}, {"image": "images/pagina-02.webp"}]}
        self.save_story()
        self.sent = []

    def save_story(self):
        (self.stories / "poveste" / "story.json").write_text(json.dumps(self.story), encoding="utf-8")

    def load(self, pages, story="poveste"):
        path = self.tmp / "atelier.json"
        path.write_text(json.dumps({story: pages}), encoding="utf-8")
        return atelier.load_job(path, self.stories)

    def opener(self, request, timeout):
        self.sent.append(request)
        return Response(png((64, 64)))

    def files(self):
        return sorted(str(p.relative_to(self.tmp)) for p in self.stories.rglob("*") if p.is_file())


class JobTests(AtelierCase):
    def test_wrong_jobs_are_refused_before_any_request(self):
        good = {"imagePrompt": "Lio waves.", "variante": 1}
        wrong = [{"01": {**good, "variante": 9}}, {"01": {**good, "variante": True}}, {"01": {"variante": 1}},
                 {"03": good}, {"1": good}, {"../x": good}, {"01": {**good, "model": "altul"}},
                 {"01": {**good, "imagePrompt": "Lio waves. " * 200}}, {"personaje": {"Nimeni": {}}, "01": good},
                 {"personaje": {"Piu": {"din": "../../story.json", "decupaj": [0, 0, 1, 1]}}, "01": good},
                 {"personaje": {"Piu": {"din": "pagina-01.webp", "decupaj": [0.5, 0, 0.2, 1]}}, "01": good}]
        for pages in wrong:
            with self.subTest(pages=str(pages)[:80]), self.assertRaises(atelier.JobError):
                self.load(pages)
        for story in ("alta", "../poveste"):
            with self.assertRaises(atelier.JobError):
                self.load({"01": good}, story)
        self.assertEqual(len(self.load({"01": good})), 1)

    def test_personal_stories_are_refused(self):
        self.story["personalized"] = {"name": "Ana"}
        self.save_story()
        with self.assertRaisesRegex(atelier.JobError, "personalizate"):
            self.load({"01": {"imagePrompt": "Lio waves."}})

    def test_only_the_named_characters_are_in_the_scene_and_lio_is_short(self):
        image = self.load({"01": {"imagePrompt": "Lio waves at Piu."}})[0]
        self.assertEqual([c["name"] for c in image["cast"]], ["Lio", "Piu"])
        self.assertIn(atelier.LIO, image["prompt"])
        self.assertNotIn(canon.LIO_DESCRIPTION, image["prompt"])
        self.assertEqual(image["first"], 3, "variantele încep după cea folosită în poveste")

    def test_choose_story_or_page(self):
        images = self.load({"01": {"imagePrompt": "Lio."}, "02": {"imagePrompt": "Piu."}})
        self.assertEqual(len(atelier.choose(images, "")), 2)
        self.assertEqual([i["key"] for i in atelier.choose(images, "poveste/02")], ["02"])
        with self.assertRaises(atelier.JobError):
            atelier.choose(images, "poveste/02;rm")

    def test_numbers_are_checked(self):
        self.assertEqual(atelier.number("", 24, 1, 40, "max"), 24)
        for bad in ("0", "41", "-1", "1;ls", "٣"):
            with self.assertRaises(atelier.JobError):
                atelier.number(bad, 24, 1, 40, "max")


class RunTests(AtelierCase):
    def run_job(self, pages, limit=24, opener=None, offset=0):
        images = self.load(pages)
        rows, count, reason = atelier.run(images, limit, offset, self.out, opener or self.opener, "cont", "jeton")
        return images, rows, count, reason

    def test_draws_variants_with_sheets_and_leaves_the_story_alone(self):
        before = self.files()
        images, rows, count, reason = self.run_job({"01": {"imagePrompt": "Lio waves at Piu.", "variante": 2}})
        self.assertEqual([r[1:] for r in rows], [("01-v3.png", "ok"), ("01-v4.png", "ok")])
        self.assertEqual((count, reason), (3, ""), "fișa lui Piu o singură dată (a lui Lio există), apoi două variante")
        self.assertIn(b"image 1 is Lio, image 2 is Piu", self.sent[1].data)
        self.assertNotEqual(self.sent[1].data.split(b'name="seed"')[1][:20], self.sent[2].data.split(b'name="seed"')[1][:20])
        self.assertEqual({imagini.CLOUDFLARE_MODEL}, {r.full_url.split("/ai/run/")[1] for r in self.sent})
        self.assertEqual((self.out / "poveste/personaje/lio.png").read_bytes(), imagini.LIO_SHEET.read_bytes())
        atelier.comparison(images, rows, self.out)
        self.assertTrue((self.out / "poveste" / "comparatie.jpg").is_file())
        self.assertEqual(self.files(), before)

    def test_a_sheet_can_be_cut_from_a_good_page(self):
        from PIL import Image

        _, rows, count, _ = self.run_job({"personaje": {"Piu": {"din": "pagina-01.webp", "decupaj": [0, 0, 0.5, 1]}},
                                          "01": {"imagePrompt": "Piu flies.", "variante": 1}})
        self.assertEqual((rows[0][2], count), ("ok", 1))
        with Image.open(self.out / "poveste/personaje/piu.png") as sheet:
            self.assertEqual(sheet.size, (150, 200))

    def test_the_limit_counts_every_request_sheets_included(self):
        job = {"01": {"imagePrompt": "Piu and Cipi fly.", "variante": 4}}
        _, rows, count, reason = self.run_job(job, limit=3)
        self.assertEqual((len(rows), count, len(self.sent)), (1, 3, 3))
        self.assertIn("limita", reason)
        self.sent.clear()
        second_out = self.tmp / "out2"
        rows, count, reason = atelier.run(self.load(job), 1, 0, second_out, self.opener, "cont", "jeton")
        self.assertEqual((rows, count, len(self.sent)), ([], 1, 1), "limita atinsă în mijlocul unei imagini")
        self.assertIn("limita", reason)

    def test_the_daily_quota_stops_at_once(self):
        def opener(request, timeout):
            self.sent.append(request)
            raise HTTPError(request.full_url, 400, "x", {}, io.BytesIO(b'{"code":4006,"message":"daily free allocation"}'))

        _, rows, count, reason = self.run_job({"01": {"imagePrompt": "Lio waves."}, "02": {"imagePrompt": "Lio."}}, opener=opener)
        self.assertEqual((rows, count), ([], 1))
        self.assertIn("cota", reason)

    def test_another_error_never_reaches_the_old_model(self):
        def opener(request, timeout):
            self.sent.append(request)
            raise HTTPError(request.full_url, 400, "x", {}, io.BytesIO(b"bad input"))

        _, rows, _, reason = self.run_job({"01": {"imagePrompt": "An empty meadow.", "variante": 1}}, opener=opener)
        self.assertIn("nu a mers", rows[0][2])
        self.assertEqual(reason, "")
        self.assertFalse(any("schnell" in r.full_url for r in self.sent))

    def test_the_budget_is_only_read(self):
        path = self.tmp / "buget.json"
        path.write_text(json.dumps({"2026-12": {"imagini": 9, "lei": 0, "zile": {"2026-12-25": {"cloudflare": 12}}}}))
        before = path.read_bytes()
        with mock.patch.dict("os.environ", {"CLOUDFLARE_IMAGES_DAY": "50"}):
            self.assertEqual(atelier.left_today(path, datetime(2026, 12, 25, tzinfo=timezone.utc)), 38)
            self.assertEqual(atelier.left_today(path, datetime(2026, 12, 26, tzinfo=timezone.utc)), 50)
        self.assertEqual(path.read_bytes(), before)

    def test_without_keys_or_with_paid_keys_nothing_is_sent(self):
        with redirect_stdout(io.StringIO()), mock.patch.object(atelier, "run") as run:
            self.assertEqual(atelier.main(["genereaza"], {"OPENAI_API_KEY": "x", "GEMINI_API_KEY": "x"}), 1)
        run.assert_not_called()


class LioSheetTests(unittest.TestCase):
    def test_new_stories_share_the_same_lio_sheet_without_a_request(self):
        client = imagini.CloudflareClient("cont", "jeton", imagini.CLOUDFLARE_MODEL, "x", opener=mock.Mock(side_effect=AssertionError))
        with tempfile.TemporaryDirectory() as folder:
            client.reference_dir = Path(folder) / "personaje"
            raw = client.character_sheet({"name": "Lio", "description": canon.LIO_DESCRIPTION})
            self.assertEqual(raw, imagini.LIO_SHEET.read_bytes())
            self.assertTrue((client.reference_dir / "lio.png").is_file())


class WorkflowTests(unittest.TestCase):
    def test_the_workflow_can_only_read_and_uses_only_free_keys(self):
        self.assertIn("permissions:\n  contents: read\n", WORKFLOW)
        self.assertNotIn("write", WORKFLOW)
        self.assertNotRegex(WORKFLOW, r"(?m)^  (push|schedule|pull_request)")
        self.assertEqual(set(re.findall(r"secrets\.(\w+)", WORKFLOW)), {"CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"})
        for uses in re.findall(r"uses: (\S+)", WORKFLOW):
            self.assertRegex(uses, r"@[0-9a-f]{40}$")
        for command in re.findall(r"run: (.*)", WORKFLOW):
            self.assertNotIn("${{", command)


if __name__ == "__main__":
    unittest.main()
