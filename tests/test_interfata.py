"""Interfața conturilor la publicare (scripts/interfata.py): cifrele, cele trei moduri, locurile de completat, textele."""
import json
import os
import re
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import interfata  # noqa: E402

PUBLIC = ROOT / "public"
NOUNS = r"(?:poveșt|povest|jocuri\b|joc\b|lecți|nivel|materi)"
WORDS = (r"(?:un|o|unu|una|doi|două|trei|patru|cinci|șase|șapte|opt|nouă|zece|\w+sprezece|\w+zeci|o sută|sute|mii)")


def handwritten(text):
    """Numerele scrise de mână lângă povești, jocuri, lecții…, prețul și zilele de probă."""
    text = re.sub(r'<span data-cifra="[a-z-]+"></span>', "§", text)
    found = re.findall(rf"\b\d+ (?:de )?{NOUNS}\w*", text, re.I)
    found += [m for m in re.findall(rf"\b{WORDS} (?:de )?{NOUNS}\w*", text, re.I) if not re.match(r"(?:un|o) ", m, re.I)]
    return found + re.findall(r"\b\d+[.,]\d+ ?(?:lei|ron)\b|\b(?:șapte|7) zile (?:de probă|gratuit)", text, re.I)


OPERATOR = {"OPERATOR_NUME": "Ion Exemplu & Fiul", "OPERATOR_ADRESA": "Strada Mostrei 1"}


class Site(unittest.TestCase):
    """O copie mică a site-ului: paginile, fără imagini și voci."""

    def setUp(self):
        self.site = Path(tempfile.mkdtemp()) / "site"
        self.addCleanup(shutil.rmtree, self.site.parent, True)
        keep = {".html", ".js", ".css", ".json", ".xml", ".txt"}
        for path in PUBLIC.rglob("*"):
            name = path.relative_to(PUBLIC)
            if path.is_file() and path.suffix in keep and "audio" not in name.parts and name.parts[0] != "api" and (
                    name.parts[0] != "stories" or name.name == "index.json"):
                (self.site / name).parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(path, self.site / name)
        (self.site / "sitemap.xml").write_text("<urlset>\n  <url><loc>https://iamlio.ro/</loc></url>\n</urlset>\n", encoding="utf-8")
        (self.site / "assets/cont.json").unlink(missing_ok=True)

    def read(self, name):
        return (self.site / name).read_text(encoding="utf-8")

    def make(self, wanted, test="1"):
        with mock.patch.dict(os.environ, {"ABONAMENT_TEST": test}):
            interfata.prepare(self.site, wanted)
            interfata.finish(self.site, wanted)


