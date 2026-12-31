"""Ce ajunge la publicare în panoul de administrare: amprentele secretelor și disponibilitatea site-ului."""
import contextlib
import hashlib
import io
import json
import os
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import consum  # noqa: E402
import stories  # noqa: E402

PASSWORD = "parola-inventata-1"


class PanouTest(unittest.TestCase):
    def access(self, password=PASSWORD, **env):
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(stories, "BUILD_DIR", Path(folder)), \
                mock.patch.dict(os.environ, env), contextlib.redirect_stdout(io.StringIO()) as out:
            for name in ("ADMIN_ACTIVARE", "ADMIN_EMAIL"):
                if name not in env:
                    os.environ.pop(name, None)
            stories.write_admin_access(password)
            target = Path(folder) / "api" / "data" / "parola.json"
            return (json.loads(target.read_text(encoding="utf-8")) if target.is_file() else None), out.getvalue()

    def test_only_fingerprints_are_published(self):
        config, out = self.access(ADMIN_ACTIVARE="Cod-De-Activare 99", ADMIN_EMAIL="cineva@exemplu.ro")
        self.assertNotIn(PASSWORD, json.dumps(config))
        self.assertNotIn("activare99", json.dumps(config).lower().replace("-", ""))
        self.assertEqual(config["email"], "cineva@exemplu.ro")
        code = config["activare"]
        self.assertEqual(code["hash"], hashlib.pbkdf2_hmac("sha256", b"coddeactivare99", code["salt"].encode(), code["iter"]).hex())
        self.assertEqual(out, "")

    def test_the_same_secrets_keep_sessions_and_phone_across_publishes(self):
        first, _ = self.access(ADMIN_ACTIVARE="cod-de-activare")
        again, _ = self.access(ADMIN_ACTIVARE="COD DE ACTIVARE")
        other, _ = self.access(password="alta-parola-inventata", ADMIN_ACTIVARE="alt-cod-de-activare")
        self.assertEqual((first["id"], first["activare"]["id"]), (again["id"], again["activare"]["id"]))
        self.assertNotEqual(first["id"], other["id"])
        self.assertNotEqual(first["activare"]["id"], other["activare"]["id"])
        self.assertNotEqual(first["salt"], again["salt"])

    def test_bad_activation_codes_keep_the_panel_closed(self):
        for code in ("scurt", "Parola Inventata 1"):
            config, out = self.access(ADMIN_ACTIVARE=code)
            self.assertNotIn("activare", config)
            self.assertIn("ADMIN_ACTIVARE", out)
            self.assertNotIn(code, out)
        self.assertNotIn("activare", self.access()[0])
        self.assertIsNone(self.access(password="")[0])

    def test_a_short_password_gets_a_warning_that_does_not_show_it(self):
        config, out = self.access(password="scurta-1234.x", ADMIN_ACTIVARE="cod-de-activare")
        self.assertIn("::warning::ADMIN_PASSWORD", out)
        self.assertNotIn("scurta-1234", out)
        self.assertIn("activare", config)
        self.assertEqual(self.access(password="exact-14-semne", ADMIN_ACTIVARE="cod-de-activare")[1], "")

    def test_bad_email_is_ignored(self):
        self.assertNotIn("email", self.access(ADMIN_EMAIL="a@b.ro, c@d.ro")[0])

    def test_availability_counts_finished_checks_by_day(self):
        runs = [{"conclusion": c, "created_at": f"2026-05-{d}T03:00:00Z"}
                for c, d in (("success", "02"), ("failure", "02"), ("cancelled", "02"), (None, "03"), ("success", "01"))]
        with mock.patch.dict(os.environ, {"GH_TOKEN": "x", "GITHUB_REPOSITORY": "a/b"}):
            with mock.patch.object(consum, "_get", return_value={"workflow_runs": runs}) as get:
                self.assertEqual(consum.availability(datetime(2026, 5, 3, tzinfo=timezone.utc)), {"2026-05-01": [1, 1], "2026-05-02": [1, 2]})
                self.assertIn("created=>=2026-04-20", get.call_args[0][0])
            with mock.patch.object(consum, "_get", side_effect=OSError):
                self.assertIsNone(consum.availability())


if __name__ == "__main__":
    unittest.main()
