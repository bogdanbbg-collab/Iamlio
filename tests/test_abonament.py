"""Partea de server a abonamentului la publicare: ce e gratuit, ce rămâne în fișierele filtrate, secretele, workflow-ul."""

import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import abonament  # noqa: E402
import seo  # noqa: E402

PUBLIC = ROOT / "public"
WORKFLOW = ROOT / ".github/workflows/publica-site.yml"


def small_site(folder):
    """Fișierele de care are nevoie partea de server, din public/ (fără imagini și voci)."""
    site = Path(folder) / "site"
    for name in ("assets/jocuri", "assets/lectii"):
        shutil.copytree(PUBLIC / name, site / name)
    (site / "api/data").mkdir(parents=True)
    shutil.copy(PUBLIC / ".htaccess", site / ".htaccess")
    (site / "stories").mkdir()
    shutil.copy(PUBLIC / "stories/index.json", site / "stories/index.json")
    for story in json.loads((PUBLIC / "stories/index.json").read_text(encoding="utf-8"))["stories"]:
        (site / "stories" / story["id"]).mkdir()
        shutil.copy(PUBLIC / "stories" / story["id"] / "story.json", site / "stories" / story["id"] / "story.json")
    return site


def prepare(site, wanted):
    with redirect_stdout(io.StringIO()):
        return abonament.prepare(site, wanted)


class AbonamentTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.site = small_site(folder.name)

    def test_free_content_is_checked(self):
        free = abonament.free_content(self.site)
        self.assertEqual({k: len(v) for k, v in free.items() if isinstance(v, list)}, {"povesti": 3, "jocuri": 3, "lectii": 3})
        good = json.loads(abonament.FREE_FILE.read_text(encoding="utf-8"))
        for bad in ({"povesti": good["povesti"][:2]}, {"povesti": [*good["povesti"][:2], "nu-exista"]}, {"jocuri": ["strada", "strada", "piata"]},
                    {"lectii": good["lectii"][:2]}, {"lectii": [*good["lectii"][:2], "nu-exista"]}):
            other = self.site.parent / "gratuit.json"
            other.write_text(json.dumps({**good, **bad}), encoding="utf-8")
            with mock.patch.object(abonament, "FREE_FILE", other), self.assertRaises(SystemExit, msg=bad):
                abonament.free_content(self.site)

    def test_numbers_are_counted(self):
        numbers = abonament.numbers(self.site)
        index = self.site / "stories/index.json"
        data = json.loads(index.read_text(encoding="utf-8"))
        data["stories"].pop()
        index.write_text(json.dumps(data), encoding="utf-8")
        self.assertEqual(abonament.numbers(self.site)["povesti"], numbers["povesti"] - 1)
        self.assertEqual(numbers["varste"], 3)
        self.assertTrue(all(n > 0 for n in numbers.values()))

    def test_mode(self):
        for value, wanted in {"": "oprit", "oprit": "oprit", "Pornit ": "pornit", "proba": "proba", "da": "oprit", "true": "oprit"}.items():
            with mock.patch.dict(os.environ, {"ABONAMENT": value}):
                self.assertEqual(abonament.mode(), wanted, value)

    def test_pornit_leaves_nothing_paid_in_the_public_part(self):
        """Fiecare text lung din conținutul cu abonament lipsește din tot ce se vede fără cont."""
        prepare(self.site, "pornit")
        data = self.site / "api/data"
        config = json.loads((data / "abonament.json").read_text(encoding="utf-8"))
        free = json.loads(abonament.FREE_FILE.read_text(encoding="utf-8"))
        shown = [p for p in self.site.rglob("*.json") if data not in p.parents] + list((data / "continut/gratuit").rglob("*.json"))
        visible = "\n".join(p.read_text(encoding="utf-8") for p in shown)
        for name in config["incuiate"]:
            self.assertFalse((self.site / name).exists(), name)
            whole = json.loads((data / "continut" / name).read_text(encoding="utf-8"))
            if name.startswith("stories/"):
                texts = [p["text"] for p in whole["pages"]]
            else:
                kind = "jocuri" if "/jocuri/" in name else "lectii"
                part = json.loads((data / "continut/gratuit" / name).read_text(encoding="utf-8"))
                self.assertIs(part["incuiat"], True, name)
                self.assertEqual([x["id"] for x in part[kind]], [x["id"] for x in whole[kind] if x["id"] in free[kind]], name)
                self.assertFalse(part.get("recapitulari"), name)
                texts = [json.dumps(x, ensure_ascii=False, separators=(",", ":")) for x in whole[kind] if x["id"] not in free[kind]]
            for text in texts:
                self.assertNotIn(json.dumps(text, ensure_ascii=False)[1:-1] if name.startswith("stories/") else text, visible, name)
        # tot ce are măcar o activitate cu abonament e pe listă
        for path in [*(self.site / "assets/jocuri").glob("*.json"), *(self.site / "assets/lectii").glob("*.json")]:
            if path.name not in ("index.json", "comune.json"):
                kind = path.parent.name
                self.assertTrue(all(x["id"] in free[kind] for x in json.loads(path.read_text(encoding="utf-8"))[kind]), path.name)

    def test_locked_stories_are_marked_in_categories(self):
        """În paginile categoriilor (fără cont.js) se vede dinainte ce poveste cere acces complet; la „oprit” nimic."""
        stories = [{"id": name, "title": name, "cover": "x.webp"} for name in ("una", "alta")]
        page = seo.category_page("de-culcare", stories, [], "https://iamlio.ro", "1", {"una"})
        cards = page.split('<li class="card">')[1:]
        self.assertEqual(["🔒 cu acces complet" in card for card in cards], [False, True])
        self.assertNotIn("🔒", seo.category_page("de-culcare", stories, [], "https://iamlio.ro", "1"))

    def test_free_lessons_keep_everything_they_use(self):
        prepare(self.site, "pornit")
        for path in (self.site / "api/data/continut/gratuit/assets").rglob("*.json"):
            part = json.loads(path.read_text(encoding="utf-8"))
            whole = json.loads((self.site / "api/data/continut" / path.relative_to(self.site / "api/data/continut/gratuit")).read_text(encoding="utf-8"))
            used = set(abonament.strings(part.get("lectii") or part.get("jocuri") or []))
            for key in ("replici", "cuvinte"):
                for name in whole.get(key) or {}:
                    if name in used:
                        self.assertIn(name, part[key], path.name)

    def test_proba_keeps_the_public_site(self):
        before = {p: p.read_bytes() for p in self.site.rglob("*") if p.is_file() and p.name != ".htaccess"}
        prepare(self.site, "proba")
        for path, content in before.items():
            self.assertEqual(path.read_bytes(), content, path)
        self.assertIn("%{HTTP_COOKIE}", (self.site / ".htaccess").read_text(encoding="utf-8"))

    def test_config(self):
        with mock.patch.dict(os.environ, {"PROBA_CARD": "optional", "STRIPE_SECRET_KEY": "sk_live_secret"}):
            prepare(self.site, "pornit")
        private = json.loads((self.site / "api/data/abonament.json").read_text(encoding="utf-8"))
        public = (self.site / "assets/cont.json").read_text(encoding="utf-8")
        self.assertEqual((private["mod"], private["proba_card"], private["proba_zile"], private["pret"]["suma"]), ("pornit", "optional", 7, 999))
        self.assertEqual(json.loads(public)["cifre"], abonament.numbers(self.site))
        self.assertNotIn("sk_live", public + json.dumps(private))
        self.assertFalse((self.site / "api/data/secrete.php").exists(), "secretele se scriu separat")
        with self.assertRaises(SystemExit):  # a doua oară pe același site ar pierde conținutul
            prepare(self.site, "pornit")

    @unittest.skipUnless(shutil.which("php"), "PHP nu e instalat")
    def test_secrets_survive_any_character_and_are_never_printed(self):
        values = {"DB_PASSWORD": "a'b\\c$d\"e<?php ?>\\", "SMTP_PASSWORD": "ț ;'); exit;//", "STRIPE_SECRET_KEY": "sk_test_x\n"}
        out = io.StringIO()
        with mock.patch.dict(os.environ, {**{name: "" for name in abonament.SECRETS}, **values}), redirect_stdout(out):
            abonament.write_secrets(self.site)
        path = self.site / "api/data/secrete.php"
        read = json.loads(subprocess.run(["php", "-r", "echo json_encode(require $argv[1]);", "--", str(path)], capture_output=True, text=True, check=True).stdout)
        self.assertEqual(read, {name: value.strip() for name, value in values.items()})
        for value in values.values():
            self.assertNotIn(value.strip(), out.getvalue())
        self.assertIn("DB_PASSWORD", out.getvalue())

    def test_secrets_reach_only_one_step(self):
        """Cheile stau doar la pasul care le pune pe site, după teste, iar fișierele făcute de server nu se șterg la urcare."""
        workflow = WORKFLOW.read_text(encoding="utf-8")
        steps = re.split(r"\n      - ", workflow)
        for name in abonament.SECRETS:
            holders = [s for s in steps if f"secrets.{name} " in s]
            self.assertEqual(len(holders), 1, name)
            self.assertIn("abonament build/site --secrete", holders[0])
        self.assertLess(workflow.index("node --test $(ls"), workflow.index("abonament build/site --secrete"))
        self.assertLess(workflow.index("abonament build/site --secrete"), workflow.index("FTP-Deploy-Action"))
        for name in ("seif.php", "seif-*/**", "verificat.json", "intretinere.json", "cheie.txt", "*.lock"):
            self.assertIn(f"\n            api/data/{name}\n", workflow)
        self.assertNotIn("build/site", "".join(s for s in steps if "upload-artifact" in s))
        # api/data/ de pe site se verifică înainte de urcare, iar după ea se încearcă fiecare fișier încuiat
        self.assertLess(workflow.index("se vede pe internet"), workflow.index("FTP-Deploy-Action"))
        self.assertNotIn("['incuiate'][::", workflow)
        self.assertIn("['incuiate']", workflow)

    def test_locked_files_never_depend_on_what_is_on_the_server(self):
        prepare(self.site, "pornit")
        rules = (self.site / ".htaccess").read_text(encoding="utf-8")
        ours = rules[rules.index("# conținutul cu abonament"):].split("api/continut.php")[0]
        self.assertNotIn("REQUEST_FILENAME", ours)
        direct = re.compile(re.search(r"RewriteRule (\S+) - \[L\]", ours).group(1))
        locked = json.loads((self.site / "api/data/abonament.json").read_text(encoding="utf-8"))["incuiate"]
        self.assertFalse([name for name in locked if direct.search(name)])
        for name in ("stories/lio-si-steluta-cazatoare/story.json", "assets/lectii/index.json", "assets/jocuri/index.json", "assets/lectii/comune.json"):
            self.assertTrue(direct.search(name), name)

    def test_progress_ids(self):
        ids = abonament.progress_ids(self.site)
        for name in ("hraneste", "hraneste-3", "poveste-lio-si-steluta-cazatoare", "lectie-silabe-doua", "lectie-rec-romana-3-4-3"):
            self.assertIn(name, ids["activitati"])
        self.assertIn("bat-din-labe", ids["unitati"])


if __name__ == "__main__":
    unittest.main()