class Moduri(Site):
    def test_oprit_scoate_tot(self):
        before = {p: p.read_bytes() for p in self.site.rglob("*") if p.is_file()}
        self.make("oprit")
        gone = {p.relative_to(self.site).as_posix() for p in before if not p.exists()}
        self.assertEqual(gone, {*interfata.PAGES, *interfata.ASSETS})
        self.assertFalse((self.site / "assets/img/abonament").exists())
        for path in (p for p in self.site.rglob("*") if p.is_file()):
            self.assertEqual(path.read_bytes(), before[path], path)
            if path.suffix in (".html", ".xml", ".txt"):
                text = path.read_text(encoding="utf-8")
                for trace in ("cont.js", "cont.css", "data-cifra", "retragere.html", "abonament/", "termeni.html"):
                    self.assertNotIn(trace, text, path)

    def test_oprit_e_implicit(self):
        for value in ("", "da", "on", "oprit"):
            with mock.patch.dict(os.environ, {"ABONAMENT": value}):
                self.assertEqual(interfata.mode(), "oprit")

    def test_proba_nu_arata_nimic_public(self):
        old = self.read("confidentialitate.html")
        self.make("proba")
        for name in interfata.PAGES:
            html = self.read(name)
            shown = re.sub(r"<template.*?</template>", "", html, flags=re.S)
            self.assertIn('content="noindex"', html, name)
            self.assertIn("se pregătește", shown, name)
            self.assertNotIn("lei", re.sub(r"<head>.*?</head>", "", shown, flags=re.S), name)
        self.assertEqual(re.sub(r'\n.*cont\.(js|css).*', "", self.read("confidentialitate.html")), re.sub(r'\n.*cont\.(js|css).*', "", old))
        self.assertNotIn("abonament", self.read("sitemap.xml"))
        self.assertNotIn("retragere.html", self.read("index.html"))

    def test_pornit(self):
        self.make("pornit")
        for page in interfata.html_pages(self.site):
            html = page.read_text(encoding="utf-8")
            if page.parent.name == "admin":
                self.assertNotIn("cont.js", html)
                continue
            self.assertNotIn('"></span>', "".join(re.findall(r'<span data-cifra.*?</span>', html)), page)
            if "iamlio.js" in html:
                self.assertEqual(html.count("assets/js/cont.js"), 1, page)
            if "<footer" in html and "Confidențialitate</a>" in html.rpartition("<footer")[2]:
                self.assertEqual(html.rpartition("<footer")[2].count(">Retrage-te din contract aici</a>"), 1, page)
                self.assertEqual('abonament/">Acces complet</a>' in html, "assets/js/cont.js" in html, page)  # la preț, doar prin poartă
        free = json.loads((interfata.PLAN / "gratuit.json").read_text(encoding="utf-8"))
        technique = self.read("metoda/silabe/index.html")
        for kind, name in (("lectii", "lectie"), ("jocuri", "joc")):
            for link in re.findall(rf'\?{name}=[a-z0-9-]+".*?</a>', technique, flags=re.S):
                self.assertEqual("🔒" in link, link.split("=")[1].split('"')[0] not in free[kind], link)
        self.assertFalse((self.site / interfata.PRIVACY).exists())
        self.assertIn("Stripe", self.read("confidentialitate.html"))
        for name in interfata.IN_SITEMAP:
            self.assertIn(f"https://iamlio.ro/{name}<", self.read("sitemap.xml"))
        self.assertNotIn("/cont/", self.read("sitemap.xml"))

    def test_pornit_nu_mai_promite_ca_totul_e_gratuit(self):
        self.make("pornit")
        for page in interfata.html_pages(self.site):
            if page.relative_to(self.site).as_posix() in ("admin/index.html", "abonament/index.html", "confidentialitate.html"):
                continue
            text = page.read_text(encoding="utf-8")
            for claim in (r"totul e gratuit", r"online și gratuit", r"fără reclame și fără cont", r"nu avem (?:reclame, )?conturi", r"bibliotecă gratuită"):
                self.assertIsNone(re.search(claim, text, re.I), f"{page}: {claim}")

    def test_fiecare_text_schimbat_exista(self):
        """O frază rescrisă în pagini nu mai e găsită de texte.json: testul spune care."""
        text = "\n".join(p.read_text(encoding="utf-8") for p in [*PUBLIC.rglob("*.html"), *(ROOT / "scripts").glob("*.py"), PUBLIC / "assets/js/acasa.js"])
        joined = re.sub(r'"\s*\n\s*f?"', "", text)  # șirurile rupte pe mai multe rânduri în seo.py
        for old, _ in interfata.read_json(interfata.PLAN / "texte.json"):
            self.assertTrue(old in text or old in joined, old)


class Completat(Site):
    def test_no_price_on_the_childrens_pages(self):
        """Pagina accesului spune că paginile copilului nu au prețuri: nici textul pus la publicare pe prima pagină nu are."""
        for _, new in interfata.read_json(interfata.PLAN / "texte.json"):
            self.assertNotIn('data-cifra="pret"', new)
            self.assertNotIn(interfata.PRICE["text"], new)

    def test_locurile_de_completat_opresc_pornirea(self):
        if not interfata.blanks():
            self.skipTest("totul e completat")
        with self.assertRaises(SystemExit) as stop:
            self.make("pornit", test="")
        self.assertIn("DE COMPLETAT", str(stop.exception))
        self.assertIn("OPERATOR_NUME", str(stop.exception))
        self.make("proba", test="")  # proba merge și fără ele

    def test_fara_locuri_goale_porneste(self):
        with mock.patch.object(interfata, "blanks", return_value=[]), mock.patch.dict(os.environ, OPERATOR):
            self.make("pornit", test="")
        self.assertIn("Stripe", self.read("confidentialitate.html"))


class Operator(Site):
    PAGES = ("termeni.html", "retragere.html", "confidentialitate.html")

    def run_with(self, wanted="pornit", **more):
        with mock.patch.object(interfata, "blanks", return_value=[]), mock.patch.dict(os.environ, {**OPERATOR, **more}):
            self.make(wanted, test="")

    def test_fara_nume_sau_adresa_nu_porneste(self):
        for name in ("OPERATOR_NUME", "OPERATOR_ADRESA"):
            with self.assertRaises(SystemExit) as stop:
                self.run_with(**{name: " "})
            self.assertIn(name, str(stop.exception))

    def test_persoana_fizica(self):
        self.run_with()
        for name in self.PAGES:
            self.assertIn("Ion Exemplu &amp; Fiul", self.read(name))
            self.assertIn("Strada Mostrei 1", self.read(name))
            self.assertNotRegex(self.read(name), r"CUI|EXEMPLU|PFA", name)
            self.assertNotRegex(self.read(name), r'data-operator="[a-z]+">(?=</span>)(?<!telefon">)', name)

    def test_forma_si_cui_apar_peste_tot(self):
        self.run_with(OPERATOR_FORMA="PFA", OPERATOR_CUI="12345")
        for name in self.PAGES:
            self.assertIn("Ion Exemplu &amp; Fiul PFA, CUI 12345", self.read(name), name)

    def test_in_proba_doar_exemple(self):
        self.run_with("proba")
        text = self.read("termeni.html")
        self.assertIn("[EXEMPLU: numele creatorului]", text)
        self.assertNotIn("Ion Exemplu", text)

    def test_drepturile_raman_iar_statutul_nu_e_discutat(self):
        for name in ("termeni.html", "retragere.html", interfata.PRIVACY):
            text = (PUBLIC / name).read_text(encoding="utf-8")
            self.assertNotRegex(text, r"(?i)autorizat|persoană fizică|fără firmă|nu sunt (?:comerciant|profesionist)|ca particular", name)
            self.assertNotRegex(re.sub(r"<[^>]+>", "", text), r"\b(?:[Nn]oi|noastr[ăe]|nostru|scrie-ne|păstrăm|folosim|răspundem)\b", name)
        self.assertIn("toate drepturile pe care legea le dă unui consumator", (PUBLIC / "termeni.html").read_text(encoding="utf-8"))


class Cifre(Site):
    def test_nicaieri_un_numar_scris_de_mana(self):
        files = [PUBLIC / n for n in [*interfata.PAGES, *interfata.ASSETS]] + [interfata.PLAN / "texte.json"]
        for path in files:
            text = re.sub(r"/\*.*?\*/", "", path.read_text(encoding="utf-8"), flags=re.S).replace('\\"', '"')
            text = re.sub(r"(^|\s)// .*", "", text)
            if path.name == "texte.json":
                text = "\n".join(new for _, new in json.loads(path.read_text(encoding="utf-8")))
            self.assertEqual(handwritten(text), [], path)

    def test_verificarea_chiar_prinde(self):
        for bad in ("31 de povești", "30 jocuri", "trei lecții", "300 de lecții", "șase materii", "9,99 lei", "7 zile gratuit"):
            self.assertTrue(handwritten(bad), bad)

    def test_in_surse_locurile_sunt_goale(self):
        for name in interfata.PAGES:
            html = (PUBLIC / name).read_text(encoding="utf-8")
            self.assertEqual(re.findall(r'<span data-cifra="[a-z-]+">[^<]+<', html), [], name)

    def test_cifrele_cresc_odata_cu_site_ul(self):
        path = self.site / "stories/index.json"
        data = json.loads(path.read_text(encoding="utf-8"))
        data["stories"].append({**data["stories"][0], "id": "inca-una"})
        path.write_text(json.dumps(data), encoding="utf-8")
        self.make("pornit")
        count = len(data["stories"])
        self.assertIn(f'<span data-cifra="povesti">{count}</span>', self.read("abonament/index.html"))
        self.assertEqual(json.loads(self.read("assets/cont.json"))["cifre"]["povesti"], count)

    def test_acordul(self):
        for count, text in ((1, "un joc"), (2, "2 jocuri"), (19, "19 jocuri"), (20, "20 de jocuri"), (101, "101 jocuri"), (119, "119 jocuri"), (120, "120 de jocuri"), (300, "300 de jocuri")):
            self.assertEqual(interfata.counted(count, "joc", "jocuri"), text)
        self.assertEqual(interfata.counted(1, "lecție", "lecții"), "o lecție")

    def test_cifra_necunoscuta(self):
        with self.assertRaises(KeyError):
            interfata.fill_numbers('<span data-cifra="povesti"></span>', {})

    def test_ce_scrie_serverul_in_cont_json_ramane(self):
        (self.site / "assets/cont.json").write_text('{"mod":"proba","proba_zile":7,"nou":1}', encoding="utf-8")
        self.make("pornit")
        config = json.loads(self.read("assets/cont.json"))
        self.assertEqual((config["mod"], config["nou"]), ("pornit", 1))
        self.assertEqual(set(config["cifre"]), {"povesti", "jocuri", "niveluri", "lectii", "materii", "varste"})


if __name__ == "__main__":
    unittest.main()
